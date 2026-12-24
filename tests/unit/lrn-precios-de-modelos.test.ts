import { describe, expect, it } from "vitest";
import { costCents } from "@/lib/agent-engine/edge/llm/pricing";

const uso = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };

describe("precio de los modelos que usa LRN", () => {
  // Un modelo sin precio da NULL y no consume el tope: «bloquear» no cortaría nunca.
  it.each([
    ["claude-haiku-5-5", 60],
    ["anthropic/claude-haiku-5.5", 60],
    ["claude-sonnet-5-5", 1200],
    ["anthropic/claude-sonnet-5.5", 1200],
    ["gpt-6-luna", 60],
    ["openai/gpt-6-luna", 60],
    ["deepseek/deepseek-v4.1-flash", 72],
  ])("%s cuesta %d centavos por millón de entrada más millón de salida", (modelo, centavos) => {
    expect(costCents(modelo, uso)).toBeCloseTo(centavos, 6);
  });

  it("lo leído de caché se cobra a su tarifa, no a la de entrada", () => {
    expect(costCents("claude-haiku-5-5", { ...uso, outputTokens: 0, cacheReadTokens: 1_000_000 })).toBeCloseTo(1, 6);
  });

  it("un modelo desconocido sigue dando null, no cero", () => {
    expect(costCents("marca/modelo-inventado", uso)).toBeNull();
  });
});
