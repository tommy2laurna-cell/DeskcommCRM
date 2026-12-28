import type { ConversationWithContact } from "@/hooks/inbox/useConversationsRealtime";
import { ehRedeSocial } from "@/lib/channels/rede-social";
import { comandoDaConversa, type ComandoDaConversa } from "@/lib/inbox/comando-da-conversa";

/** Quién manda en una conversación de la lista, con los datos que la lista trae. */
export function comandoDeLaFila(c: ConversationWithContact, automaticoDaOrg: boolean | undefined): ComandoDaConversa {
  return comandoDaConversa({
    status: c.status,
    assigned_to_user_id: c.assigned_to_user_id,
    assigned_to_user_name: c.assigned_to_user_name ?? null,
    assignee_kind: c.assignee_kind ?? null,
    bot_silenced_until: c.bot_silenced_until ?? null,
    force_human: c.contacts?.force_human ?? null,
    is_blocked: c.contacts?.is_blocked ?? null,
    // En una red social el automático nunca responde: el sello no puede decir que está al mando.
    automaticoDaOrg: ehRedeSocial(c.channel_sessions?.platform) ? false : automaticoDaOrg,
  });
}

export const TURNOS = [
  { id: "vos", nombre: "Esperan respuesta" },
  { id: "agente", nombre: "La atiende el agente" },
  { id: "cliente", nombre: "Esperando al cliente" },
  { id: "cerrada", nombre: "Cerradas" },
] as const;
export type Turno = (typeof TURNOS)[number]["id"];

/** De quién es el próximo mensaje. Lo último lo dijo el cliente: responde el agente si está al mando, y si no, una persona. */
export function turnoDe(c: ConversationWithContact, automaticoDaOrg: boolean | undefined): Turno {
  const { quem } = comandoDeLaFila(c, automaticoDaOrg).comando;
  if (quem === "encerrada") return "cerrada";
  const sinResponder = c.last_inbound_at !== null && (c.last_outbound_at === null || Date.parse(c.last_inbound_at) > Date.parse(c.last_outbound_at));
  if (!sinResponder) return "cliente";
  return quem === "automatico" ? "agente" : "vos";
}

/** Las mismas conversaciones, por turno. Adentro de cada grupo queda el orden que traían. */
export function porTurno(lista: readonly ConversationWithContact[], automaticoDaOrg: boolean | undefined): { id: Turno; nombre: string; lista: ConversationWithContact[] }[] {
  const de = lista.map((c) => [turnoDe(c, automaticoDaOrg), c] as const);
  return TURNOS.map((x) => ({ ...x, lista: de.filter(([id]) => id === x.id).map(([, c]) => c) })).filter((g) => g.lista.length > 0);
}
