"use client";
import { Droppable } from "@hello-pangea/dnd";
import { useRef, type CSSProperties, type ReactNode } from "react";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";
import { sumarPorMoneda } from "@/lib/inicio/calculo";
import { formatCentsCorto, MOEDA_PADRAO } from "@/lib/money";
import type { Lead } from "@/lib/types/leads";
import type { Stage } from "@/lib/kanban/types";
import { buildCardInput } from "@/lib/kanban/card-state";
import { intervaloDaColuna } from "@/lib/kanban/selecao";
import { KanbanCard, type GestoDeSelecao } from "./KanbanCard";

import type { PuntajeCalculado } from "@/lib/puntaje/reglas";

interface StageColumnProps {
  stage: Stage;
  leads: Lead[];
  pipelineId: string;
  /** owner_user_id → nome, resolvido no board. O dono agente vem no lead. */
  ownerNames?: Map<string, string | null>;
  /** ids que o radar classificou como esfriando (fonte única, não recalculada). */
  coolingIds?: Set<string>;
  /** Propostas de retomada vivas, por lead. */
  reactivations?: Map<string, { proposalId: string; expiresAt: string }>;
  /** `settings.canonical_tags` do pipeline — a única tag que fica no card. */
  canonicalTags?: string[];
  selectedLeadIds?: Set<string>;
  /** leadId → quantos eventos remotos já chegaram (muda = pulsa de novo). */
  pulses?: Map<string, number>;
  /** leadId → puntaje de prioridad ya calculado por el board. */
  puntajes?: Map<string, PuntajeCalculado>;
  /**
   * Marca/desmarca um conjunto de uma vez — a etapa inteira, ou o intervalo do
   * shift+clique. Existe separado de `onSelect` porque a coluna é a única que
   * sabe a ordem VISÍVEL dos cards (é ela que recebe a lista já filtrada), e
   * resolver o intervalo no board significaria reconstruir essa ordem lá.
   */
  onSelectMany?: (leadIds: string[], marcar: boolean) => void;
  /** Abrir o dossiê — atravessa o board até o card, como `pulses`. */
  onOpen?: (leadId: string) => void;
  /** Variables de la plantilla para esta etapa (tono, ancho). */
  estilo?: CSSProperties;
  /** La figura que la plantilla dibuja detrás de la columna (el agua del Tanque). */
  fondo?: ReactNode;
}

