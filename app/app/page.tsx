import { redirect } from "next/navigation";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { temaDeSettings } from "@/lib/branding/tema/esquema";
import { destinosDaInterface, homeDaInterface } from "@/lib/navigation/interface";
import { createClient } from "@/lib/supabase/server";

export default async function AppHome() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  const plataforma = user.is_platform_admin && !user.support;
  if (org) {
    // Con una plantilla elegida, Inicio es su figura principal y es a donde se entra. Sin plantilla se sigue entrando a la bandeja.
    const { data } = await (await createClient()).from("organizations").select("settings").eq("id", org.orgId).maybeSingle();
    const tema = temaDeSettings(data?.settings ?? null);
    const veInicio = destinosDaInterface(org.interface_settings, plataforma, org.role).some((d) => d.href === "/app/inicio");
    if (tema && tema.plantilla !== "clasica" && veInicio) redirect("/app/inicio");
  }
  redirect(homeDaInterface(org?.interface_settings, plataforma, org?.role ?? null));
}
