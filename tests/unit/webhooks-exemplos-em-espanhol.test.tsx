/** Os formulários de automação não mostram exemplos em português a quem usa em espanhol. */
import { readFileSync } from "node:fs";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { vazio } = vi.hoisted(() => ({ vazio: () => ({ data: { data: [] }, isLoading: false }) }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("@/hooks/channels/useChannelSessions", async (original) => ({
  ...(await original<object>()),
  useChannelSessions: vazio,
}));
vi.mock("@/hooks/pipelines/usePipelines", async (original) => ({ ...(await original<object>()), usePipelines: vazio }));

import { ActionConfigForm, defaultActionConfig } from "@/app/app/webhooks/_components/ActionConfigForm";
import { ACTION_LABELS, TRIGGER_LABELS } from "@/app/app/webhooks/_components/labels";
import { traduzir } from "@/lib/i18n/dicionario";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

afterEach(cleanup);

const montar = (tipo: "add_tag" | "call_webhook") =>
  render(
    <IdiomaProvider locale="es">
      <ActionConfigForm action={defaultActionConfig(tipo)} onChange={() => {}} />
    </IdiomaProvider>,
  );

describe("exemplos das automações em espanhol", () => {
  it("etiquetas", () => {
    montar("add_tag");
    expect(screen.getByPlaceholderText("bienvenida, nuevo-lead")).toBeInTheDocument();
  });

  it("webhook de saída", () => {
    montar("call_webhook");
    expect(screen.getByPlaceholderText("https://misistema.example/webhook")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("una contraseña solo tuya")).toBeInTheDocument();
    expect(screen.getByText("Secreto (opcional)")).toBeInTheDocument();
  });

  it("todo gatilho e toda ação têm versão em espanhol", () => {
    for (const rotulo of [...Object.values(TRIGGER_LABELS), ...Object.values(ACTION_LABELS), "Tipo de atendimento"]) {
      expect(traduzir(rotulo, "es"), rotulo).not.toBe(rotulo);
    }
  });
});

describe("modo de roteamento", () => {
  it("não oferece opção que ainda não existe", () => {
    const fonte = readFileSync("app/app/team/_components/AttendantsClient.tsx", "utf8");
    expect(fonte).not.toMatch(/em breve|value="load"/);
  });
});

// Achados ao abrir os diálogos pela primeira vez (axe `button-name`).
describe("campos e rótulos dos diálogos", () => {
  it("cada seletor de «criar lead» tem nome", () => {
    render(
      <IdiomaProvider locale="es">
        <ActionConfigForm action={defaultActionConfig("create_or_move_lead")} onChange={() => {}} />
      </IdiomaProvider>,
    );
    expect(screen.getByRole("combobox", { name: "Embudo" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Etapa" })).toBeInTheDocument();
  });

  it("os dias da jornada passam pela tradução", () => {
    const fonte = readFileSync("app/app/team/_components/AttendantsClient.tsx", "utf8");
    expect(fonte).toMatch(/\{t\(d\)\}/);
  });
});

describe("Atenção não deixa português à vista", () => {
  it("modo, janelas e erro passam pela tradução", () => {
    const fonte = readFileSync("app/app/team/_components/AttendantsClient.tsx", "utf8");
    for (const esperado of [
      't(MODE_LABELS[m])',
      't("Adicionar janela")',
      't("Remover janela")',
      't("Dia da semana")',
      't("Fim")',
      't("Erro ao carregar atendentes.")',
    ]) {
      expect(fonte, esperado).toContain(esperado);
    }
  });
});
