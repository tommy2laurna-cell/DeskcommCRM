import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH /api/v1/settings/meta — pone, cambia o saca (`null`) la meta de ventas del mes (manager+).
 *
 * Vive en `organizations.settings.meta_mes`, igual que `puntaje` y `routing`: un importe y una moneda, sin tabla nueva. La lee Inicio
 * (lib/inicio/cargar.server.ts). Escribe con el cliente admin por la misma razón que `settings/puntaje`: la única policy de escritura
 * de `organizations` es de plataforma. El gate es el de arriba y el filtro por organización es explícito.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { ApiError } from "@/lib/api/types";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import type { Json } from "@/lib/database.types";
import { metaSchema } from "@/lib/inicio/calculo";
import { validateRequest } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const cuerpo = z.object({ meta: metaSchema.nullable() }).strict();

export async function PATCH(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "settings_meta" });
  if (!authz.ok) return authz.response;

  let meta;
  try {
    ({ meta } = await validateRequest(cuerpo, req));
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, { details: err.details as Record<string, unknown> | undefined, requestId });
    }
    throw err;
  }

  const admin = createAdminClient();
  const { data: fila, error: readErr } = await admin.from("organizations").select("settings").eq("id", authz.org.orgId).maybeSingle();
  if (readErr) return fail("internal_error", readErr.message, 500, { requestId });

  const { meta_mes: anterior, ...resto } = (fila?.settings as Record<string, unknown> | null) ?? {};
  const settings = (meta ? { ...resto, meta_mes: meta } : resto) as Json;
  const { error: updErr } = await admin.from("organizations").update({ settings }).eq("id", authz.org.orgId);
  if (updErr) return fail("internal_error", updErr.message, 500, { requestId });

  void audit({
    action: "meta.config_changed",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    metadata: { anterior: anterior ?? null, meta },
  });
  return ok({ meta }, { requestId });
}
