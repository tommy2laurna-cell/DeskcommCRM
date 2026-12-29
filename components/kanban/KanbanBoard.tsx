"use client";
import { useCallback, useMemo, useState } from "react";
import { DragDropContext, type DropResult } from "@hello-pangea/dnd";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Agua } from "@/components/inicio/figuras";
import { vars } from "@/components/inicio/piezas";
import { usePlantilla } from "@/components/plantillas/contexto";
import { Picos } from "@/components/plantillas/Picos";
import { sumarPorMoneda } from "@/lib/inicio/calculo";
import { buildCardInput } from "@/lib/kanban/card-state";
import { etapaDeCelda } from "@/lib/kanban/espera";
import { formatCentsCorto, MOEDA_PADRAO } from "@/lib/money";
import { tintaDeEtapa } from "@/lib/plantillas/geometria";
import { useT } from "@/hooks/i18n/useT";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty";
import { Kanban } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import { useBoard } from "@/hooks/kanban/useBoard";
import { useMoveCard } from "@/hooks/kanban/useMoveCard";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useAtRiskLeads } from "@/hooks/leads/useAtRiskLeads";
import { useReactivations } from "@/hooks/leads/useReactivations";
import { midpoint } from "@/lib/kanban/fractional-indexing";
import type { Lead } from "@/lib/types/leads";
import type { BoardData, Pipeline, Stage } from "@/lib/kanban/types";
import { KanbanCard } from "./KanbanCard";
import { StageColumn } from "./StageColumn";
import { VistaEspera } from "./VistaEspera";
import { LeadDossier } from "./LeadDossier";
import { camposDoFunil } from "@/lib/leads/campos-do-funil";
import { usePuntajeReglas } from "@/hooks/puntaje/usePuntajeReglas";
import { calcularPuntaje, type PuntajeCalculado } from "@/lib/puntaje/reglas";

interface KanbanBoardProps {
  pipelineId: string;
  /** Optional override: if provided, skips internal useBoard fetch. */
  stages?: Stage[];
  leads?: Lead[];
  pipeline?: Pipeline;
  selectedIds?: string[];
  /**
   * Ids que chegaram por evento remoto, quando o board recebe os dados de fora.
   *
   * Quem assina o realtime é quem chama `useBoard` com o pipeline — e nesta
   * página é o _client, não este componente (aqui `useBoard(null)` fica
   * desligado por causa do `useExternal`). Sem esta prop o pulso nasce no lugar
   * certo e morre na fronteira: o dado vem por prop e o sinal ficava para trás.
   */
  pulses?: Map<string, number>;
  onSelectionChange?: (ids: string[]) => void;
  /** Lead a abrir já na montagem (deep link `?lead=` — ver o dossiê abaixo). */
  leadInicial?: string | null;
  /** `espera`: las mismas tarjetas, por etapa y tiempo en la etapa. */
  vista?: "columnas" | "espera";
}

function groupLeadsByStage(
  stages: Stage[],
  leads: Lead[],
  puntajes?: Map<string, PuntajeCalculado> | null,
): Map<string, Lead[]> {
  const map = new Map<string, Lead[]>();
  for (const stage of stages) map.set(stage.id, []);
  for (const lead of leads) {
    const bucket = map.get(lead.stage_id);
    if (bucket) bucket.push(lead);
  }
  // Already ordered by position_in_stage at fetch time, but be defensive.
  for (const list of map.values()) {
    list.sort((a, b) => {
      // Orden por puntaje: el más alto primero; el empate cae al orden manual.
      if (puntajes) {
        const d = (puntajes.get(b.id)?.total ?? 0) - (puntajes.get(a.id)?.total ?? 0);
        if (d !== 0) return d;
      }
      return a.position_in_stage - b.position_in_stage;
    });
  }
  return map;
}

