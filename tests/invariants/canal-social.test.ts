import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * Instagram y Facebook en el canal Zernio (migración 0304): la sesión no necesita
 * teléfono, el contacto se identifica con `ig:`/`fb:`, dos organizaciones no se
 * cruzan y un mensaje de una red todavía no despierta nada.
 */
const ORG_A = "a4ca0304-0000-4000-8000-00000000000a";
const ORG_B = "a4ca0304-0000-4000-8000-00000000000b";
const SES_IG_A = "a4ca0304-1111-4000-8000-00000000000a";
const SES_IG_B = "a4ca0304-1111-4000-8000-00000000000b";
const SES_WA_A = "a4ca0304-1111-4000-8000-0000000000fa";
const IGSID = "200000000000002";

const uno = (q: string) => lastLine(sql(q));

const sesion = (id: string, org: string, plataforma: string | null) => `
  insert into public.channel_sessions (id, organization_id, provider, zernio_account_id, webhook_secret_encrypted${plataforma ? ", platform" : ""})
    values ('${id}','${org}','zernio','acc-304-${id}','\\x00'${plataforma ? `,'${plataforma}'` : ""});`;

const contacto = (org: string, meta: Record<string, string>) =>
  `with i as (insert into public.contacts (organization_id, display_name, source_metadata)
     values ('${org}','Persona Ficticia','${JSON.stringify(meta)}'::jsonb) returning id) select id from i;`;

/** Contacto + conversación + mensaje entrante en la sesión; devuelve la conversación. */
function entrante(sesionId: string, n: number): string {
  const contact = uno(contacto(ORG_A, { social_identity: `ig:${n}` }));
  const conv = uno(`select public.fn_upsert_wa_conversation('${ORG_A}','${contact}','${sesionId}');`);
  sql(`insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, external_id, direction, status, type, body, sent_via)
         values ('${ORG_A}','${conv}','${contact}','${sesionId}','mid-304-${n}','inbound','delivered','text','hola','external_device');`);
  return conv;
}

const eventos = (conv: string) =>
  uno(`select count(*) from public.event_log
        where organization_id='${ORG_A}' and (entity_id='${conv}' or payload->>'conversation_id'='${conv}');`);
const demandas = (conv: string) =>
  uno(`select count(*) from public.demanda_conversas where conversation_id='${conv}';`);

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}','social-304-a','Social A','Social A'),
      ('${ORG_B}','social-304-b','Social B','Social B') on conflict (id) do nothing;
    ${sesion(SES_IG_A, ORG_A, "instagram")}
    ${sesion(SES_IG_B, ORG_B, "instagram")}
    ${sesion(SES_WA_A, ORG_A, null)}`);
});

describe("plataforma e identidad social", () => {
  it("la sesión de Instagram entra sin teléfono; sin plataforma es WhatsApp", () => {
    expect(uno(`select platform || ':' || coalesce(phone_number,'sin') from public.channel_sessions where id='${SES_IG_A}';`)).toBe("instagram:sin");
    expect(uno(`select platform from public.channel_sessions where id='${SES_WA_A}';`)).toBe("whatsapp");
    expect(() => sql(`update public.channel_sessions set platform='tiktok' where id='${SES_WA_A}';`)).toThrow(/channel_sessions_platform_check/);
  });

  it("el contacto ig: no tiene wa_identity, y un teléfono no cambia su identidad social", () => {
    const id = uno(contacto(ORG_A, { social_identity: `ig:${IGSID}` }));
    const leer = () => uno(`select social_identity || '|' || coalesce(wa_identity,'sin') from public.contacts where id='${id}';`);
    expect(leer()).toBe(`ig:${IGSID}|sin`);
    sql(`update public.contacts set phone_number='+5491100000304' where id='${id}';`);
    expect(leer()).toBe(`ig:${IGSID}|phone:+5491100000304`);
    const otro = uno(contacto(ORG_A, { social_identity: "lid:123" }));
    expect(uno(`select social_identity is null from public.contacts where id='${otro}';`)).toBe("t");
  });

  it("el mismo IGSID en dos organizaciones son dos contactos; en la misma, se rechaza", () => {
    const meta = { social_identity: "ig:999000999" };
    const a = uno(contacto(ORG_A, meta));
    const b = uno(contacto(ORG_B, meta));
    expect(a).not.toBe(b);
    expect(uno(`select string_agg(organization_id::text, ',' order by organization_id) from public.contacts where social_identity='ig:999000999';`)).toBe(`${ORG_A},${ORG_B}`);
    expect(() => sql(contacto(ORG_A, meta))).toThrow(/uniq_contacts_org_social_identity/);
  });
});

describe("un mensaje de una red no despierta nada", () => {
  it("Instagram: 0 eventos y 0 demandas; WhatsApp sigue emitiendo", () => {
    const ig = entrante(SES_IG_A, 1);
    const wa = entrante(SES_WA_A, 2);
    expect([eventos(ig), demandas(ig)]).toEqual(["0", "0"]);
    expect(uno(`select public.comando_da_conversa(c) from public.conversations c where id='${ig}';`)).toBe("aguardando");
    expect(Number(eventos(wa))).toBeGreaterThan(0);
    expect(demandas(wa)).toBe("1");
  });

  it("conversación cerrada: un mensaje viejo no la reabre; uno nuevo sí, sin demanda ni eventos", () => {
    const conv = entrante(SES_IG_A, 3);
    const estado = () => uno(`select status from public.conversations where id='${conv}';`);
    const escribe = (mid: string, sentAt: string) =>
      sql(`insert into public.messages (organization_id, conversation_id, contact_id, channel_session_id, external_id, direction, status, type, body, sent_via, sent_at)
             select organization_id, id, contact_id, channel_session_id, '${mid}','inbound','delivered','text','volví','external_device', ${sentAt}
               from public.conversations where id='${conv}';`);
    sql(`select public.fn_service_status('${ORG_A}','${conv}','closed');`);
    const antes = eventos(conv);

    escribe("mid-304-viejo", "service_closed_at - interval '1 minute'");
    expect(estado()).toBe("closed");

    escribe("mid-304-nuevo", "clock_timestamp()");
    expect(estado()).toBe("open");
    expect([eventos(conv), demandas(conv)]).toEqual([antes, "0"]);
  });
});

describe("juntar contactos no pierde la red social (0307)", () => {
  const social = (id: string) =>
    uno(`select coalesce(social_identity,'sin') || '|' || coalesce(source_metadata->>'social_username','sin') from public.contacts where id='${id}';`);
  const juntar = (queda: string, seVa: string) =>
    sql(`select public.fn_mesclar_contatos('${ORG_A}','${queda}',array['${seVa}']::uuid[]);`);

  it("el que queda hereda la identidad del que se fue", () => {
    const deTelefono = uno(contacto(ORG_A, {}));
    const deInstagram = uno(contacto(ORG_A, { social_identity: "ig:307001", social_username: "persona.ficticia" }));
    juntar(deTelefono, deInstagram);
    expect(social(deTelefono)).toBe("ig:307001|persona.ficticia");
  });

  it("si ya tenía una, conserva la suya", () => {
    const queda = uno(contacto(ORG_A, { social_identity: "ig:307002" }));
    const seVa = uno(contacto(ORG_A, { social_identity: "fb:307003" }));
    juntar(queda, seVa);
    expect(social(queda)).toBe("ig:307002|sin");
  });
});
