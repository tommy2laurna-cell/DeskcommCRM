/**
 * Instagram e Facebook: só uma PESSOA escreve. IA, fluxo, automação, campanha e
 * token de API/MCP nunca respondem nem iniciam. A regra mora só aqui.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Actor } from "@/lib/api/handlers/types";
import type { Idioma } from "@/lib/i18n/idiomas";
import { traduzir } from "@/lib/i18n/dicionario";

/** `channel_sessions.platform` de quem não é rede social. */
export const PLATAFORMA_WHATSAPP = "whatsapp";

export const ehRedeSocial = (platform: unknown): boolean =>
  platform === "instagram" || platform === "facebook";

/** A decisão: este autor está proibido de escrever nesta plataforma? */
export const envioBloqueadoEmRedeSocial = (platform: unknown, autor: Actor["type"]): boolean =>
  ehRedeSocial(platform) && autor !== "user";

export const erroSoPessoa = (idioma: Idioma = "pt-BR"): string =>
  traduzir("No Instagram e no Facebook só uma pessoa pode responder.", idioma);

// ─── Corte ANTECIPADO de quem envia sozinho ────────────────────────────────
// Serve para não gerar mensagem nem retentar. Falha de leitura devolve `false`:
// a garantia continua no `sendMessageHandler` e no drain.

export async function sessaoEhRedeSocial(
  db: SupabaseClient,
  organizationId: string,
  channelSessionId: string,
): Promise<boolean> {
  try {
    const { data } = await db
      .from("channel_sessions")
      .select("platform")
      .eq("organization_id", organizationId)
      .eq("id", channelSessionId)
      .maybeSingle();
    return ehRedeSocial((data as { platform?: string } | null)?.platform);
  } catch {
    return false;
  }
}

export async function conversaEhRedeSocial(
  db: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<boolean> {
  try {
    const { data } = await db
      .from("conversations")
      .select("channel_sessions:channel_session_id(platform)")
      .eq("organization_id", organizationId)
      .eq("id", conversationId)
      .maybeSingle();
    const canal = (data as { channel_sessions?: { platform?: string } | null } | null)
      ?.channel_sessions;
    return ehRedeSocial(canal?.platform);
  } catch {
    return false;
  }
}
