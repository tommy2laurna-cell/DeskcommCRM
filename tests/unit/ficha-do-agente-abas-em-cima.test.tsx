/** Na ficha do agente as abas vêm primeiro; a operação mora dentro de «Configuração». */
import { readFileSync } from "node:fs";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/app/ai/agents/[id]/_components/AgentForm", () => ({ AgentForm: () => <form aria-label="formulário" /> }));

import { AgentTabs } from "@/app/app/ai/agents/[id]/_components/AgentTabs";
import type { AgentRow } from "@/hooks/ai/useAgent";

afterEach(cleanup);

describe("ficha do agente", () => {
  it("a operação fica na primeira aba, abaixo das abas", () => {
    render(
      <AgentTabs
        operacao={<section aria-label="Operação do agente" />}
        agent={{ id: "a1" } as AgentRow}
        draft={null}
        published={null}
        versions={[]}
        credentials={[]}
        channelSessions={[]}
      />,
    );
    const painel = screen.getByRole("tabpanel", { name: "Configuração" });
    expect(within(painel).getByRole("region", { name: "Operação do agente" })).toBeInTheDocument();
  });

  it("a página não desenha a operação acima das abas", () => {
    const pagina = readFileSync("app/app/ai/agents/[id]/page.tsx", "utf8");
    expect(pagina).toMatch(/operacao=\{<AgentOperation /);
    expect(pagina.match(/<AgentOperation /g)).toHaveLength(1);
  });
});
