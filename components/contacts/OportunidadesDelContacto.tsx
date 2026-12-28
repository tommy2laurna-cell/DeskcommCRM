"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { Recorrido } from "@/components/plantillas/Recorrido";
import { useT } from "@/hooks/i18n/useT";
import { Skeleton } from "@/components/ui/skeleton";
import { apiClient } from "@/lib/api/client";
import { formatCentsCorto, MOEDA_PADRAO } from "@/lib/money";

interface LeadDelResumen {
  id: string;
  title: string;
  status: string;
  value_cents: number | null;
  currency: string | null;
  funil_nome?: string | null;
  etapa_nome?: string | null;
}

/** Mismas palabras que el panel del Inbox (`STATUS_DO_LEAD`): el banco guarda open/won/lost. */
const ESTADO: Record<string, string> = { open: "Aberto", won: "Ganho", lost: "Perdido" };

const useOportunidades = (contactId: string) =>
  useQuery({
    queryKey: ["contacto-oportunidades", contactId],
    enabled: !!contactId,
    queryFn: () =>
      apiClient.get<{ data: { leads: LeadDelResumen[] } }>(`/api/v1/contacts/${contactId}/crm-summary`),
  });

/** El recorrido de la oportunidad abierta más reciente. Sin ninguna abierta no se dibuja nada. */
export function RecorridoDelContacto({ contactId }: { contactId: string }) {
  const abierta = useOportunidades(contactId).data?.data.leads.find((l) => l.status === "open");
  return abierta ? <Recorrido leadId={abierta.id} /> : null;
}

/**
 * Las oportunidades (leads) del contacto, para la ficha. Usa la ruta que ya consulta el panel del Inbox
 * (`/api/v1/contacts/[id]/crm-summary`): no hay consulta nueva.
 */
export function OportunidadesDelContacto({ contactId }: { contactId: string }) {
  const t = useT();
  const q = useOportunidades(contactId);

  if (q.isLoading) return <Skeleton className="h-16 w-full" />;
  if (q.isError) return <p className="text-sm text-text-muted">{t("Não consegui ler estes dados.")}</p>;
  const leads = q.data?.data.leads ?? [];
  if (leads.length === 0) return <p className="text-sm text-text-muted">{t("Sem leads.")}</p>;

  return (
    <ul className="divide-y divide-border">
      {leads.map((l) => (
        <li key={l.id}>
          <Link href={`/app/leads/${l.id}`} className="block py-2.5 hover:bg-accent/5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-medium text-text">{l.title}</span>
              <span className="shrink-0 text-xs tabular-nums text-text-muted">
                {l.value_cents != null ? formatCentsCorto(l.value_cents, l.currency ?? MOEDA_PADRAO) : "—"}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-text-muted">
              <span className="truncate">{[l.funil_nome, l.etapa_nome].filter(Boolean).join(" · ")}</span>
              <span className="shrink-0">{t(ESTADO[l.status] ?? l.status)}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
