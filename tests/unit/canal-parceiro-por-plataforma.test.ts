import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/ai/elegibilidade/pre-go-live", () => ({ metadataInicialDoCanal: () => ({}) }));

import { findPartnerSession, permiteConectarRedes, savePartnerSession } from "@/lib/channels/connect";
import { listSelectableChannels } from "@/lib/channels/selectable";

type Linha = Record<string, unknown>;

/** `maybeSingle` com duas linhas responde como o PostgREST: erro e `data: null`. */
function banco(linhas: Linha[]) {
  const from = () => {
    const filtros: [string, unknown][] = [];
    let patch: Linha | null = null;
    const achar = () => linhas.filter((l) => filtros.every(([c, v]) => l[c] === v));
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      maybeSingle: async () => {
        const r = achar();
        return r.length > 1 ? { data: null, error: { code: "PGRST116" } } : { data: r[0] ?? null, error: null };
      },
      update: (p: Linha) => ((patch = p), q),
      insert: async (l: Linha) => (linhas.push({ id: `s${linhas.length + 1}`, ...l }), { error: null }),
      then: (ok: (v: unknown) => unknown) => {
        if (patch) achar().forEach((l) => Object.assign(l, patch));
        return Promise.resolve({ error: null }).then(ok);
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const sessao = (id: string, platform: string) => ({
  id,
  organization_id: "org-1",
  provider: "zernio",
  platform,
  zernio_account_id: `conta-${platform}`,
});

const dados = {
  organizationId: "org-1",
  accountId: "conta-instagram",
  apiKeyEncrypted: "cifrada",
  webhookPathToken: "token",
  webhookSecretEncrypted: "segredo",
  phoneNumber: null,
  displayName: "Loja Ficticia",
};

describe("sessão do provedor por plataforma", () => {
  it("a opção de conectar redes vem apagada e exige 1 explícito", () => {
    try {
      for (const valor of [undefined, "0", "yes", "1"]) {
        vi.stubEnv("CRM_REDES_SOCIALES", valor);
        expect(permiteConectarRedes()).toBe(valor === "1");
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("com WhatsApp e Instagram do mesmo provedor, cada busca acha a sua", async () => {
    const db = banco([sessao("wa", "whatsapp"), sessao("ig", "instagram")]);

    expect((await findPartnerSession(db, "org-1"))?.id).toBe("wa");
    expect((await findPartnerSession(db, "org-1", "instagram"))?.id).toBe("ig");
    expect(await findPartnerSession(db, "org-1", "facebook")).toBeNull();
  });

  it("conectar o Instagram não pisa a sessão de WhatsApp", async () => {
    const linhas: Linha[] = [sessao("wa", "whatsapp")];
    const db = banco(linhas);
    const existente = await findPartnerSession(db, "org-1", "instagram");

    await savePartnerSession(db, { ...dados, platform: "instagram", existingId: existente?.id ?? null });

    expect(linhas.map((l) => [l.platform, l.zernio_account_id])).toEqual([
      ["whatsapp", "conta-whatsapp"],
      ["instagram", "conta-instagram"],
    ]);
  });
});

describe("canales que se ofrecen a un agente", () => {
  it("no ofrece sesiones de Instagram ni Facebook", async () => {
    const filtros: [string, unknown][] = [];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      in: () => q,
      is: () => q,
      order: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
    };
    await listSelectableChannels({ from: () => q } as unknown as SupabaseClient, "org-1");

    expect(filtros).toContainEqual(["platform", "whatsapp"]);
  });
});