export function StageColumn({
  stage,
  leads,
  pipelineId,
  ownerNames,
  coolingIds,
  reactivations,
  canonicalTags,
  selectedLeadIds,
  pulses,
  puntajes,
  onSelectMany,
  onOpen,
  estilo,
  fondo,
}: StageColumnProps) {
  const t = useT();
  // Cada moneda por su lado: sumar pesos con dólares da un número que no existe.
  const sumas = sumarPorMoneda(leads, MOEDA_PADRAO).filter((s) => s.cents > 0);

  const idsVisiveis = leads.map((l) => l.id);
  const selecionadosAqui = idsVisiveis.filter((id) => selectedLeadIds?.has(id)).length;
  const todosSelecionados = idsVisiveis.length > 0 && selecionadosAqui === idsVisiveis.length;

  // A âncora do shift+clique. `useRef` e não `useState` de propósito: mudar a
  // âncora não muda nada na tela, e um `setState` aqui remontaria a coluna
  // inteira — inclusive o `Droppable` — a cada card marcado.
  const ancora = useRef<string | null>(null);

  const aoSelecionar = (leadId: string, gesto: GestoDeSelecao) => {
    if (gesto === "intervalo") {
      const faixa = intervaloDaColuna(idsVisiveis, ancora.current, leadId);
      ancora.current = leadId;
      onSelectMany?.(faixa, true);
      return;
    }
    ancora.current = leadId;
    onSelectMany?.([leadId], !selectedLeadIds?.has(leadId));
  };

  const alternarEtapa = () => {
    ancora.current = null;
    onSelectMany?.(idsVisiveis, !todosSelecionados);
  };
  const accentStyle: CSSProperties | undefined = stage.color
    ? { backgroundColor: stage.color }
    : undefined;

  return (
    <div
      className="pl-col flex w-[85vw] max-w-80 shrink-0 snap-start flex-col bg-text/[0.04] lq-columna sm:w-80"
      style={estilo}
      data-cierre={stage.is_won ? "ganada" : stage.is_lost ? "perdida" : undefined}
    >
      {fondo}
      <div className="pl-col-cab group/etapa flex items-center gap-2 border-b border-border px-3 py-2.5">
        {/* "Selecionar a etapa inteira" é o gesto que faz a ação em lote valer a
            pena: sem ele, mover trinta cards deixa de ser trinta arrastes e vira
            trinta cliques com modificador. Fica no cabeçalho porque é ali que a
            etapa é um objeto — o mesmo lugar onde já se lê a contagem dela.
            Indeterminado quando a seleção é parcial: "alguns" e "nenhum" não
            podem ter a mesma aparência num controle que o próximo clique
            inverte. */}
        <input
          type="checkbox"
          checked={todosSelecionados}
          ref={(el) => {
            if (el) el.indeterminate = selecionadosAqui > 0 && !todosSelecionados;
          }}
          disabled={idsVisiveis.length === 0}
          onChange={alternarEtapa}
          aria-label={
            todosSelecionados
              ? `${t("Desmarcar todos em")} ${stage.name}`
              : `${t("Selecionar todos em")} ${stage.name}`
          }
          className={cn(
            "h-4 w-4 shrink-0 cursor-pointer accent-accent transition-opacity",
            "focus:opacity-100 disabled:cursor-default",
            selecionadosAqui > 0 ? "opacity-100" : "opacity-0 group-hover/etapa:opacity-100",
          )}
        />
        <span
          className={cn(
            "h-2 w-2 rounded-full",
            !stage.color && "bg-text-muted/40",
          )}
          style={accentStyle}
          aria-hidden
        />
        <h2 className="flex-1 truncate text-sm font-semibold text-text">
          {stage.name}
        </h2>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium tabular-nums text-text-muted">
          {selecionadosAqui > 0 ? `${selecionadosAqui}/${leads.length}` : leads.length}
        </span>
      </div>

      {sumas.length > 0 && (
        <div className="pl-col-suma border-b border-border px-3 py-1.5 text-[11px] tabular-nums text-text-muted">
          {sumas.map((s) => formatCentsCorto(s.cents, s.moneda)).join(" · ")}
        </div>
      )}

      <Droppable droppableId={stage.id} type="LEAD">
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={cn(
              "pl-col-lista flex flex-1 flex-col gap-2 p-2 transition-colors",
              snapshot.isDraggingOver && "bg-accent/5",
            )}
          >
            {leads.map((lead, idx) => (
              <KanbanCard
                key={lead.id}
                card={buildCardInput(lead, {
                  stageName: stage.name,
                  ownerNames,
                  coolingIds,
                  reactivations,
                  canonicalTags,
                })}
                lead={lead}
                index={idx}
                pipelineId={pipelineId}
                isSelected={selectedLeadIds?.has(lead.id)}
                isSelecting={(selectedLeadIds?.size ?? 0) > 0}
                pulseCount={pulses?.get(lead.id) ?? 0}
                puntaje={puntajes?.get(lead.id) ?? null}
                onSelect={aoSelecionar}
                onOpen={onOpen}
              />
            ))}
            {provided.placeholder}
            {leads.length === 0 && !snapshot.isDraggingOver && (
              <div className="flex h-20 items-center justify-center text-[11px] text-text-muted">
                {t("vazio")}
              </div>
            )}
          </div>
        )}
      </Droppable>
    </div>
  );
}
