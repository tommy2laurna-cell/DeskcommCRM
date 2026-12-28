"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { vars } from "@/components/inicio/piezas";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { PasoDelRecorrido } from "@/lib/leads/recorrido";
import { formatCentsCorto, MOEDA_PADRAO } from "@/lib/money";
import { tintaDeEtapa } from "@/lib/plantillas/geometria";

interface Respuesta {
  id: string;
  title: string;
  value_cents: number | null;
  currency: string | null;
  pasos: PasoDelRecorrido[];
}

/** Por dónde va un negocio: sus etapas, el día en que llegó a cada una y cuánto estuvo. La plantilla decide cómo se dibuja (app/plantillas.css). */
export function Recorrido({ leadId }: { leadId: string }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const { data } = useQuery({
    queryKey: ["lead-recorrido", leadId],
    queryFn: () => apiClient.get<{ data: Respuesta }>(`/api/v1/leads/${leadId}/recorrido`),
  });
  // Es un resumen de lo que la línea de tiempo ya cuenta: si no llega, la ficha sigue completa sin él.
  const r = data?.data;
  if (!r || r.pasos.length === 0) return null;
  const dia = new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit" });
  const cuanto = (n: number) => (n === 0 ? t("menos de un día") : n === 1 ? t("1 día") : `${n} ${t("días")}`);
  return (
    <section className="pl-recorrido" aria-label={`${t("Recorrido de")} ${r.title}`}>
      <header>
        <h3>
          <Link href={`/app/leads/${r.id}`} className="hover:underline">
            {r.title}
          </Link>
        </h3>
        {r.value_cents !== null && <p className="pl-grande tabular-nums">{formatCentsCorto(r.value_cents, r.currency ?? MOEDA_PADRAO)}</p>}
      </header>
      <ol style={vars({ "--n": r.pasos.length })}>
        {r.pasos.map((p, i) => (
          <li
            key={p.id}
            title={p.nombre}
            data-paso={p.paso}
            aria-current={p.paso === "actual" ? "step" : undefined}
            style={vars({ "--i": i, "--d": Math.min(p.dias ?? 0, 60), ...tintaDeEtapa(i, r.pasos.length) })}
          >
            <b>{p.nombre}</b>
            <span className="tabular-nums">
              {p.llegada && p.paso !== "falta" && dia.format(new Date(p.llegada))}
              {p.dias !== null && p.paso !== "falta" && `, ${cuanto(p.dias)}`}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
