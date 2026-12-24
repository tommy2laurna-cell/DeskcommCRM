import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import ejemplo from "../fixtures/zernio/instagram-message-received.json";
import { BASE, http } from "./_lib";

export interface Cuenta {
  firma: string;
  ruta: string;
  cuenta: string;
}

// Solo el fixture documentado (sin medir contra el proveedor). Mismo remitente,
// thread e id externo en A y B. Cada cuenta firma con un valor de prueba distinto.
export async function enviarDM(
  canal: Cuenta,
  cuenta: string,
  marca: string,
  evento = "message.received",
  id = ejemplo.payload.message.platformMessageId,
) {
  if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
    throw new Error("La prueba solo se ejecuta en el stack local");
  }
  const json = {
    ...ejemplo.payload,
    event: evento,
    account: { ...ejemplo.payload.account, accountId: cuenta },
    message: {
      ...ejemplo.payload.message,
      platformMessageId: id,
      sender: { ...ejemplo.payload.message.sender, name: `Persona ${marca}` },
      text: `DM ${marca}`,
      sentAt: new Date().toISOString(),
    },
  };
  const signature = createHmac("sha256", canal.firma).update(JSON.stringify(json)).digest("hex");
  return http("POST", `/api/v1/webhooks/channel/${canal.ruta}`, {
    json,
    headers: { "x-zernio-signature": signature },
  });
}

export async function sembrarInstagram(db: SupabaseClient, org: string, marca: string) {
  const canal = {
    firma: randomBytes(32).toString("hex"),
    ruta: randomBytes(16).toString("hex"),
    cuenta: randomUUID(),
    sesion: randomUUID(),
  };
  const cifrado = await db.rpc("fn_encrypt_oauth", { plaintext: canal.firma });
  if (cifrado.error || !cifrado.data) throw new Error("Falló el cifrado de la semilla de prueba");
  const sesion = await db.from("channel_sessions").insert({
    id: canal.sesion, organization_id: org, provider: "zernio", platform: "instagram",
    zernio_account_id: canal.cuenta, webhook_path_token: canal.ruta,
    webhook_secret_encrypted: cifrado.data, display_name: `Instagram ${marca}`, status: "WORKING",
  });
  if (sesion.error) throw new Error(`Sesión de Instagram: ${sesion.error.code}`);

  const r = await enviarDM(canal, canal.cuenta, marca);
  if (r.status !== 200 || JSON.parse(r.texto).data?.status !== "ingested") {
    throw new Error(`La ruta no ingirió la DM de prueba (HTTP ${r.status})`);
  }
  const { data, error } = await db.from("messages").select("id, contact_id, conversation_id, body")
    .eq("organization_id", org).eq("channel_session_id", canal.sesion).single();
  if (error || !data || data.body !== `DM ${marca}`) throw new Error("La DM no llegó a su sesión");
  return { ...canal, contacto: data.contact_id as string, conversacion: data.conversation_id as string, mensaje: data.id as string };
}
