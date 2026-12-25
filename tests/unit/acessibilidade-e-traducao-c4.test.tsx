import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-hotkeys-hook", () => ({
  useHotkeys: () => {},
}));

vi.mock("@/components/shell/CommandPalette", () => ({
  CommandPalette: () => null,
}));

vi.mock("@/hooks/audit/useAuditQuery", () => ({
  useAuditQuery: () => ({
    data: { pages: [{ data: [] }] },
    isLoading: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
}));

import { SearchTrigger } from "@/components/shell/SearchTrigger";
import { EvolutionGaps } from "@/components/ai/EvolutionGaps";
import { PuntajeChip } from "@/components/kanban/PuntajeChip";
import { AuditClient } from "@/app/app/audit/_client";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { traduzir } from "@/lib/i18n/dicionario";

describe("correcciones de accesibilidad (axe) y fugas de portugués en C4", () => {
  it("SearchTrigger oculta el atajo ⌘K a lectores para evitar label-content-name-mismatch", () => {
    render(
      <IdiomaProvider locale="es">
        <SearchTrigger />
      </IdiomaProvider>,
    );
    const kbd = document.querySelector("kbd");
    expect(kbd).not.toBeNull();
    expect(kbd).toHaveAttribute("aria-hidden", "true");
    // Sin aria-label: el nombre sale del texto, visible o sr-only en el celular.
    const boton = screen.getByRole("button", { name: "Buscar..." });
    expect(boton).not.toHaveAttribute("aria-label");
  });

  it("EvolutionGaps traduce lagunas y buenas noticias al español rioplatense", () => {
    render(
      <IdiomaProvider locale="es">
        <EvolutionGaps
          gaps={{
            pipelines_evaluated: 1,
            unmapped_agent_steps: [{ pipeline_name: "Ventas", steps: ["new", "won"] }],
            knowledge_empty: 2,
            knowledge_near_misses: 1,
            router_no_match: 1,
            router_failed: 1,
          }}
          buscas={5}
          decisoes={3}
        />
      </IdiomaProvider>,
    );

    const texto = document.body.textContent ?? "";
    expect(texto).not.toMatch(/[çãõ]/i);
    expect(texto).toContain("embudo");
    expect(texto).toContain("Elegir la etapa de cada paso");
  });

  it("traducción de la capacidad crm_start_conversation_and_send existe en español rioplatense", () => {
    const chave =
      "Cria o cadastro do cliente se ele ainda não existir, abre uma conversa nova no número de WhatsApp escolhido e manda a primeira mensagem para ele — de verdade, no celular dele.";
    const es = traduzir(chave, "es");
    expect(es).not.toBe(chave);
    expect(es).not.toMatch(/[çãõ]/i);
  });

  it("AuditClient asocia todos los filtros a su etiqueta (htmlFor/id)", () => {
    render(
      <IdiomaProvider locale="es">
        <AuditClient />
      </IdiomaProvider>,
    );
    expect(screen.getByLabelText("La acción contiene")).toBeInTheDocument();
    expect(screen.getByLabelText("Tipo de recurso")).toBeInTheDocument();
    expect(screen.getByLabelText("De")).toBeInTheDocument();
    expect(screen.getByLabelText("Hasta")).toBeInTheDocument();
  });

  it("PuntajeChip incluye el texto visible dentro de su aria-label", () => {
    render(
      <IdiomaProvider locale="es">
        <PuntajeChip puntaje={{ total: 25, factores: [] }} />
      </IdiomaProvider>,
    );
    const btn = screen.getByTestId("puntaje-chip");
    const visible = (btn.textContent ?? "").trim().toLowerCase();
    const aria = (btn.getAttribute("aria-label") ?? "").toLowerCase();
    expect(aria).toContain(visible);
  });
});
