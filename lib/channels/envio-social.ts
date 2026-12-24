/**
 * O que uma PESSOA pode mandar num DM de Instagram ou Facebook. Quem não é
 * pessoa nem chega aqui (`rede-social.ts`).
 *
 * SEM MEDIR contra o provider real; lido em 2026-12-24:
 *  - 24h e "Human Agent" até 7 dias, só resposta escrita por pessoa:
 *    https://developers.facebook.com/docs/messenger-platform/policy/policy-overview/
 *    https://docs.zernio.com/platforms/instagram/inbox
 *  - Instagram, texto UTF-8 de até 1000 bytes:
 *    https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api
 */
import { capabilitiesOf } from "./capabilities";
import { janelaSocial } from "./janela";
import type { ChannelProvider } from "./types";

const INSTAGRAM_MAX_BYTES = 1000;

export type EnvioSocial =
  /** `frase` é a chave do dicionário. */
  | { recusa: { code: string; frase: string }; messageTag?: undefined }
  | { recusa?: undefined; messageTag?: "HUMAN_AGENT" };

export function avaliarEnvioSocial(input: {
  provider: ChannelProvider;
  platform: string;
  type: string;
  body: string | null | undefined;
  lastInboundAt: string | null;
  agora: Date;
}): EnvioSocial {
  const caps = capabilitiesOf(input.provider, input.platform);
  const recusar = (code: string, frase: string): EnvioSocial => ({ recusa: { code, frase } });

  if (input.type === "template" && !caps.canManageTemplates) {
    return recusar("social_no_templates", "Instagram e Facebook não têm modelos de mensagem.");
  }
  if (input.type === "audio" && caps.voiceNote === "none") {
    return recusar("social_no_voice_note", "Instagram e Facebook não aceitam nota de voz.");
  }
  if (
    input.platform === "instagram" &&
    new TextEncoder().encode(input.body ?? "").length > INSTAGRAM_MAX_BYTES
  ) {
    return recusar(
      "social_text_too_long",
      "O Instagram aceita até 1000 bytes por mensagem. Encurte o texto ou mande em partes.",
    );
  }
  const janela = janelaSocial(input.lastInboundAt, input.agora);
  if (janela === "fechada") {
    return recusar(
      "social_window_closed",
      "Passaram mais de 7 dias desde a última mensagem da pessoa. Só dá para responder quando ela escrever de novo.",
    );
  }
  return janela === "agente_humano" ? { messageTag: "HUMAN_AGENT" } : {};
}
