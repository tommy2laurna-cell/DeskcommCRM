"use client";
import { Droppable } from "@hello-pangea/dnd";
import { useEffect, useState, type ReactNode } from "react";

import { useT } from "@/hooks/i18n/useT";
import { sumarPorMoneda } from "@/lib/inicio/calculo";
import { idDeCelda, TRAMOS, tramoDe } from "@/lib/kanban/espera";
import type { Stage } from "@/lib/kanban/types";
import { formatCentsCorto, MOEDA_PADRAO } from "@/lib/money";
import type { Lead } from "@/lib/types/leads";

/**
 * Las abiertas cruzadas por etapa (filas) y tiempo en esa etapa (columnas): lo que está quieto queda a la derecha. Pasar una tarjeta a otra
 * fila la cambia de etapa, igual que en el tablero; las etapas de cierre reciben abajo.
 */
export function VistaEspera({ etapas, porEtapa, tarjeta }: { etapas: Stage[]; porEtapa: Map<string, Lead[]>; tarjeta: (lead: Lead, etapa: Stage, i: number) => ReactNode }) {
  const t = useT();
  // El reloj se mueve solo: una tarjeta que cumple un día cambia de columna sin recargar.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  const cierres = etapas.filter((e) => e.is_won || e.is_lost);
  return (
    <div className="pl-espera" role="region" aria-label={t("Espera por etapa")} tabIndex={0}>
      <div className="pl-espera-cab" aria-hidden="true">
        <span />
        {TRAMOS.map((x) => (
          <span key={x.id}>{t(x.nombre)}</span>
        ))}
      </div>
      {etapas
        .filter((e) => !e.is_won && !e.is_lost)
        .map((e) => {
          const lista = (porEtapa.get(e.id) ?? []).filter((l) => l.status === "open");
          return (
            <section key={e.id} aria-label={`${e.name}, ${lista.length}`} className="pl-espera-fila">
              <header>
                <h2>{e.name}</h2>
                <p className="tabular-nums">
                  {sumarPorMoneda(lista, MOEDA_PADRAO)
                    .map((s) => formatCentsCorto(s.cents, s.moneda))
                    .join(" · ")}
                </p>
              </header>
              {TRAMOS.map((x) => {
                const mias = lista.filter((l) => tramoDe(l, ahora) === x.id);
                return (
                  <Droppable key={x.id} droppableId={idDeCelda(e.id, x.id)} type="LEAD">
                    {(zona, estado) => (
                      <div ref={zona.innerRef} {...zona.droppableProps} data-tramo={x.id} data-sobre={estado.isDraggingOver ? "" : undefined} role="group" aria-label={`${e.name}, ${t(x.nombre)}`}>
                        {mias.map((l, i) => tarjeta(l, e, i))}
                        {zona.placeholder}
                      </div>
                    )}
                  </Droppable>
                );
              })}
            </section>
          );
        })}
      {cierres.length > 0 && (
        <div className="pl-espera-cierres">
          <span>{t("Soltá acá para cerrar")}</span>
          {cierres.map((e) => (
            <Droppable key={e.id} droppableId={idDeCelda(e.id, "cierre")} type="LEAD">
              {(zona, estado) => (
                <div ref={zona.innerRef} {...zona.droppableProps} data-sobre={estado.isDraggingOver ? "" : undefined}>
                  {e.name}
                  <span className="hidden">{zona.placeholder}</span>
                </div>
              )}
            </Droppable>
          ))}
        </div>
      )}
    </div>
  );
}
