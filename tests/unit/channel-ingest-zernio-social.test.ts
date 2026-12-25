import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * DM de Instagram/Facebook numa sessão configurada: contato e conversa próprios,
 * idempotente, nunca unido a um contato de WhatsApp e sem acordar ninguém.
 */
const { acelerar, nascerLead, pausar } = vi.hoisted(() => ({
  acelerar: vi.fn(async () => {}),
  nascerLead: vi.fn(async () => ({ criado: false, motivo: "teste" })),
  pausar: vi.fn(async () => {}),
}));

vi.mock("@/lib/dev/kick-local-pipeline", () => ({ acelerarPipelineDeEventos: acelerar }));
vi.mock("@/lib/leads/nascimento-do-lead", () => ({ garantirLeadDaConversa: nascerLead }));
vi.mock("@/lib/escalacao/atendimento-manual", () => ({ pausarIaPorAtendimentoManual: pausar }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { handleInboundWebhook } from "@/lib/channels/inbound";
import { aplicarEdicaoZernio, ingestZernioInbound } from "@/lib/channels/zernio/ingest";

type Linha = Record<string, unknown>;

/** Banco em memória: os filtros mordem e os dois únicos que importam devolvem 23505. */
let banco: Record<"channel_sessions" | "contacts" | "conversations" | "messages", Linha[]>;
let rpcs: { nome: string; args: Linha }[];
let updates: string[];
/** Simula a corrida: a próxima busca do contato não acha quem já existe. */
let buscaCegaDeContato = false;

const unico: Partial<Record<keyof typeof banco, string>> = {
  contacts: "social_identity",
  messages: "external_id",
};

function consulta(tabela: keyof typeof banco, op: "select" | "insert" | "update", payload?: Linha) {
  const filtros: [string, unknown][] = [];
  const executar = () => {
    if (op === "insert") {
      const linha: Linha = { id: `${tabela}-${banco[tabela].length + 1}`, ...payload };
      // `social_identity` é GERADA de `source_metadata` no banco.
      if (tabela === "contacts") linha.social_identity = (linha.source_metadata as Linha).social_identity;
      const chave = unico[tabela];
      if (chave && banco[tabela].some((l) => l[chave] === linha[chave] && l.organization_id === linha.organization_id)) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      banco[tabela].push(linha);
      return { data: [linha], error: null };
    }
    if (tabela === "contacts" && op === "select" && buscaCegaDeContato) {
      buscaCegaDeContato = false;
      return { data: [], error: null };
    }
    const achadas = banco[tabela].filter((l) => filtros.every(([c, v]) => (l[c] ?? null) === v));
    if (op === "update") {
      updates.push(tabela);
      achadas.forEach((l) => Object.assign(l, payload));
    }
    return { data: achadas, error: null };
  };
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
    is: (c: string, v: unknown) => (filtros.push([c, v]), q),
    not: () => q,
    in: () => q,
    limit: () => q,
    order: () => q,
    maybeSingle: async () => {
      const r = executar();
      return { data: r.data?.[0] ?? null, error: r.error };
    },
    then: (ok: (v: unknown) => unknown) => ok(executar()),
  };
  return q;
}

const admin = {
  from: (tabela: keyof typeof banco) => ({
    select: () => consulta(tabela, "select"),
    insert: (p: Linha) => consulta(tabela, "insert", p),
    update: (p: Linha) => consulta(tabela, "update", p),
  }),
  rpc: async (nome: string, args: Linha) => {
    rpcs.push({ nome, args });
    if (nome === "fn_upsert_wa_contact") return { data: "contato-wa", error: null };
    if (nome === "fn_upsert_wa_conversation") {
      let c = banco.conversations.find(
        (l) => l.contact_id === args.p_contact && l.channel_session_id === args.p_session,
      );
      if (!c) {
        c = {
          id: `conv-${banco.conversations.length + 1}`,
          organization_id: args.p_org,
          contact_id: args.p_contact,
          channel_session_id: args.p_session,
        };
        banco.conversations.push(c);
      }
      return { data: c.id, error: null };
    }
    return { data: null, error: null };
  },
} as never;

const fixture = (rede: string) =>
  (
    JSON.parse(readFileSync(`tests/fixtures/zernio/${rede}-message-received.json`, "utf8")) as {
      payload: { message: Linha } & Linha;
    }
  ).payload;

const dm = (rede: string, msg: Linha = {}) => {
  const p = fixture(rede);
  return { ...p, message: { ...p.message, ...msg } };
};

const ingerir = (sessao: string, payload: unknown) =>
  ingestZernioInbound(admin, { organizationId: "org-1", channelSessionId: sessao, payload });

const eventos = () => rpcs.filter((r) => r.nome === "emit_event").map((r) => r.args.p_event_type);

/** Contato e conversa de WhatsApp com os MESMOS nome, telefone e e-mail. */
const whatsappExistente = {
  id: "contato-wa",
  organization_id: "org-1",
  display_name: "Persona Ficticia",
  phone_number: "+5491100000000",
  email: "persona@example.test",
  is_merged_into: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  banco = {
    channel_sessions: [
      { id: "s-ig", organization_id: "org-1", platform: "instagram" },
      { id: "s-fb", organization_id: "org-1", platform: "facebook" },
      { id: "s-wa", organization_id: "org-1", platform: "whatsapp" },
    ],
    contacts: [{ ...whatsappExistente }],
    conversations: [],
    messages: [],
  };
  rpcs = [];
  updates = [];
  buscaCegaDeContato = false;
});

