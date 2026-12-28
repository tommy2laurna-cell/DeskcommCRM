"use client";
import { ehAFila } from "@/lib/inbox/comando-da-conversa";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/hooks/i18n/useT";
import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { ehRedeSocial } from "@/lib/channels/rede-social";

import { useAutomaticoAtivo } from "@/hooks/ai/useAutomaticoAtivo";

import { ConversationListItem } from "./ConversationListItem";
import { EmptyInbox } from "@/components/empty";
import { EmptyPorFiltro } from "./EmptyPorFiltro";
import { filtrosAuxiliaresAtivos } from "@/lib/inbox/filtros-ativos";
import { porTurno } from "@/lib/inbox/turno";
import type {
  ConversationsFilters,
  ConversationWithContact,
} from "@/hooks/inbox/useConversationsRealtime";

const CLAVE_AGRUPAR = "inbox-por-turno";

interface ListResponse {
  data: ConversationWithContact[];
  meta?: { cursor?: string | null; has_more?: boolean };
}

interface Props {
  /** Query já montada no pai — evita duplicar subscription Realtime + refetch. */
  listQuery: UseInfiniteQueryResult<InfiniteData<ListResponse>, Error>;
  filters: ConversationsFilters;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Desliga os filtros auxiliares. Sem ele, o vazio por filtro nao oferece o botao. */
  onLimparFiltros?: () => void;
  /** Notifies parent when the visible list changes (used by keyboard nav). */
  onVisibleChange?: (ids: string[]) => void;
}

