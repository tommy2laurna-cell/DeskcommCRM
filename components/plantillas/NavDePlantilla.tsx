"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ConnectionHealthDot } from "@/components/connections/ConnectionHealthDot";
import { VersionFooter } from "@/components/shell/VersionFooter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { destinosDaInterface } from "@/lib/navigation/interface";
import { NAV_DESTINATIONS, sidebarGroups } from "@/lib/navigation/registry";
import { DotsThree } from "@/lib/ui/icons";

/** Lo del día va a la vista; lo demás, en «Más». El orden es el de uso. */
const DEL_DIA = ["/app/inicio", "/app/inbox", "/app/kanban", "/app/contacts", "/app/agenda", "/app/tasks"];
/** El tablero vive en /app/pipelines/[id], detrás de la lista de embudos. */
const TAMBIEN: Record<string, string> = { "/app/kanban": "/app/pipelines" };

/**
 * El menú de las plantillas que no usan la barra lateral. Sale del mismo registro que la barra (`lib/navigation`): los permisos y la
 * interfaz por persona rigen igual, y una pantalla nueva aparece sola en «Más». Dónde se dibuja (arriba, abajo o al costado) lo decide
 * app/plantillas.css.
 */
export function NavDePlantilla() {
  const t = useT();
  const pathname = usePathname();
  const { user, activeOrg } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const plataforma = user.is_platform_admin && !user.support;
  const rol = activeOrg?.role ?? null;
  const visibles = new Set<string>(destinosDaInterface(activeOrg?.interface_settings, plataforma, rol).map((d) => d.href));
  const delDia = DEL_DIA.flatMap((h) => NAV_DESTINATIONS.filter((d) => d.href === h && visibles.has(h)));
  const resto = sidebarGroups(plataforma, rol, activeOrg?.interface_settings)
    .map((g) => ({ ...g, items: g.items.filter((i) => !delDia.some((d) => d.href === i.href)) }))
    .filter((g) => g.items.length > 0 || g.group.hub);
  const activo = (href: string) => [href, TAMBIEN[href]].some((h) => h !== undefined && (pathname === h || pathname.startsWith(`${h}/`)));
  const cerrar = () => setAbierto(false);

  return (
    <nav className="pl-nav" aria-label={t("Navegação principal")}>
      {delDia.map(({ href, label, icon: Icono }) => (
        <Link key={href} href={href} className="pl-nav-item" aria-current={activo(href) ? "page" : undefined}>
          <Icono size={18} weight={activo(href) ? "fill" : "regular"} aria-hidden />
          <span>{t(label)}</span>
        </Link>
      ))}
      <Popover open={abierto} onOpenChange={setAbierto}>
        <PopoverTrigger asChild>
          <button type="button" className="pl-nav-item" aria-current={!delDia.some((d) => activo(d.href)) ? "page" : undefined}>
            <DotsThree size={18} weight="bold" aria-hidden />
            <span>{t("Más")}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-[min(34rem,calc(100dvh-7rem))] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto p-4" aria-label={t("Más secciones")}>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {resto.map(({ group, items }) => (
              <section key={group.id} aria-label={t(group.label)}>
                <h2 className="mb-1 text-xs font-medium text-text-muted">{t(group.label)}</h2>
                <ul>
                  {items.map(({ href, label, icon: Icono, healthDot }) => (
                    <li key={href}>
                      <Link href={href} onClick={cerrar} aria-current={activo(href) ? "page" : undefined} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-text hover:bg-text/5 aria-[current=page]:font-semibold">
                        <Icono size={16} aria-hidden />
                        <span className="truncate">{t(label)}</span>
                        {healthDot && <ConnectionHealthDot className="ml-auto" />}
                      </Link>
                    </li>
                  ))}
                  {group.hub && (
                    <li>
                      <Link href={group.hub.href} onClick={cerrar} className="block rounded-md px-2 py-1.5 text-sm font-medium text-text underline-offset-4 hover:underline">
                        {t(group.hub.label)}
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            ))}
          </div>
          <VersionFooter collapsed={false} onNavigate={cerrar} />
        </PopoverContent>
      </Popover>
    </nav>
  );
}
