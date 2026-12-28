import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST   /api/v1/settings/ejemplo — carga datos de ejemplo en una organización VACÍA (manager+).
 * DELETE /api/v1/settings/ejemplo — los borra, y solo a ellos (manager+).
 *
 * Con datos propios cargados el POST responde 409: mezclar ventas inventadas con reales ensucia las cifras. Qué se crea y cómo se
 * reconoce: lib/ejemplo/datos.ts. Escribe con el cliente de sesión, así que además rige RLS.
 */
import { randomUUID } from "node:crypto";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { armarEjemplo, CONTACTOS_EJEMPLO, MARCA_EJEMPLO, ORIGEN_EJEMPLO } from "@/lib/ejemplo/datos";
import { traduzir } from "@/lib/i18n/dicionario";
import { MOEDA_PADRAO } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Sesion = Awaited<ReturnType<typeof createClient>>;

/** Borra lo marcado como ejemplo. Devuelve el mensaje del error, o `null`. */
async function borrar(sb: Sesion, orgId: string): Promise<string | null> {
  const contactos = await sb
    .from("contacts")
    .select("id")
    .eq("organization_id", orgId)
    .eq("source", ORIGEN_EJEMPLO)
    .contains("source_metadata", MARCA_EJEMPLO)
    .in("name", [...CONTACTOS_EJEMPLO])
    .is("phone_number", null)
    .is("email", null);
  if (contactos.error) return contactos.error.message;
  const candidatos = (contactos.data ?? []).map((c) => c.id);
  if (candidatos.length === 0) return null;
  const suyos = await sb.from("crm_leads").select("id, contact_id, source, source_metadata").eq("organization_id", orgId).in("contact_id", candidatos);
  if (suyos.error) return suyos.error.message;
  // Al que le cargaron un negocio propio no se lo toca: borrarlo dejaría ese negocio sin contacto.
  const esEjemplo = (l: { source: string | null; source_metadata: unknown }) => l.source === ORIGEN_EJEMPLO && (l.source_metadata as { ejemplo?: unknown } | null)?.ejemplo === true;
  const conAlgoPropio = new Set((suyos.data ?? []).filter((l) => !esEjemplo(l)).map((l) => l.contact_id));
  const deEllos = candidatos.filter((id) => !conAlgoPropio.has(id));
  if (deEllos.length === 0) return null;
  const ids = (suyos.data ?? []).filter((l) => l.contact_id !== null && deEllos.includes(l.contact_id)).map((l) => l.id);
  if (ids.length > 0) {
    // Las tareas primero: al borrar el negocio quedarían sueltas (la clave foránea las deja en null, no las borra).
    const tareas = await sb.from("crm_tasks").delete().eq("organization_id", orgId).in("lead_id", ids);
    if (tareas.error) return tareas.error.message;
    const negocios = await sb.from("crm_leads").delete().eq("organization_id", orgId).in("id", ids);
    if (negocios.error) return negocios.error.message;
  }
  const borrados = await sb.from("contacts").delete().eq("organization_id", orgId).in("id", deEllos);
  return borrados.error?.message ?? null;
}

export async function POST(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "settings_ejemplo" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const orgId = authz.org.orgId;

  const sb = await createClient();
  const [contactos, negocios, org, embudo] = await Promise.all([
    sb.from("contacts").select("id").eq("organization_id", orgId).limit(1),
    sb.from("crm_leads").select("id").eq("organization_id", orgId).limit(1),
    sb.from("organizations").select("currency").eq("id", orgId).maybeSingle(),
    sb.from("crm_pipelines").select("id").eq("organization_id", orgId).eq("is_archived", false).order("is_default", { ascending: false }).order("position").limit(1).maybeSingle(),
  ]);
  const errorAlLeer = contactos.error ?? negocios.error ?? org.error ?? embudo.error;
  if (errorAlLeer) return fail("internal_error", errorAlLeer.message, 500, { requestId });
  if ((contactos.data?.length ?? 0) > 0 || (negocios.data?.length ?? 0) > 0) {
    return fail("state_conflict", t("Ya hay datos cargados: los de ejemplo solo entran en un sistema vacío."), 409, { requestId });
  }
  if (!embudo.data) return fail("state_conflict", t("Primero creá un embudo de ventas."), 409, { requestId });

  const etapas = await sb.from("crm_stages").select("id, position, is_won, is_lost").eq("organization_id", orgId).eq("pipeline_id", embudo.data.id).eq("is_archived", false);
  if (etapas.error) return fail("internal_error", etapas.error.message, 500, { requestId });
  const lote = armarEjemplo({ orgId, userId: authz.user.id, moneda: org.data?.currency ?? MOEDA_PADRAO, embudoId: embudo.data.id, etapas: etapas.data ?? [], ahora: new Date(), nuevoId: randomUUID });
  if (!lote) return fail("state_conflict", t("Primero creá un embudo de ventas."), 409, { requestId });

  const error =
    (await sb.from("contacts").insert(lote.contactos)).error ?? (await sb.from("crm_leads").insert(lote.negocios)).error ?? (await sb.from("crm_tasks").insert(lote.tareas)).error;
  if (error) {
    await borrar(sb, orgId); // sin transacción: si algo falla no queda la mitad
    return fail("internal_error", error.message, 500, { requestId });
  }
  await audit({ action: "ejemplo.cargado", actorUserId: authz.user.id, organizationId: orgId, resourceType: "organization", resourceId: orgId, requestId, metadata: { contactos: lote.contactos.length, negocios: lote.negocios.length } });
  return ok({ contactos: lote.contactos.length, negocios: lote.negocios.length }, { requestId, status: 201 });
}

export async function DELETE(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "settings_ejemplo" });
  if (!authz.ok) return authz.response;
  const orgId = authz.org.orgId;
  const error = await borrar(await createClient(), orgId);
  if (error) return fail("internal_error", error, 500, { requestId });
  await audit({ action: "ejemplo.borrado", actorUserId: authz.user.id, organizationId: orgId, resourceType: "organization", resourceId: orgId, requestId, metadata: {} });
  return ok({ borrado: true }, { requestId });
}
