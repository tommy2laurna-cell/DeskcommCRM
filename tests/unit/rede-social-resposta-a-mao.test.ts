/**
 * Responder à mão um DM de Instagram/Facebook, do handler até o corpo do POST.
 *
 * Regras lidas em 2026-12-24, SEM MEDIR contra o provider real:
 *  - Meta, Messenger Platform Policy (janela de 24h; "Human Agent" até 7 dias, só pessoa):
 *    https://developers.facebook.com/docs/messenger-platform/policy/policy-overview/
 *  - Meta, Instagram Messaging API ("Message text must be UTF-8 and be a 1000 bytes or less"):
 *    https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api
 *  - Zernio, campos `messagingType`/`messageTag` e 409 `code: "not_thread_owner"`:
 *    https://docs.zernio.com/messages/send-inbox-message
 *    https://docs.zernio.com/platforms/instagram/inbox
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/channels/zernio/credentials", () => ({
  resolveZernioCreds: async () => ({ accountId: "acc", apiKey: "k", baseUrl: "https://exemplo.test", source: "session" }),
  zernioCredsFromEnv: () => null,
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}), isServiceRoleConfigured: () => false }));

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { capabilitiesOf } from "@/lib/channels/capabilities";
import { DICIONARIO } from "@/lib/i18n/dicionario";

const H = 60 * 60 * 1000;
const haHoras = (h: number) => new Date(Date.now() - h * H).toISOString();

function preparar(platform: string, inboundHa: number | null, telefone: string | null = null) {
  return criarDubleDoHandler({
    conversation: {
      id: "conv-1",
      organization_id: "org-1",
      contact_id: "contact-1",
      channel_session_id: "s-1",
      is_group: false,
      group_chat_id: null,
      bot_silenced_until: null,
      provider_conversation_id: "thread-1",
      last_inbound_at: inboundHa === null ? null : haHoras(inboundHa),
      contacts: {
        phone_number: telefone,
        wa_identity: null,
        wa_lid: null,
        social_identity: platform === "whatsapp" ? null : "ig:200000000000002",
        is_blocked: false,
      },
      channel_sessions: { provider: "zernio", zernio_account_id: "acc", status: "WORKING", platform },
    },
  });
}

async function enviar(
  duble: ReturnType<typeof preparar>,
  input: Record<string, unknown> = {},
  autor = "user",
) {
  return sendMessageHandler(
    duble.supabase,
    { organization_id: "org-1", actor: { type: autor, id: "u-1" } as never, requestId: "r", idioma: "es" },
    { conversation_id: "conv-1", type: "text", body: "hola", ...input } as never,
  );
}
const corpo = () => JSON.parse(String((fetchMock.mock.calls.at(-1)![1] as { body: string }).body));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: { messageId: "mid-1" } }) });
});

describe.each(["instagram", "facebook"])("%s respondido à mão", (rede) => {
  it("sem telefone, envia pela thread do provider; até 24h sem etiqueta", async () => {
    const m = await enviar(preparar(rede, 2));
    expect(m.status).toBe("sent");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://exemplo.test/v1/inbox/conversations/thread-1/messages");
    expect(corpo()).toEqual({ accountId: "acc", message: "hola" });
  });

  it("às 30h, uma pessoa leva HUMAN_AGENT", async () => {
    await enviar(preparar(rede, 30));
    expect(corpo()).toMatchObject({ messagingType: "MESSAGE_TAG", messageTag: "HUMAN_AGENT" });
  });

  it.each(["ai_agent", "webhook_source", "api_token"])("às 30h, %s é recusado", async (autor) => {
    await expect(enviar(preparar(rede, 30), {}, autor)).rejects.toMatchObject({ code: "social_channel_human_only" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([8 * 24, null])("inbound há %s h: bloqueia com mensagem em espanhol", async (horas) => {
    const duble = preparar(rede, horas);
    await expect(enviar(duble)).rejects.toMatchObject({
      status: 422,
      code: "social_window_closed",
      message: expect.stringContaining("7 días"),
    });
    expect(duble.capturas.inserts.messages).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: "template", template_name: "x", template_language: "es" }, "social_no_templates"],
    [{ type: "audio", media_url: "https://exemplo.test/a.ogg", body: undefined }, "social_no_voice_note"],
  ])("recusa %o", async (input, code) => {
    await expect(enviar(preparar(rede, 2), input)).rejects.toMatchObject({ status: 422, code });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("409 not_thread_owner vira uma frase que se entende, traduzida", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      statusText: "Conflict",
      json: async () => ({ error: "Thread owned by another app", code: "not_thread_owner" }),
    });
    const m = await enviar(preparar(rede, 2));
    expect(m.status).toBe("failed");
    expect(DICIONARIO[m.error_message!]?.es).toContain("Otra aplicación");
  });

  it("capabilities: sem modelos, sem nota de voz, janela de 24h", () => {
    expect(capabilitiesOf("zernio", rede)).toMatchObject({
      freeformOutsideWindow: false,
      requiresTemplates: false,
      canManageTemplates: false,
      voiceNote: "none",
      banRisk: false,
    });
  });
});

describe("limite de texto do Instagram: 1000 bytes", () => {
  it("501 letras acentuadas (1002 bytes) não saem; 1000 bytes saem", async () => {
    await expect(enviar(preparar("instagram", 2), { body: "é".repeat(501) })).rejects.toMatchObject({
      code: "social_text_too_long",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await enviar(preparar("instagram", 2), { body: "é".repeat(500) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("WhatsApp não muda", () => {
  it("às 30h e com texto longo: o mesmo corpo de sempre, sem etiqueta", async () => {
    const body = "a".repeat(1500);
    await enviar(preparar("whatsapp", 30, "+5491100000000"), { body });
    expect(corpo()).toEqual({ accountId: "acc", message: body });
    expect(capabilitiesOf("zernio", "whatsapp")).toBe(capabilitiesOf("zernio"));
  });
});