function BoardSkeleton() {
  return (
    <div className="flex gap-3 overflow-x-auto p-4">
      {[0, 1, 2].map((c) => (
        <div
          key={c}
          className="flex w-80 shrink-0 flex-col gap-2 rounded-lg border border-border bg-surface-muted/40 p-3"
        >
          <Skeleton className="h-5 w-32" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full animate-pulse" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function KanbanBoard({
  pipelineId,
  stages: stagesProp,
  leads: leadsProp,
  pipeline: pipelineProp,
  selectedIds,
  pulses: pulsesProp,
  onSelectionChange,
  leadInicial,
  vista = "columnas",
}: KanbanBoardProps) {
  const t = useT();
  const plantilla = usePlantilla();
  const qc = useQueryClient();
  const useExternal = stagesProp !== undefined && leadsProp !== undefined;
  const queryResult = useBoard(useExternal ? null : pipelineId);
  const moveCard = useMoveCard(pipelineId);
  const { data: members } = useAssignableMembers(true);
  const ownerNames = useMemo(
    () => new Map((members ?? []).map((m) => [m.user_id, m.full_name])),
    [members],
  );
  // Esfriando vem do MESMO radar que alimenta /app/radar — o board não
  // reclassifica nada (contrato §3.3). `em_voo` fica de fora: a IA já prometeu
  // voltar, então não há decisão pendente para o humano.
  const { data: atRisk } = useAtRiskLeads();
  // As propostas vivas vêm da MESMA forma que o risco: uma lista por org, que o
  // card consome sem saber de onde veio. Ver o cabeçalho da rota.
  const { data: propostasVivas } = useReactivations();
  const reactivations = useMemo(() => {
    const m = new Map<string, { proposalId: string; expiresAt: string }>();
    for (const p of propostasVivas ?? []) {
      m.set(p.lead_id, { proposalId: p.proposal_id, expiresAt: p.expires_at });
    }
    return m;
  }, [propostasVivas]);
  const coolingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of atRisk?.items ?? []) {
      if (item.pipeline_id !== pipelineId) continue;
      if (item.risk === "em_risco" || item.risk === "critico") ids.add(item.id);
    }
    return ids;
  }, [atRisk, pipelineId]);
  // A tag canônica do pipeline é a ÚNICA que fica no card (como ponto de 6px);
  // as outras saem para o hover. Já existe em settings — não inventa campo.
  const canonicalTags = useMemo(() => {
    const raw = (pipelineProp ?? queryResult.data?.pipeline)?.settings?.canonical_tags;
    return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === "string") : [];
  }, [pipelineProp, queryResult.data?.pipeline]);

  // O dossiê é do BOARD e não da página: ele precisa do lead inteiro e do nome
  // do estágio, que só existem aqui depois do agrupamento.
  //
  // `leadInicial` é o deep link: até aqui o dossiê SÓ abria por clique, então
  // nenhuma outra tela do produto conseguia apontar para um lead específico —
  // o histórico de captação tinha o id e nenhum lugar para levá-lo. Uma vez
  // aberto, o estado local manda (fechar não reabre pela URL).
  const [dossieId, setDossieId] = useState<string | null>(leadInicial ?? null);
  const [internalSelected, setInternalSelected] = useState<Set<string>>(new Set());
  const selectedLeadIds = useMemo(
    () => (selectedIds ? new Set(selectedIds) : internalSelected),
    [selectedIds, internalSelected],
  );

  const data = useExternal
    ? {
        pipeline: pipelineProp ?? ({} as Pipeline),
        stages: stagesProp,
        leads: leadsProp,
      }
    : queryResult.data;
  const isLoading = useExternal ? false : queryResult.isLoading;
  const isError = useExternal ? false : queryResult.isError;
  const error = useExternal ? null : queryResult.error;

  const leadDoDossie = dossieId
    ? (data?.leads.find((l) => l.id === dossieId) ?? null)
    : null;

  // Puntaje de prioridad: se calcula acá, con las reglas de la organización, y
  // viaja a la tarjeta ya resuelto (la tarjeta no sabe de reglas).
  const reglasDePuntaje = usePuntajeReglas();
  const [ordenPorPuntaje, setOrdenPorPuntaje] = useState(false);
  const puntajes = useMemo(() => {
    if (!data) return null;
    const ahora = new Date();
    const nombres = new Map(data.stages.map((s) => [s.id, s.name]));
    const m = new Map<string, PuntajeCalculado>();
    for (const l of data.leads) {
      if (l.status !== "open") continue;
      m.set(
        l.id,
        calcularPuntaje(
          {
            stageId: l.stage_id,
            valueCents: l.value_cents,
            source: l.source,
            ultimoContactoEn: l.last_activity_at ?? l.created_at,
            clienteEscribio: (l.conversa?.unread ?? 0) > 0,
          },
          reglasDePuntaje,
          ahora,
          (id) => nombres.get(id) ?? "esta etapa",
        ),
      );
    }
    return m;
  }, [data, reglasDePuntaje]);

  const grouped = useMemo(() => {
    if (!data) return null;
    return groupLeadsByStage(data.stages, data.leads, ordenPorPuntaje ? puntajes : null);
  }, [data, ordenPorPuntaje, puntajes]);

  // Um conjunto por vez, e não um card por vez: o board recebe o resultado do
  // gesto já resolvido pela coluna (um card, um intervalo, a etapa inteira). A
  // versão anterior só sabia alternar UM id, e é por isso que "selecionar tudo"
  // não existia — cada card exigia uma volta pelo estado.
  const handleSelectMany = useCallback(
    (leadIds: string[], marcar: boolean) => {
      const apply = (prev: Set<string>): Set<string> => {
        const next = new Set(prev);
        for (const id of leadIds) {
          if (marcar) next.add(id);
          else next.delete(id);
        }
        return next;
      };
      if (onSelectionChange) {
        onSelectionChange(Array.from(apply(selectedLeadIds)));
      } else {
        setInternalSelected((prev) => apply(prev));
      }
    },
    [onSelectionChange, selectedLeadIds],
  );

  const handleDragEnd = useCallback(
    (result: DropResult) => {
      if (!data || !grouped) return;
      const { source, destination, draggableId } = result;
      if (!destination) return;
      if (
        source.droppableId === destination.droppableId &&
        source.index === destination.index
      ) {
        return;
      }

      const lead = data.leads.find((l) => l.id === draggableId);
      if (!lead) return;

      const destStageId = etapaDeCelda(destination.droppableId);
      const destList = (grouped.get(destStageId) ?? []).filter(
        (l) => l.id !== draggableId,
      );
      // En «Espera» la columna es el tiempo, que no se elige: solo cuenta el cambio de fila, y la tarjeta entra al final de la etapa.
      if (vista === "espera" && destStageId === lead.stage_id) return;
      const indice = vista === "espera" ? destList.length : destination.index;

      const before = indice > 0 ? destList[indice - 1] : null;
      const after = indice < destList.length ? destList[indice] : null;

      const newPosition = midpoint(
        before?.position_in_stage ?? null,
        after?.position_in_stage ?? null,
      );

      if (Number.isNaN(newPosition)) {
        // Collision — Wave 8 will handle global rebalance. For now, abort silently.
        return;
      }

      const origen = data.stages.find((s) => s.id === lead.stage_id);
      const destino = data.stages.find((s) => s.id === destStageId);
      moveCard.mutate(
        {
          leadId: lead.id,
          stageId: destStageId,
          positionInStage: newPosition,
          expectedUpdatedAt: lead.updated_at,
        },
        {
          onSuccess: (res) => {
            // Reordenar dentro de la etapa no se ofrece deshacer. Volver a la etapa de pérdida tampoco: esa pide su motivo.
            if (!origen || !destino || origen.id === destino.id || origen.is_lost) return;
            toast(`${lead.title}: ${t("pasó a")} ${destino.name}`, {
              description: t("Desfazer só muda a etapa. Não cancela automações já iniciadas."),
              action: {
                label: t("Deshacer"),
                onClick: () => {
                  // La versión más nueva que se conozca: con la de la respuesta, un cambio posterior daría conflicto.
                  const ahora = qc.getQueryData<BoardData>(["board", pipelineId])?.leads.find((l) => l.id === lead.id) ?? res.data;
                  if (ahora.stage_id !== destino.id || ahora.position_in_stage !== res.data.position_in_stage) {
                    toast(t("Ya se movió de nuevo: no se deshizo."));
                    return;
                  }
                  moveCard.mutate({
                    leadId: lead.id,
                    stageId: origen.id,
                    positionInStage: lead.position_in_stage,
                    expectedUpdatedAt: ahora.updated_at,
                  });
                },
              },
            });
          },
        },
      );
    },
    [data, grouped, moveCard, pipelineId, qc, t, vista],
  );

  if (isLoading) {
    return <BoardSkeleton />;
  }

  if (isError) {
    return (
      <Card className="m-4 p-6 text-sm text-text-muted">
        {t("Falha ao carregar o board.")}
        {error instanceof Error ? ` ${error.message}` : null}
      </Card>
    );
  }

  if (!data || !grouped) {
    return null;
  }

  if (data.stages.length === 0) {
    return (
      <EmptyState
        icon={Kanban}
        headline={t("Nenhum lead nesta pipeline ainda.")}
        subcopy={t("Os leads aparecem aqui assim que alguém escreve ou você cria o primeiro.")}
        primary={{ label: t("Ver conversas"), href: "/app/inbox" }}
      />
    );
  }

  // La figura del tablero se dibuja con la plata de cada etapa en una sola moneda; las demás van escritas en la columna.
  const sumas = data.stages.map((s) => sumarPorMoneda(grouped.get(s.id) ?? [], MOEDA_PADRAO));
  const enBase = sumas.map((s) => s.find((x) => x.moneda === MOEDA_PADRAO)?.cents ?? 0);
  const tope = Math.max(0, ...enBase);
  const partes = enBase.map((x) => (tope === 0 ? 0 : x / tope));
  const rio = data.stages.filter((s) => !s.is_lost);
  const estiloDe = (s: Stage, i: number) => {
    if (plantilla !== "caudal" && plantilla !== "mesa") return undefined;
    return vars({
      // Perdida va en gris: el color pleno es de lo ganado
      ...(s.is_lost ? { "--f": "var(--p-hundido)", "--t": "var(--color-text)" } : tintaDeEtapa(rio.indexOf(s), rio.length)),
      "--parte": partes[i] ?? 0,
    });
  };
  const ganadas = data.stages.findIndex((s) => s.is_won);
  const opcionesDeTarjeta = { ownerNames, coolingIds, reactivations, canonicalTags };
  const pulsos = pulsesProp ?? queryResult.pulses;

  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-end gap-2 px-4 pt-3">
          <button
            type="button"
            data-testid="orden-por-puntaje"
            aria-pressed={ordenPorPuntaje}
            onClick={() => setOrdenPorPuntaje((v) => !v)}
            className={
              "pl-suelto rounded-md border border-border px-3 py-1 text-xs " +
              (ordenPorPuntaje ? "border-accent bg-accent/10 text-text" : "text-text-muted")
            }
          >
            {ordenPorPuntaje ? t("Ordenado por puntaje") : t("Ordenar por puntaje")}
          </button>
        </div>
      {vista === "espera" ? (
        <VistaEspera
          etapas={data.stages}
          porEtapa={grouped}
          tarjeta={(l, e, i) => (
            <KanbanCard
              key={l.id}
              card={buildCardInput(l, { stageName: e.name, ...opcionesDeTarjeta })}
              lead={l}
              index={i}
              pipelineId={pipelineId}
              isSelected={selectedLeadIds.has(l.id)}
              isSelecting={selectedLeadIds.size > 0}
              pulseCount={pulsos?.get(l.id) ?? 0}
              puntaje={puntajes?.get(l.id) ?? null}
              onSelect={(id) => handleSelectMany([id], !selectedLeadIds.has(id))}
              onOpen={setDossieId}
            />
          )}
        />
      ) : (
      <div className="pl-tablero flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto scroll-pl-4 p-4 sm:snap-none" style={vars({ "--n": data.stages.length })}>
        {plantilla === "relieve" && (
          <Picos alturas={partes} rotulos={sumas.map((s) => s.filter((x) => x.cents > 0).map((x) => formatCentsCorto(x.cents, x.moneda)).join(" · "))} />
        )}
        {data.stages.map((stage, i) => (
          <StageColumn
            key={stage.id}
            stage={stage}
            leads={grouped.get(stage.id) ?? []}
            pipelineId={pipelineId}
            ownerNames={ownerNames}
            coolingIds={coolingIds}
            reactivations={reactivations}
            pulses={pulsos}
            estilo={estiloDe(stage, i)}
            fondo={plantilla === "tanque" && i === ganadas ? <Agua nivel={partes[i] ?? 0} /> : undefined}
            puntajes={puntajes ?? undefined}
            canonicalTags={canonicalTags}
            selectedLeadIds={selectedLeadIds}
            onSelectMany={handleSelectMany}
            onOpen={setDossieId}
          />
        ))}
      </div>
      )}
      </div>
      {leadDoDossie && (
        <LeadDossier
          open
          onOpenChange={(v: boolean) => !v && setDossieId(null)}
          lead={leadDoDossie}
          pipelineId={pipelineId}
          fieldDefs={camposDoFunil(data.pipeline.settings ?? null)}
          stageName={
            data.stages.find((s) => s.id === leadDoDossie.stage_id)?.name ?? "—"
          }
          ownerNames={ownerNames}
          puntaje={puntajes?.get(leadDoDossie.id) ?? null}
        />
      )}
    </DragDropContext>
  );
}
