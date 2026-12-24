"use client";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { MagnifyingGlass } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { CommandPalette } from "@/components/shell/CommandPalette";

export function SearchTrigger() {
  const t = useT();
  const [open, setOpen] = useState(false);

  // `enableOnFormTags`: o atalho precisa funcionar com o cursor dentro do
  // composer do inbox, que é onde o operador passa o dia.
  useHotkeys("mod+k", () => setOpen(true), { preventDefault: true, enableOnFormTags: true });

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="h-11 w-11 shrink-0 justify-center gap-2 border border-border bg-transparent px-0 text-muted-foreground md:h-9 md:w-full md:max-w-xs md:justify-start md:px-3"
        onClick={() => setOpen(true)}
        aria-label={t("Buscar...")}
      >
        <MagnifyingGlass size={14} aria-hidden />
        <span className="hidden md:inline">{t("Buscar...")}</span>
        <kbd className="ml-2 hidden md:inline rounded-md border bg-muted px-1.5 py-0.5 text-[10px]">⌘K</kbd>
      </Button>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
}
