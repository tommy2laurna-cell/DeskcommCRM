"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import type { Exportable } from "@/lib/exportar/csv-de-la-organizacion";

const ARCHIVOS: { que: Exportable; rotulo: string }[] = [
  { que: "contactos", rotulo: "Contatos" },
  { que: "negocios", rotulo: "Negócios" },
  { que: "conversaciones", rotulo: "Conversas" },
];

export function ExportarDados() {
  const t = useT();
  return (
    <Card data-testid="exportar-dados" className="max-w-2xl space-y-4 p-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">{t("Levar seus dados")}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Baixa tudo o que esta organização tem carregado, em arquivos CSV que abrem no Excel. As fotos, áudios e documentos das conversas vão na cópia de segurança; o CSV diz o nome de cada um.",
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ARCHIVOS.map(({ que, rotulo }) => (
          <Button key={que} asChild variant="outline">
            <a href={`/api/v1/exports/${que}`} download data-testid={`exportar-${que}`}>
              {t(rotulo)}
            </a>
          </Button>
        ))}
      </div>
    </Card>
  );
}
