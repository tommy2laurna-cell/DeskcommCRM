import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/agent-engine/edge/llm/credentials", () => ({
  resolveOrgLlmConfig: vi.fn(async () => ({
    provider: "fake", apiKey: "clave-sintetica", defaultModel: "modelo-prueba", params: {}, enabledModels: [],
    orcamento: { modo: "off", tetoCents: 0, efetivoEm: null, limiarPct: 80 }, orcamentoIndisponivelPorque: null,
  })),
}));
vi.mock("@/lib/agent-engine/edge/llm/binding-do-ponto", () => ({
  decidirParaOSeam: vi.fn(async () => ({ provider: "fake", modelId: "modelo-prueba", credentialId: null, baseUrl: null, origem: "padrao_da_organizacao", avisos: [] })),
}));

import { createFakeRegistry } from "@/lib/agent-engine/edge/llm/providers";
import { runModelCall } from "@/lib/agent-engine/edge/llm/run-model-call";

function db() {
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  return {
    queries,
    query: vi.fn(async (sql: string, values?: unknown[]) => {
      queries.push({ sql, values });
      return { rows: [{ id: "call-1" }] };
    }),
  };
}

describe("recorrido real del agente con provider falso", () => {
  it("ejecuta el seam, obtiene texto y registra la llamada sin red", async () => {
    const database = db();
    const r = await runModelCall(database as never, { budgetEnforcement: "off" }, {
      tenantId: "org-a", messages: [{ role: "user", content: "Hola" }], purpose: "agent_turn",
    }, { registry: createFakeRegistry(undefined, { text: "Respuesta de prueba" }) });
    expect(r.result.text).toBe("Respuesta de prueba");
    expect(r.callId).toBe("call-1");
    expect(database.queries.some((q: { sql: string }) => q.sql.includes("insert into llm_calls"))).toBe(true);
  });

  it("si el provider cae, propaga el error y registra el fallo", async () => {
    const database = db();
    const error = new Error("provider caído");
    const factory = () => ({
      specificationVersion: "v3",
      provider: "fake",
      modelId: "modelo-prueba",
      doGenerate: async () => { throw error; },
    }) as never;
    const r = runModelCall(database as never, { budgetEnforcement: "off" }, {
      tenantId: "org-a", messages: [{ role: "user", content: "Hola" }],
    }, { registry: { fake: factory } });
    await expect(r).rejects.toThrow("provider caído");
    expect(database.queries.some((q: { sql: string }) => q.sql.includes("status, error_code") && q.sql.includes("'erro'"))).toBe(true);
  });
});
