import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DICIONARIO } from "@/lib/i18n/dicionario";
import zhCN from "@/lib/i18n/traducoes/zh-CN.json";

/**
 * `CampoDeLogo` recebe a frase por propriedade e a traduz com `t(origemDoHerdado)`: o guarda que
 * varre as chamadas literais de `t()` não a enxerga.
 */
describe("a origem do logo herdado tem tradução", () => {
  const frases = ["app/admin/(protected)/marca/_form.tsx", "app/app/settings/marca/_form.tsx"].flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/origemDoHerdado="([^"]+)"/g)].map((m) => m[1]!),
  );

  it("acha as duas telas", () => expect(frases).toHaveLength(2));

  it.each(frases)("%s", (frase) => {
    expect(DICIONARIO[frase]?.es).toBeTruthy();
    expect((zhCN as Record<string, string>)[frase]).toBeTruthy();
  });
});
