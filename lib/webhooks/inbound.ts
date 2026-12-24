/**
 * Parsing do inbound de captação: field_map → lead normalizado + HMAC.
 * Sem I/O — puro, testável. A rota (webhooks/in/[token]) faz o resto.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { arSemDdiParaE164, canonicalPhoneBR } from "@/lib/channels/phone-variants";

export interface FieldMap {
  name?: string[];
  phone?: string[];
  email?: string[];
}

const DEFAULT_FIELD_MAP: Required<FieldMap> = {
  name: ["name", "nome", "full_name", "fullname", "nombre", "nombre_completo", "nombre y apellido"],
  phone: ["phone", "telefone", "whatsapp", "celular", "phone_number", "tel", "telefono", "teléfono", "movil", "móvil"],
  email: ["email", "e-mail", "mail", "correo", "correo electronico", "correo electrónico"],
};

export interface MappedLead {
  name: string | null;
  phone: string | null;
  email: string | null;
  custom_fields: Record<string, string>;
  source_metadata: Record<string, string>;
}

/**
 * Normaliza telefone para E.164 canônico (BR com o nono, AR com o 9).
 * Sem DDI: área+número de 10 dígitos (ou formato local com `0`/`15`) é Argentina quando a
 * área começa em 1-3; 10 dígitos de outra faixa mantêm a leitura antiga (+55). 11 dígitos = BR,
 * salvo `9`+área+número argentino: no celular BR o terceiro dígito é sempre 9 (e em 92/93 gana AR). `00` equivale a `+`.
 */
export function normalizePhoneBR(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const digits = raw.replace(/\D/g, "");
  let e164: string | null = null;
  // +54 [9] área 15 número: 12 dígitos nacionales. El 15 sobra cuando ya está el código de país.
  const ar15 = /^(?:00)?549?([1-3]\d{11})$/.exec(digits);
  if (ar15) {
    e164 = arSemDdiParaE164(ar15[1]!);
  } else if (raw.trim().startsWith("+")) {
    e164 = /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
  } else if (digits.startsWith("00")) {
    const rest = digits.slice(2);
    e164 = /^\d{8,15}$/.test(rest) ? `+${rest}` : null;
  } else if (digits.startsWith("0")) {
    e164 = arSemDdiParaE164(digits);
  } else if (digits.length === 12 || digits.length === 13) {
    if (/^5[45]/.test(digits)) e164 = `+${digits}`;
    else if (digits.length === 12) e164 = arSemDdiParaE164(digits);
  } else if (digits.length === 10) {
    e164 = digits.startsWith("15") ? null : (arSemDdiParaE164(digits) ?? `+55${digits}`);
  } else if (digits.length === 11) {
    // `9 29x…` / `9 39x…` (Neuquén, Bahía Blanca) choca con el DDD 92/93 de Brasil: gana Argentina.
    e164 =
      digits.startsWith("9") && (digits[2] !== "9" || /^9[23]/.test(digits))
        ? arSemDdiParaE164(digits.slice(1))
        : `+55${digits}`;
  }
  return e164 ? canonicalPhoneBR(e164) : null;
}

function firstMatch(payload: Record<string, unknown>, aliases: string[]): { key: string; value: string } | null {
  const lowered = new Map(Object.keys(payload).map((k) => [k.toLowerCase(), k]));
  for (const alias of aliases) {
    const key = lowered.get(alias.toLowerCase());
    if (key !== undefined) {
      const v = payload[key];
      if (typeof v === "string" && v.trim()) return { key, value: v.trim() };
    }
  }
  return null;
}

export function mapInboundPayload(
  payload: Record<string, unknown>,
  fieldMap: FieldMap = {},
): MappedLead {
  const map: Required<FieldMap> = {
    name: [...(fieldMap.name ?? []), ...DEFAULT_FIELD_MAP.name],
    phone: [...(fieldMap.phone ?? []), ...DEFAULT_FIELD_MAP.phone],
    email: [...(fieldMap.email ?? []), ...DEFAULT_FIELD_MAP.email],
  };

  const nameHit = firstMatch(payload, map.name);
  const phoneHit = firstMatch(payload, map.phone);
  const emailHit = firstMatch(payload, map.email);
  const consumed = new Set([nameHit?.key, phoneHit?.key, emailHit?.key].filter(Boolean));

  const custom_fields: Record<string, string> = {};
  const source_metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (consumed.has(key)) continue;
    const str =
      typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : null;
    if (str === null) continue; // objetos/arrays aninhados: descartados no v1
    if (key.toLowerCase().startsWith("utm_")) source_metadata[key.toLowerCase()] = str;
    else custom_fields[key] = str;
  }

  return {
    name: nameHit?.value ?? null,
    phone: normalizePhoneBR(phoneHit?.value),
    email: emailHit?.value ?? null,
    custom_fields,
    source_metadata,
  };
}

/** HMAC SHA-256 hex do raw body. Header: X-Deskcomm-Signature. */
export function verifyInboundSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(header, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