describe.each([
  ["instagram", "s-ig", "ig:200000000000002"],
  ["facebook", "s-fb", "fb:"],
])("DM de %s na sessão configurada", (rede, sessao, prefixo) => {
  const identidade = () =>
    prefixo.endsWith(":") ? `${prefixo}${(fixture(rede).message.sender as Linha).id as string}` : prefixo;

  it("cria contato e conversa próprios, sem tocar no de WhatsApp", async () => {
    const r = await ingerir(sessao, dm(rede, {
      sender: { ...(fixture(rede).message.sender as Linha), phoneNumber: "+5491100000000", email: "persona@example.test" },
    }));
    expect(r.status).toBe("ingested");
    expect(banco.contacts).toHaveLength(2);
    expect(banco.contacts[1]).toMatchObject({ social_identity: identidade(), source: rede });
    expect(banco.contacts[1]).not.toHaveProperty("phone_number");
    expect(banco.contacts[0]).toEqual(whatsappExistente);
    expect(banco.messages[0]).toMatchObject({ contact_id: banco.contacts[1]!.id, channel_session_id: sessao });
    expect(rpcs.map((x) => x.nome)).not.toContain("fn_upsert_wa_contact");
  });

  it("o segundo DM cai na mesma conversa e a reentrega é duplicate", async () => {
    const a = await ingerir(sessao, dm(rede));
    const b = await ingerir(sessao, dm(rede, { platformMessageId: "mid_2" }));
    // Thread nova para o mesmo id: casa pelo contato, não cria outro.
    const c = await ingerir(sessao, dm(rede, { platformMessageId: "mid_3", conversationId: "outra-thread" }));
    const eco = await ingerir(sessao, dm(rede));
    expect([b.conversationId, c.conversationId]).toEqual([a.conversationId, a.conversationId]);
    expect(eco.status).toBe("duplicate");
    expect([banco.contacts.length, banco.conversations.length, banco.messages.length]).toEqual([2, 1, 3]);
  });

  it("corrida de dois webhooks: o 23505 do contato reaproveita o que ganhou", async () => {
    await ingerir(sessao, dm(rede));
    buscaCegaDeContato = true;
    const r = await ingerir(sessao, dm(rede, { platformMessageId: "mid_2", conversationId: "outra-thread" }));
    expect(r.status).toBe("ingested");
    expect(banco.contacts).toHaveLength(2);
  });

  it("thread com o mesmo id numa conversa de WhatsApp não é reaproveitada", async () => {
    banco.conversations.push({
      id: "conv-wa",
      organization_id: "org-1",
      contact_id: "contato-wa",
      channel_session_id: "s-wa",
      provider_conversation_id: `conv_ficticia_${rede}`,
    });
    const r = await ingerir(sessao, dm(rede));
    expect(r.conversationId).not.toBe("conv-wa");
    expect(banco.messages[0]!.contact_id).not.toBe("contato-wa");
  });

  it("saída usa o participantId, não o remetente (que é o negócio)", async () => {
    const r = await ingerir(sessao, {
      ...dm(rede, { direction: "outgoing", sender: { id: "id-do-negocio" } }),
      event: "message.sent",
      conversation: { participantId: "participante-9", participantName: "Persona Ficticia" },
    });
    expect(r.status).toBe("ingested");
    expect(banco.contacts[1]!.social_identity).toBe(`${prefixo.slice(0, 2)}:participante-9`);
    expect(banco.messages[0]!.direction).toBe("outbound");
    expect(pausar).not.toHaveBeenCalled();
  });

  it("0 eventos e 0 efeitos, mesmo com anexo e pedido de baixa", async () => {
    const msg = { text: "PARAR", attachments: [{ type: "image", url: "https://exemplo.test/1" }] };
    await ingerir(sessao, dm(rede, msg));
    await ingerir(sessao, dm(rede, { ...msg, platformMessageId: "mid_2" }));
    expect(eventos()).toEqual([]);
    expect([acelerar, nascerLead, pausar].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    expect(updates).not.toContain("contacts");
  });

  it("o status não altera um WhatsApp com o mesmo id externo", async () => {
    const id = "mesmo-id";
    banco.messages.push({ organization_id: "org-1", channel_session_id: "s-wa", external_id: id, status: "sent" });
    await ingerir(sessao, { ...dm(rede, { platformMessageId: id }), event: "message.read" });
    expect(banco.messages[0]!.status).toBe("sent");
  });

  it.each(["outra", null])("não grava para conta %s, mesmo com assinatura válida", async (conta) => {
    const rawBody = JSON.stringify({ ...dm(rede), account: { accountId: conta } });
    const secret = "apenas-ficticio-para-teste";
    const headers = new Headers({ "x-zernio-signature": createHmac("sha256", secret).update(rawBody).digest("hex") });
    const r = await handleInboundWebhook(admin, {
      session: { id: sessao, organization_id: "org-1", provider: "zernio", platform: rede, account_id: "propria" },
      rawBody, headers, secret,
    });
    expect(r).toMatchObject({ ok: true, body: { status: "ignored" } });
    expect([banco.contacts.length, banco.messages.length]).toEqual([1, 0]);
  });

  it("sessão de outra plataforma ignora", async () => {
    for (const outra of ["s-wa", rede === "instagram" ? "s-fb" : "s-ig", "nao-existe"]) {
      expect(await ingerir(outra, dm(rede))).toEqual({ status: "ignored", reason: "evento_sem_interesse" });
    }
    expect([banco.contacts.length, banco.messages.length]).toEqual([1, 0]);
  });
});

describe("a plataforma da mensagem e a da sessão coincidem sempre", () => {
  it.each(["s-ig", "s-fb"])("mensagem de WhatsApp na sessão %s é ignorada", async (sessao) => {
    const r = await ingerir(sessao, {
      event: "message.received",
      message: {
        conversationId: "thread-wa",
        platform: "whatsapp",
        platformMessageId: "wamid.9",
        direction: "incoming",
        text: "hola",
        sender: { phoneNumber: "+5491100000000" },
      },
    });
    expect(r).toEqual({ status: "ignored", reason: "evento_sem_interesse" });
    expect([banco.messages.length, banco.conversations.length, rpcs.length]).toEqual([0, 0, 0]);
  });
});

describe("DM editada ou apagada", () => {
  const editar = (sessao: string, tipo: "edited" | "deleted", organizationId = "org-1", platform = "instagram") =>
    aplicarEdicaoZernio(
      admin,
      { organizationId, channelSessionId: sessao },
      { platform, externalId: String(banco.messages[0]!.external_id), tipo, body: tipo === "edited" ? "novo" : null },
    );

  it("se reflete na linha já gravada, como no WhatsApp", async () => {
    await ingerir("s-ig", dm("instagram"));
    expect(await editar("s-ig", "edited")).toBe("aplicado");
    expect(banco.messages[0]).toMatchObject({ body: "novo", edited_at: expect.any(String) });
    expect(await editar("s-ig", "deleted")).toBe("aplicado");
    expect(banco.messages[0]).toMatchObject({ body: "novo", revoked_at: expect.any(String) });
  });

  it("não alcança outra organização, outra sessão nem outra plataforma", async () => {
    await ingerir("s-ig", dm("instagram"));
    const antes = { ...banco.messages[0] };
    banco.channel_sessions.push({ id: "s-ig-2", organization_id: "org-1", platform: "instagram" });
    expect(await editar("s-ig", "deleted", "org-2")).toBe("sem_alvo");
    expect(await editar("s-ig-2", "deleted")).toBe("sem_alvo");
    expect(await editar("s-ig", "deleted", "org-1", "whatsapp")).toBe("sem_alvo");
    expect(await editar("s-wa", "deleted")).toBe("sem_alvo");
    expect(banco.messages[0]).toEqual(antes);
  });
});

describe("controle: WhatsApp segue igual", () => {
  it("uma thread de rede social não vira destino de WhatsApp", async () => {
    banco.conversations.push({
      id: "rede", organization_id: "org-1", contact_id: "social",
      channel_session_id: "s-ig", provider_conversation_id: "thread-wa",
    });
    const r = await ingerir("s-wa", {
      event: "message.received",
      message: {
        conversationId: "thread-wa", platform: "whatsapp", platformMessageId: "wamid.2",
        direction: "incoming", text: "hola", sender: { phoneNumber: "+5491100000000" },
      },
    });
    expect(r.status).toBe("ingested");
    expect(r.conversationId).not.toBe("rede");
    expect(banco.messages[0]!.contact_id).toBe("contato-wa");
  });

  it("1 despacho de IA e a fila de follow-up acelerada", async () => {
    await ingerir("s-wa", {
      event: "message.received",
      message: {
        conversationId: "thread-wa",
        platform: "whatsapp",
        platformMessageId: "wamid.1",
        direction: "incoming",
        text: "hola",
        sender: { phoneNumber: "+5491100000000" },
      },
    });
    expect(eventos()).toEqual(["ai_agent.dispatch_requested"]);
    expect(acelerar).toHaveBeenCalledTimes(1);
  });
});
