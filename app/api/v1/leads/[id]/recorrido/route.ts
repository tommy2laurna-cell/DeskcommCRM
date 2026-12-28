/**
 * GET /api/v1/leads/[id]/recorrido
 *
 * Las etapas del embudo de un negocio con el día en que llegó a cada una y cuánto estuvo. Solo lectura: quien lo prueba es la RLS del que
 * llama, y además se filtra por la organización de la sesión.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { recorridoDelNegocio } from "@/lib/leads/recorrido";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "crm_leads" });
  if (!authz.ok) return authz.response;
  const { id } = await ctx.params;
  const sb = await createClient();
  const { data: lead, error } = await sb
    .from("crm_leads")
    .select("id, title, value_cents, currency, pipeline_id, stage_id, created_at, stage_changed_at")
    .eq("id", id)
    .eq("organization_id", authz.org.orgId)
    .maybeSingle();
  if (error) return fail("internal_error", error.message, 500, { requestId });
  if (!lead) return fail("not_found", traduzir("Negócio não encontrado.", authz.user.idioma), 404, { requestId });

  const [etapas, cambios] = await Promise.all([
    sb.from("crm_stages").select("id, name, position, is_won, is_lost, is_archived").eq("organization_id", authz.org.orgId).eq("pipeline_id", lead.pipeline_id),
    sb
      .from("crm_lead_activities")
      .select("performed_at, payload")
      .eq("organization_id", authz.org.orgId)
      .eq("lead_id", id)
      .eq("type", "stage_changed")
      .order("performed_at", { ascending: true })
      .limit(500),
  ]);
  const falla = etapas.error ?? cambios.error;
  if (falla) return fail("internal_error", falla.message, 500, { requestId });
  return ok(
    {
      id: lead.id,
      title: lead.title,
      value_cents: lead.value_cents,
      currency: lead.currency,
      pasos: recorridoDelNegocio(lead, etapas.data ?? [], cambios.data ?? [], new Date()),
    },
    { requestId },
  );
}
