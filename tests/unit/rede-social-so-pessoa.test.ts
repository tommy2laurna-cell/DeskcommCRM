/**
 * Em Instagram e Facebook a IA, os fluxos e as automações nunca escrevem. Aqui:
 * o sink de envio (handler), o consumo (drain), a emissão do despacho e a escolha
 * da sessão de WhatsApp da organização.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}), isServiceRoleConfigured: () => false }));
vi.mock("@/lib/dev/kick-local-pipeline", () => ({ acelerarPipelineDeEventos: vi.fn() }));
vi.mock("@/lib/leads/nascimento-do-lead", () => ({
  garantirLeadDaConversa: vi.fn(async () => ({ criado: false, motivo: "teste" })),
}));

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { drainTick } from "@/lib/agent-engine/edge/crm/drain";
import { sessaoProntaParaEnvio } from "@/lib/automation/start-conversation";
import { aplicarEfeitosPosEntrada } from "@/lib/channels/pos-entrada";

const REDES = ["instagram", "facebook"];
const MAQUINAS = ["ai_agent", "api_token", "webhook_source"] as const;

const conversa = (platform: string) => ({
  id: "conv-1",
  organization_id: "org-1",
  contact_id: "contact-1",
  channel_session_id: "s-1",
  is_group: false,
  group_chat_id: null,
  bot_silenced_until: null,
  provider_conversation_id: "thread-1",
  last_inbound_at: new Date().toISOString(),
  contacts: { phone_number: null, wa_identity: null, wa_lid: null, is_blocked: false },
  channel_sessions: { provider: "zernio", zernio_account_id: "acc", status: "STOPPED", platform },
});

describe("sink de envio", () => {
  const enviar = (platform: string, type: string) => {
    const duble = criarDubleDoHandler({ conversation: conversa(platform) });
    const envio = sendMessageHandler(
      duble.supabase,
      { organization_id: "org-1", actor: { type, id: "x", role: "manager" } as never, requestId: "r" },
      { conversation_id: "conv-1", type: "text", body: "hola" } as never,
    );
    return { envio, linhas: duble.capturas.inserts.messages! };
  };

  it.each(REDES.flatMap((r) => MAQUINAS.map((a) => [r, a])))(
    "%s: %s é recusado sem gravar mensagem",
    async (rede, autor) => {
      const { envio, linhas } = enviar(rede!, autor!);
      await expect(envio).rejects.toMatchObject({ status: 403, code: "social_channel_human_only" });
      expect(linhas).toEqual([]);
    },
  );

  it.each(REDES)("%s: uma pessoa passa", async (rede) => {
    const { envio, linhas } = enviar(rede, "user");
    await envio;
    expect(linhas).toHaveLength(1);
  });
});

describe("consumo: drain", () => {
  const rodar = async (platform: string) => {
    const sqls: string[] = [];
    const query = vi.fn(async (sql: string) => {
      sqls.push(sql);
      if (sql.includes("returning e.id"))
        return {
          rows: [
            {
              id: "e1",
              organization_id: "org-1",
              attempts: 1,
              created_at: new Date().toISOString(),
              payload: {
                conversation_id: "11111111-1111-4111-8111-111111111111",
                contact_id: "22222222-2222-4222-8222-222222222222",
                channel_session_id: "33333333-3333-4333-8333-333333333333",
                inbound_message_id: "44444444-4444-4444-8444-444444444444",
              },
            },
          ],
        };
      if (sql.includes("is_group")) return { rows: [{ is_group: false, platform }] };
      // Agente publicado na sessão: sem o corte, o turno é enfileirado.
      if (sql.includes("tem_agente")) return { rows: [{ tem_agente: true, tem_roteador: false }] };
      return { rows: [] };
    });
    await drainTick(
      { query } as unknown as pg.Pool,
      { batchSize: 10, intervalMs: 0, idleIntervalMs: 0, debounceMs: 0, reapTimeoutMs: 60000 },
      { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
    ).catch(() => {});
    return sqls;
  };

  it.each(REDES)("%s: descarta o evento mesmo com agente publicado", async (rede) => {
    const sqls = await rodar(rede);
    expect(sqls.some((s) => s.includes("job_queue"))).toBe(false);
    expect(sqls.some((s) => s.includes("status = 'done'"))).toBe(true);
  });

  it("controle: WhatsApp enfileira", async () => {
    expect((await rodar("whatsapp")).some((s) => s.includes("job_queue"))).toBe(true);
  });
});

describe("emissão do despacho (pós-entrada)", () => {
  const despachos = async (platform: string) => {
    const emitidos: unknown[] = [];
    const q: Record<string, unknown> = {
      select: () => q,
      eq: () => q,
      is: () => q,
      not: () => q,
      in: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: { platform }, error: null }),
      then: (ok: (v: unknown) => unknown) => ok({ data: [], error: null }),
    };
    const admin = {
      from: () => q,
      rpc: async (nome: string, args: Record<string, unknown>) => {
        if (nome === "emit_event") emitidos.push(args.p_event_type);
        return { data: null, error: null };
      },
    } as unknown as SupabaseClient;
    await aplicarEfeitosPosEntrada(admin, {
      organizationId: "org-1",
      contactId: "c",
      conversationId: "conv",
      messageId: "m",
      channelSessionId: "s",
      texto: "hola",
      nomeDoContato: null,
      origem: "zernio_webhook",
    } as never);
    return emitidos;
  };

  it.each(REDES)("%s: não pede despacho do agente", async (rede) => {
    expect(await despachos(rede)).not.toContain("ai_agent.dispatch_requested");
  });

  it("controle: WhatsApp pede", async () => {
    expect(await despachos("whatsapp")).toContain("ai_agent.dispatch_requested");
  });
});

describe("a sessão de WhatsApp da organização nunca é uma rede social", () => {
  /** Filtros e ordem reais. */
  const db = (linhas: Record<string, unknown>[]) =>
    ({
      from: () => {
        const filtros: ((l: Record<string, unknown>) => boolean)[] = [];
        const q: Record<string, unknown> = {
          select: () => q,
          eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
          in: (c: string, v: unknown[]) => (filtros.push((l) => v.includes(l[c])), q),
          is: (c: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) === v), q),
          order: () => q,
          limit: () => q,
          then: (ok: (v: unknown) => unknown) =>
            ok({
              data: linhas
                .filter((l) => filtros.every((f) => f(l)))
                .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))),
              error: null,
            }),
        };
        return q;
      },
    }) as unknown as SupabaseClient;

  const sessao = (id: string, platform: string, created_at: string, status = "WORKING") => ({
    id,
    platform,
    created_at,
    status,
    organization_id: "org-1",
    provider: "zernio",
  });

  it.each(["WORKING", "STOPPED"])(
    "com WhatsApp %s e uma sessão social mais nova no ar, escolhe a de WhatsApp",
    async (status) => {
      const linhas = [
        sessao("wa", "whatsapp", "2026-01-01", status),
        sessao("ig", "instagram", "2026-12-01"),
      ];
      expect(await sessaoProntaParaEnvio(db(linhas), "org-1")).toBe("wa");
    },
  );

  it("só há sessão social: nenhuma", async () => {
    expect(await sessaoProntaParaEnvio(db([sessao("ig", "instagram", "2026-01-01")]), "org-1")).toBeNull();
  });
});
