import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";

import { entrar, http, leerSeed, mcp, registrar, service, type Sesion } from "./_lib";
import { enviarDM, type sembrarInstagram } from "./_redes";
import ejemplo from "../fixtures/zernio/instagram-message-received.json";

type Instagram = Awaited<ReturnType<typeof sembrarInstagram>>;
let seed: ReturnType<typeof leerSeed> & { instagram: { A: Instagram; B: Instagram } };
let usuario: Sesion;

test.beforeAll(async () => {
  seed = leerSeed() as typeof seed;
  usuario = await entrar(seed.usuarios.OA, { aal2: true });
});

test.afterEach(({}, info) => {
  registrar({
    bloque: "instagram",
    objetivo: info.title,
    esperado: "sin cruces",
    obtenido: info.status ?? "sin resultado",
    ok: info.status === "passed",
  });
});

test("mismo remitente, mensajes y contactos propios por PostgREST", async () => {
  const { A, B } = seed.instagram;
  for (const [tabla, campo] of [
    ["contacts", "contacto"], ["conversations", "conversacion"], ["messages", "mensaje"],
  ] as const) {
    expect(A[campo]).not.toBe(B[campo]);
    const consulta = await usuario.db.from(tabla).select("id").in("id", [A[campo], B[campo]]);
    expect(consulta.error).toBeNull();
    expect(consulta.data).toEqual([{ id: A[campo] }]);
  }
  const contactos = await service().from("contacts").select("id, organization_id, social_identity")
    .in("id", [A.contacto, B.contacto]);
  expect(contactos.error).toBeNull();
  const social_identity = `ig:${ejemplo.payload.message.sender.id}`;
  expect(contactos.data).toEqual(expect.arrayContaining([
    { id: A.contacto, organization_id: seed.orgs.A, social_identity },
    { id: B.contacto, organization_id: seed.orgs.B, social_identity },
  ]));
});

test("webhook firmado de A no acepta la cuenta de B ni duplica la entrega válida", async () => {
  const { A, B } = seed.instagram;
  const id = randomUUID();
  const cruzada = await enviarDM(A, B.cuenta, seed.canario, "message.received", id);
  expect(cruzada.status).toBe(200);
  expect(JSON.parse(cruzada.texto).data).toMatchObject({ status: "ignored", reason: "conta_nao_corresponde" });
  const intrusa = await service().from("messages").select("id").eq("external_id", id);
  expect(intrusa.error).toBeNull();
  expect(intrusa.data).toEqual([]);

  const repetida = await enviarDM(A, A.cuenta, "de A");
  expect(repetida.status).toBe(200);
  expect(JSON.parse(repetida.texto).data).toMatchObject({ status: "duplicate", conversationId: A.conversacion });
  const sinFirma = await http("POST", `/api/v1/webhooks/channel/${A.ruta}`, {
    json: { ...ejemplo.payload, account: { accountId: A.cuenta } },
  });
  expect(sinFirma.status).toBe(401);
});

test("bandeja de A separa WhatsApp de Instagram y no muestra B por API ni MCP", async () => {
  const { A, B } = seed.instagram;
  const leer = async (ruta: string) => {
    const r = await http("GET", `/api/v1/${ruta}`, { cookie: usuario.cookie });
    expect(r.texto).not.toContain(seed.canario);
    return r;
  };
  for (const ruta of [`contacts/${B.contacto}`, `conversations/${B.conversacion}`]) {
    expect([403, 404]).toContain((await leer(ruta)).status);
  }
  const filtrar = async (sesion: string) => {
    const r = await leer(`conversations?channel_session_id=${sesion}`);
    expect(r.status).toBe(200);
    return JSON.parse(r.texto).data;
  };
  expect(await filtrar(A.sesion)).toMatchObject([{
    id: A.conversacion, contact_id: A.contacto, comando_da_conversa: "aguardando",
    channel_sessions: { platform: "instagram" },
    contacts: { social_username: ejemplo.payload.message.sender.username },
  }]);
  expect(await filtrar(B.sesion)).toEqual([]);
  const whatsapp = await filtrar(seed.datos.A.sesion);
  expect(whatsapp).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: seed.datos.A.conversacion }),
  ]));
  expect(whatsapp).not.toContainEqual(expect.objectContaining({ id: A.conversacion }));

  for (const canal of [A, B]) {
    const r = await mcp(seed.tokens.A.bearer, "tools/call", {
      name: "crm_get_contact", arguments: { contact_id: canal.contacto },
    });
    expect(r.status).toBe(200);
    expect(r.texto).not.toContain(seed.canario);
    expect(r.json?.result).toBeDefined();
    if (canal === A) expect(r.texto).toContain(A.contacto);
    else expect(r.json?.result).toMatchObject({ isError: true });
  }
});

test("Realtime de A recibe el estado del mensaje propio, nunca el de B", async () => {
  const { A, B } = seed.instagram;
  const recibidos: string[] = [];
  await usuario.db.realtime.setAuth(usuario.jwt);
  const canal = usuario.db.channel(`redes-${randomUUID()}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" },
      (r) => recibidos.push(r.new.id as string));
  try {
    await new Promise<void>((resolve, reject) => {
      canal.subscribe((estado) => {
        if (estado === "SUBSCRIBED") resolve();
        else reject(new Error(`Realtime: ${estado}`));
      }, 15_000);
    });
    // El control positivo de A se emite al final. La ausencia de conexión
    // no puede confundirse con una prueba de aislamiento satisfactoria.
    for (const destino of [B, A]) {
      const r = await enviarDM(destino, destino.cuenta, "lectura", "message.read");
      expect(r.status).toBe(200);
      expect(JSON.parse(r.texto).data).toMatchObject({ status: "ingested", reason: "status_read" });
    }
    await expect.poll(() => recibidos, { timeout: 15_000 }).toContain(A.mensaje);
    expect(recibidos).not.toContain(B.mensaje);
  } finally {
    await usuario.db.removeChannel(canal);
  }
});
