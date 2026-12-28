import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Inicio } from "@/components/inicio/Inicio";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { temaDeSettings } from "@/lib/branding/tema/esquema";
import { cargarInicio } from "@/lib/inicio/cargar.server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Início" };

export default async function InicioPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const sb = await createClient();
  const ahora = new Date();
  const [d, settings] = await Promise.all([
    cargarInicio(sb, { orgId: org.orgId, userId: user.id, role: org.role, zona: user.timezone ?? null }, ahora),
    sb.from("organizations").select("settings").eq("id", org.orgId).maybeSingle(),
  ]);
  return (
    <Inicio
      d={d}
      plantilla={temaDeSettings(settings.data?.settings ?? null)?.plantilla ?? "clasica"}
      ahora={ahora.getTime()}
      gestiona={ROLE_RANK[org.role] >= ROLE_RANK.manager && !user.support}
    />
  );
}
