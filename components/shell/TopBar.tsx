"use client";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AlertsBell } from "./AlertsBell";
import { MobileSidebar } from "./MobileSidebar";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { SearchTrigger } from "./SearchTrigger";

/** `marca` y `nav`: solo en las plantillas que llevan el menú arriba; sin ellas la barra es la de siempre. */
export function TopBar({ marca, nav }: { marca?: ReactNode; nav?: ReactNode }) {
  return (
    <header className={cn("sticky top-0 z-20 flex h-12 items-center justify-between gap-2 border-b border-border bg-bg/85 px-3 md:gap-4 md:px-6", (marca || nav) && "pl-barra")}>
      <div className="flex min-w-0 items-center gap-2">
        <MobileSidebar />
        {marca}
        <TenantSwitcher />
      </div>
      {nav}
      <div className={cn("flex min-w-0 md:flex-1 md:justify-center md:max-w-md", (marca || nav) && "pl-buscador")}>
        <SearchTrigger />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <AlertsBell />
        <UserMenu />
      </div>
    </header>
  );
}
