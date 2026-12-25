"use server";

import { supportWriteError } from "@/lib/impersonate/support";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { audit } from "@/lib/audit";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { esConflictoDeMarca, guardadoDeMarca, marcaConTema } from "@/lib/branding/tema/guardado";
import { aObjeto, MAX_ARCHIVO, validarTema } from "@/lib/branding/tema/esquema";
import { createAdminClient } from "@/lib/supabase/admin";

export type UpdateTemaDaOrganizacaoResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "validation_failed"
        | "unauthenticated"
        | "forbidden_tenant"
        | "forbidden_role"
        | "mfa_required"
        | "branding_conflict"
        | "nao_gravou"
        | "db_error";
      /** Para `validation_failed`: TODOS los problemas del tema, no solo el primero. */
      problemas?: string[];
      details?: unknown;
    };

/**
 * Guarda el TEMA de la organización (`organizations.settings.branding.tema`), o lo borra (`null` = volver a lo de
 * fábrica). Misma puerta que `updateMarcaDaOrganizacao` — mismo papel (admin), mismo segundo factor, misma función SQL —:
 * leé el encabezado de aquella para el porqué de cada paso. Lo que cambia:
 *
 *  - El servidor valida con el validador ESTRICTO (`validarTema`) y guarda lo que ese validador devuelve, no lo que
 *    mandó el cliente. Una clave rara, un valor fuera de la lista o un color mal formado = rechazo con todos los
 *    problemas; no se guarda nada.
 *  - El id de la organización sale de la SESIÓN (`resolveActiveOrg`). Esta acción no tiene parámetro de organización:
 *    no hay campo que un cliente pueda falsificar para tocar el tema de otra.
 *  - `fn_definir_marca_da_organizacao` reemplaza `branding` entero y solo preserva `logo_path`, así que acá se lee lo
 *    que hay y se manda todo junto (`marcaConTema`): guardar el tema no borra el nombre ni el color.
 *
 * Sin migración SQL: la función acepta cualquier clave dentro de `branding` (solo valida `accent_hex`).
 */
export async function updateTemaDaOrganizacao(input: unknown, leido?: string): Promise<UpdateTemaDaOrganizacaoResult> {
  let tema: Record<string, unknown> | null = null;
  if (input !== null) {
    // Tope de tamaño ANTES de recorrer nada: es lo que llega del navegador.
    let tamano = Number.POSITIVE_INFINITY;
    try {
      tamano = new TextEncoder().encode(JSON.stringify(input) ?? "").length;
    } catch {
      tamano = Number.POSITIVE_INFINITY;
    }
    if (tamano > MAX_ARCHIVO) {
      return { ok: false, error: "validation_failed", problemas: [`el tema pesa más de ${MAX_ARCHIVO / 1024} KB`] };
    }
    const validado = validarTema(input);
    if (!validado.ok) return { ok: false, error: "validation_failed", problemas: validado.problemas };
    tema = aObjeto(validado.tema);
  }

  const authUser = await loadAuthUser();
  if (!authUser) return { ok: false, error: "unauthenticated" };
  if (supportWriteError(authUser.support)) return { ok: false, error: "forbidden_role" };
  const activeOrg = await resolveActiveOrg(authUser);
  if (!activeOrg) return { ok: false, error: "forbidden_tenant" };
  if (!authUser.is_platform_admin && ROLE_RANK[activeOrg.role] < ROLE_RANK.admin) {
    return { ok: false, error: "forbidden_role" };
  }
  if (await mfaEmDivida()) return { ok: false, error: "mfa_required" };

  const hdrs = await headers();
  const requestId = hdrs.get("x-request-id");
  const ip = hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const userAgent = hdrs.get("user-agent") ?? null;

  const admin = createAdminClient();
  const { data: fila, error: errorAlLeer } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", activeOrg.orgId)
    .maybeSingle();
  if (errorAlLeer) return { ok: false, error: "db_error", details: errorAlLeer.message };

  const marca = marcaConTema(fila?.settings ?? null, tema);
  const { data, error } = await admin.rpc(
    ...guardadoDeMarca(activeOrg.orgId, authUser.id, fila?.settings ?? null, marca, leido),
  );
  if (error) {
    if (error.code === "42501") return { ok: false, error: "forbidden_role" };
    if (error.code === "22023") return { ok: false, error: "validation_failed", details: error.message };
    if (esConflictoDeMarca(error)) return { ok: false, error: "branding_conflict" };
    return { ok: false, error: "db_error", details: error.message };
  }
  // Catraca del 0-linhas (issue #144): `data` es el row_count; 0 = no se grabó nada.
  if (data !== 1) return { ok: false, error: "nao_gravou" };

  await audit({
    action: "org.branding_updated",
    actorUserId: authUser.id,
    organizationId: activeOrg.orgId,
    resourceType: "organization",
    resourceId: activeOrg.orgId,
    requestId,
    ip,
    userAgent,
    // FORMA, nunca identidad: ni el nombre del tema ni colores entran a la auditoría.
    metadata: { fields_changed: ["tema"], tema_definido: tema !== null },
  });

  // `/app` como LAYOUT: el bloque de estilo del tema lo emite el layout de `/app`.
  revalidatePath("/app", "layout");
  return { ok: true };
}
