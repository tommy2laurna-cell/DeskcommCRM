/** Cada origem automática corta ANTES de chamar o sink, para não retentar. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  send: vi.fn(async () => ({ id: "m", status: "sent" })),
  abrir: vi.fn(async () => ({ conversation_id: "conv", contact_id: "c" })),
  autorizar: vi.fn(async () => {}),
  setPresence: vi.fn(async () => undefined),
}));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: h.send }));
vi.mock("@/lib/messaging/open-shared-contact-conversation", () => ({
  openSharedContactConversation: h.abrir,
}));
vi.mock("@/lib/ai/elegibilidade/autorizacao", () => ({ autorizarContatoParaIA: h.autorizar }));
vi.mock("@/lib/waha/client", async (original) => ({
  ...(await original<typeof import("@/lib/waha/client")>()),
  getWahaClient: () => ({ setPresence: h.setPresence }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}), isServiceRoleConfigured: () => false }));

import { sendFinalResponse } from "@/lib/ai/runtime/finalize";
import { avisarLeadDoCrm } from "@/lib/ai/handoff/aviso-ao-lead";
import { sendTurnMessage } from "@/lib/agent-engine/edge/crm/send-message";
import { StaleServiceBoundaryError } from "@/lib/atendimento/fronteira";
import "@/lib/automation/actions/send-whatsapp";
import "@/lib/automation/actions/send-ai-message";
import { getAction } from "@/lib/automation/actions";
import { crmSendWhatsappMessage } from "@/lib/mcp/tools/messages";
import { crmStartConversationAndSend } from "@/lib/mcp/tools/start-conversation";
import { sinalizarDigitando } from "@/lib/messaging/presenca";

const canal = { provider: "waha", waha_session_name: "s", status: "WORKING", platform: "instagram" };
/** Toda leitura devolve uma sessão de Instagram (direta ou embutida na conversa). */
const q: Record<string, unknown> = {
  select: () => q,
  eq: () => q,
  is: () => q,
  maybeSingle: async () => ({
    data: {
      platform: "instagram",
      is_group: false,
      contacts: { phone_number: "+5491100000000" },
      channel_sessions: canal,
    },
    error: null,
  }),
};
const db = { from: () => q } as unknown as SupabaseClient;

const UUID = "11111111-1111-4111-8111-111111111111";
const mcp = { organizationId: "org-1", supabase: db, requestId: "r", actor: { type: "api_token", id: "t" } };

beforeEach(() => vi.clearAllMocks());

describe("sessão social: nenhuma origem automática envia", () => {
  it("runtime de IA (finalize)", async () => {
    const r = await sendFinalResponse({
      supabase: db, organizationId: "org-1", runId: "run", agentId: "a",
      conversationId: "conv", text: "oi", requestId: "r",
    });
    expect(r).toBeNull();
    expect(h.send).not.toHaveBeenCalled();
  });

  it("aviso de handoff", async () => {
    const r = await avisarLeadDoCrm(db, {
      organizationId: "org-1", conversationId: "conv", contactId: "c", reason: "x",
    });
    expect(r).toEqual({ avisado: false, porque: "rede_social" });
    expect(h.send).not.toHaveBeenCalled();
  });

  it.each(["send_whatsapp_message", "send_ai_message"])("automação %s", async (tipo) => {
    const r = await getAction(tipo)!.execute(
      { admin: db, organizationId: "org-1", ruleId: "r", context: {}, event: { event_type: "lead.created" } } as never,
      { channel_session_id: "s", template: "oi", agent_id: "a", instruction: "oi" },
    );
    expect(r).toMatchObject({ status: "skipped", detail: { reason: "social_channel" } });
    expect([h.send.mock.calls.length, h.autorizar.mock.calls.length]).toEqual([0, 0]);
  });

  it("MCP: enviar e abrir conversa", async () => {
    await expect(
      crmSendWhatsappMessage.handler({ conversation_id: UUID, type: "text", body: "oi" } as never, mcp as never),
    ).rejects.toThrow(/só uma pessoa/);
    await expect(
      crmStartConversationAndSend.handler(
        { channel_session_id: UUID, contact_id: UUID, type: "text", body: "oi" } as never,
        mcp as never,
      ),
    ).rejects.toThrow(/só uma pessoa/);
    expect([h.send.mock.calls.length, h.abrir.mock.calls.length]).toEqual([0, 0]);
  });

  it("presença 'digitando'", async () => {
    await sinalizarDigitando(db, { organizationId: "org-1", conversationId: "conv" });
    expect(h.setPresence).not.toHaveBeenCalled();
  });

  it("motor do agente: erro terminal (o job é cancelado, não retentado) sem tocar o ledger", async () => {
    const sqls: string[] = [];
    const pool = {
      query: async (sql: string) => {
        sqls.push(sql);
        if (sql.includes("platform")) return { rows: [{ platform: "instagram" }] };
        return { rows: [] };
      },
    };
    await expect(
      sendTurnMessage(pool as never, { supabase: db } as never, {
        tenantId: "org-1", leadId: "c", jobId: "j", seq: 1, conversationId: "conv", body: "oi",
      }),
    ).rejects.toBeInstanceOf(StaleServiceBoundaryError);
    expect(sqls.some((s) => s.includes("platform"))).toBe(true);
    expect(sqls.some((s) => s.includes("send_ledger"))).toBe(false);
    expect(h.send).not.toHaveBeenCalled();
  });
});
