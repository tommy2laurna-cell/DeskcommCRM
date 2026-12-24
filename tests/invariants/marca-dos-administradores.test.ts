import { execFile } from "node:child_process";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * Dos administradores guardan la marca a la vez (migración 0303): queda lo del
 * primero y el segundo recibe `marca_cambio_mientras_tanto`, sin escribir nada.
 */
const ORG = "a4ca0303-0000-4000-8000-000000000001";
const ADMIN = "a4ca0303-1111-4000-8000-000000000001";
const AGENTE = "a4ca0303-1111-4000-8000-000000000002";
const FN = "public.fn_definir_marca_si_no_cambio(uuid,uuid,jsonb,jsonb)";
const LOGO = `${ORG}/logo.png`;
const INICIAL = '{"app_name":"Inicial","accent_hex":"#112233"}';

/** psql asincrónico: hace falta para tener dos conexiones abiertas al mismo tiempo. */
function conexion(script: string): Promise<string> {
  return new Promise((ok, mal) => {
    const p = execFile(
      "docker",
      ["exec", "-i", process.env.TEST_DB_CONTAINER as string, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-tA", "-f", "-"],
      { encoding: "utf8" },
      (e, salida, error) => (e ? mal(new Error(error)) : ok(salida)),
    );
    p.stdin!.end(script);
  });
}

const guardar = (marca: string, leido: string, actor = ADMIN) =>
  `select public.fn_definir_marca_si_no_cambio('${ORG}', '${actor}', '${marca}'::jsonb, '${leido}'::jsonb);`;
const branding = () => JSON.parse(lastLine(sql(`select settings->'branding' from public.organizations where id='${ORG}';`)));

function sembrar() {
  sql(`update public.organizations set settings = jsonb_build_object('visibility_mode','own','branding',
         '${INICIAL}'::jsonb || jsonb_build_object('logo_path','${LOGO}')) where id='${ORG}';`);
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${ADMIN}','marca-303-admin@invariant.test'), ('${AGENTE}','marca-303-agente@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values ('${ORG}','marca-303','Marca 303','Marca 303') on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${ADMIN}','${ORG}','admin',now()), ('${AGENTE}','${ORG}','agent',now()) on conflict do nothing;`);
});

describe("fn_definir_marca_si_no_cambio", () => {
  it("si nadie tocó nada, guarda; el logo y las otras claves siguen", () => {
    sembrar();
    // Mismo contenido con las claves en otro orden: jsonb no las distingue.
    expect(lastLine(sql(guardar('{"app_name":"Nueva"}', '{"accent_hex":"#112233","app_name":"Inicial"}')))).toBe("1");
    expect(branding()).toEqual({ app_name: "Nueva", logo_path: LOGO });
    expect(lastLine(sql(`select settings->>'visibility_mode' from public.organizations where id='${ORG}';`))).toBe("own");
  });

  it("una pantalla vieja no pisa lo que otro ya guardó", () => {
    sembrar();
    sql(guardar('{"app_name":"Primera"}', INICIAL));
    expect(() => sql(guardar('{"app_name":"Segunda"}', INICIAL))).toThrow(/marca_cambio_mientras_tanto/);
    expect(branding().app_name).toBe("Primera");
  });

  it("dos conexiones a la vez: gana la primera y la segunda recibe el aviso", async () => {
    sembrar();
    const primera = conexion(`begin; ${guardar('{"app_name":"Primera"}', INICIAL)} select pg_sleep(3); commit;`);
    // La segunda arranca cuando la primera ya tiene la fila tomada.
    let tomada = false;
    for (let i = 0; i < 50 && !tomada; i += 1) {
      // `sql` es sincrónico: sin esta pausa Node nunca le entrega el guion a la primera conexión.
      await new Promise((ok) => setTimeout(ok, 50));
      tomada = lastLine(sql(`select count(*) from pg_stat_activity where wait_event='PgSleep';`)) !== "0";
    }
    expect(tomada, "la primera conexión tiene que seguir abierta").toBe(true);
    await expect(conexion(guardar('{"tema":{"nombre":"Segunda"}}', INICIAL))).rejects.toThrow(/marca_cambio_mientras_tanto/);
    await primera;
    expect(branding()).toEqual({ app_name: "Primera", logo_path: LOGO });
  });

  it("organización sin marca: null y {} valen lo mismo", () => {
    sql(`update public.organizations set settings='{}'::jsonb where id='${ORG}';`);
    expect(lastLine(sql(guardar('{"app_name":"Nueva"}', "{}")))).toBe("1");
  });

  it("no abre permisos: un agente no guarda y solo service_role la ejecuta", () => {
    sembrar();
    expect(() => sql(guardar('{"app_name":"X"}', INICIAL, AGENTE))).toThrow(/marca_da_organizacao_sem_permissao/);
    expect(
      ["anon", "authenticated", "service_role"].map((r) => lastLine(sql(`select has_function_privilege('${r}','${FN}','EXECUTE');`))),
    ).toEqual(["f", "f", "t"]);
  });
});
