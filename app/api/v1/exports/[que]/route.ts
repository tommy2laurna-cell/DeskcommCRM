/**
 * GET /api/v1/exports/{contactos|negocios|conversaciones} — todos los datos de la
 * organización activa en CSV. Solo administradores; queda en la auditoría.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { audit, isServiceRoleConfigured } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { csvDeLaOrganizacion, EXPORTABLES, type Exportable } from "@/lib/exportar/csv-de-la-organizacion";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function nombreDePersona(id: string): Promise<string | null> {
  if (!isServiceRoleConfigured()) return id;
  const { data } = await createAdminClient().auth.admin.getUserById(id);
  return (data?.user?.user_metadata?.full_name as string | undefined) ?? data?.user?.email ?? id;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ que: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "exports" });
  if (!authz.ok) return authz.response;
  const { que } = await ctx.params;
  if (!(EXPORTABLES as readonly string[]).includes(que)) {
    return fail("not_found", "Essa exportação não existe.", 404, { requestId });
  }

  const db = await createClient();
  const organizationId = authz.org.orgId;
  const { data: org } = await db.from("organizations").select("timezone").eq("id", organizationId).maybeSingle();
  const partes = csvDeLaOrganizacion({
    db,
    organizationId,
    que: que as Exportable,
    zona: (org as { timezone: string | null } | null)?.timezone,
    nombreDePersona,
  });

  await audit({
    action: "organization.data_exported",
    actorUserId: authz.user.id,
    organizationId,
    resourceType: "organization",
    resourceId: organizationId,
    requestId,
    metadata: { actor_type: "user", exportado: que },
  });

  const utf8 = new TextEncoder();
  const cuerpo = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await partes.next();
        if (done) controller.close();
        else controller.enqueue(utf8.encode(value));
      } catch (e) {
        // La descarga se corta: mejor un error a la vista que un archivo incompleto que parece entero.
        logger.error("exports.failed", { request_id: requestId, exportado: que, error: e instanceof Error ? e.message : String(e) });
        controller.error(e);
      }
    },
    async cancel() {
      await partes.return(undefined);
    },
  });

  return new Response(cuerpo, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${que}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
      "x-request-id": requestId,
    },
  });
}
