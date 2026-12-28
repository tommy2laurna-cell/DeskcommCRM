"use client";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";

export function BotonImprimir() {
  const t = useT();
  return (
    <Button type="button" onClick={() => window.print()}>
      {t("Imprimir o guardar en PDF")}
    </Button>
  );
}