export function ConversationList({
  listQuery: q,
  filters,
  selectedId,
  onSelect,
  onVisibleChange,
  onLimparFiltros,
}: Props) {
  const t = useT();
  // Só mostra POR ONDE a conversa entrou quando há mais de um número. Com um
  // só, o rótulo seria a mesma palavra em toda linha — ruído que ensina o olho
  // a ignorar a área onde vivem os avisos que importam.
  //
  // `?? []` e não `undefined`: enquanto a lista de canais carrega, o certo é
  // NÃO mostrar. Mostrar e sumir depois é pior que aparecer um instante tarde.
  const canais = useChannelSessions({ incluirRedes: true }).data ?? [];
  const maisDeUmCanal = canais.length > 1;
  // Sem sessão de rede social, nada muda na lista: o ícone só aparece quando há o que distinguir.
  const temRedeSocial = canais.some((c) => ehRedeSocial(c.platform));

  // Fila (G5-03): a lista já vem ordenada por tempo de espera (server), então a
  // posição é o índice na lista visível. Só mostramos posição/espera nessa visão.
  // A Fila deixou de mandar `assigned_to=unassigned` (agora pede `comando`), e
  // sem esta linha a numeração "1º, 2º…" e o tempo de espera sumiriam da única
  // visão em que servem para alguma coisa — sem erro nenhum, só sumiriam.
  const isQueue = ehAFila(filters);
  // Uma leitura por lista, compartilhada por todas as linhas (react-query dedupa
  // com o cabeçalho, que faz a mesma pergunta).
  const automaticoDaOrg = useAutomaticoAtivo();

  // Sem filtro de cliente: TODO filtro é parâmetro do schema e roda no banco.
  // `clientFilter` era o mecanismo que permitia um filtro existir fora do contrato
  // — e foi por ele que "Não lidos" virou ilha, fora da cerca que vigia os demais.
  const items = useMemo(
    () => (q.data?.pages.flatMap((p) => p.data) ?? []) as ConversationWithContact[],
    [q.data],
  );

  // Notify parent of currently-visible IDs (for j/k nav). Must use effect
  // (not render-time call) — invoking onVisibleChange during render triggers
  // setState in InboxLayout from inside ConversationList's render phase,
  // which React 19 forbids.

  /**
   * O badge de atendente só entra quando DISCRIMINA — mesma regra do badge de
   * canal, e pelo mesmo motivo escrito lá: rótulo que se repete em toda linha
   * ensina o olho a ignorar a área onde vivem os avisos que importam.
   *
   * Medido nas abas: "Fila" pede `comando=aguardando` (nenhuma linha tem dono —
   * a régua põe quem tem dono em `humano`), "Minhas" filtra `assigned_to=me`
   * (todas têm o MESMO) e "Automático" pede `comando=automatico` (também sem
   * dono, pela mesma razão). Sobram "Todas" e "Fechadas" — e mesmo nelas, só
   * vale se a página realmente tiver mais de um dono distinto.
   *
   * O `filters.comando` entrou junto com as abas novas: sem ele, a Fila voltaria
   * a repetir o mesmo selo de atendente em cada uma das linhas.
   */
  const mostrarAtendente = useMemo(() => {
    if (filters.assigned_to) return false;
    if (filters.comando && !filters.comando.includes("humano")) return false;
    const donos = new Set(
      items.map((i) => i.assigned_to_user_id).filter((id): id is string => Boolean(id)),
    );
    return donos.size > 1;
  }, [filters.assigned_to, filters.comando, items]);

  /**
   * O ícone de robô, mesma regra dos dois badges acima: só entra quando
   * DISCRIMINA. A aba "Automático" pede `comando=["automatico"]` — toda linha
   * já é robô, e repetir o ícone em cada uma vira ruído. Nas outras abas a
   * lista é mista (ou pode ser), então o ícone segue dizendo algo.
   */
  const mostrarAutomatico =
    !(filters.comando?.length === 1 && filters.comando[0] === "automatico");

  /**
   * Agrupar por turno: primero lo que espera respuesta de una persona. En la Fila no, que ya sale por tiempo de espera y numerada; tampoco
   * en Automático, Cerradas ni Archivadas, porque ahí todas tienen el mismo turno. La elección queda en este navegador.
   * De entrada va por fecha: el mensaje que acaba de llegar tiene que verse arriba de todo, y agrupado puede quedar en el segundo grupo.
   */
  const puedeAgrupar = !isQueue && mostrarAutomatico && filters.status !== "closed" && filters.status !== "archived";
  const [agrupar, setAgrupar] = useState(false);
  useEffect(() => {
    try {
      setAgrupar(localStorage.getItem(CLAVE_AGRUPAR) === "si");
    } catch {
      // sin almacenamiento (modo privado): queda por fecha
    }
  }, []);
  const cambiarAgrupar = () => {
    setAgrupar(!agrupar);
    try {
      localStorage.setItem(CLAVE_AGRUPAR, agrupar ? "no" : "si");
    } catch {
      // ídem: vale hasta recargar
    }
  };
  const agrupada = puedeAgrupar && agrupar;
  const grupos = useMemo(() => (agrupada ? porTurno(items, automaticoDaOrg.data) : [{ id: "todas", nombre: "", lista: items }]), [agrupada, items, automaticoDaOrg.data]);

  // Las teclas j/k recorren lo que se ve: el orden es el de los grupos.
  useEffect(() => {
    if (onVisibleChange) onVisibleChange(grupos.flatMap((g) => g.lista.map((i) => i.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grupos]);

  if (q.isLoading) {
    return (
      <div className="space-y-3 p-3">
        {[1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (q.isError) {
    return (
      <div className="p-4 text-center text-sm text-muted-foreground">
        <p>{t("Erro ao carregar conversas.")}</p>
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => q.refetch()}
        >
          Tentar novamente
        </Button>
      </div>
    );
  }

  // Vazio por AUSENCIA: a caixa esta mesmo vazia, e o texto pode prometer que
  // mensagens vao aparecer. Este e o unico caso que ainda sai por `return`
  // precoce, porque aqui nao ha pagina seguinte a alcancar.
  const filtrosAtivos = filtrosAuxiliaresAtivos(filters);
  if (items.length === 0 && filtrosAtivos.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <EmptyInbox />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto">
        {/* Vazio por FILTRO: fica DENTRO do return, nunca como `return` precoce —
            e por isso o bloco do `hasNextPage` abaixo continua sendo alcancado. */}
        {items.length === 0 && filtrosAtivos.length > 0 && (
          <EmptyPorFiltro filtros={filtrosAtivos} onLimpar={onLimparFiltros} />
        )}
        {puedeAgrupar && items.length > 0 && (
          <div className="flex justify-end px-3 pt-2">
            <button type="button" aria-pressed={agrupar} onClick={cambiarAgrupar} className="text-xs text-text-muted underline-offset-4 hover:text-text hover:underline">
              {agrupar ? t("Ver por fecha") : t("Agrupar por turno")}
            </button>
          </div>
        )}
        {grupos.map((g) => (
          <section key={g.id} aria-label={g.nombre ? t(g.nombre) : undefined}>
            {g.nombre && (
              <h2 className="sticky top-0 z-10 flex justify-between bg-surface px-3 py-1.5 text-xs font-semibold text-text">
                {t(g.nombre)} <span className="font-normal tabular-nums text-text-muted">{g.lista.length}</span>
              </h2>
            )}
            {g.lista.map((c, i) => (
              <ConversationListItem
                key={c.id}
                conversation={c}
                isSelected={c.id === selectedId}
                onSelect={onSelect}
                queuePosition={isQueue ? i + 1 : undefined}
                mostrarCanal={maisDeUmCanal}
                mostrarRede={temRedeSocial}
                mostrarAtendente={mostrarAtendente}
                mostrarAutomatico={mostrarAutomatico}
                automaticoDaOrg={automaticoDaOrg.data}
              />
            ))}
          </section>
        ))}
        {q.hasNextPage && (
          <div className="flex justify-center p-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() => q.fetchNextPage()}
              disabled={q.isFetchingNextPage}
            >
              {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
