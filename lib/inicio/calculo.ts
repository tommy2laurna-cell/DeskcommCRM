/**
 * Cálculos de la pantalla de Inicio y del resumen del mes: funciones puras sobre lo que ya se leyó. Nada inventado ni comparado sin dato,
 * y nunca se suman dos monedas. «Mes», «semana» y «hoy» son los de la zona horaria de quien mira.
 */
import { z } from "zod";

import { diaLocalISO, instanteDe } from "@/lib/agenda/fuso";
import { MOEDAS_SERVIDAS } from "@/lib/money";

export interface Importe {
  moneda: string;
  cents: number;
}

export const metaSchema = z
  .object({ cents: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), currency: z.enum(MOEDAS_SERVIDAS) })
  .strict();
export type Meta = z.infer<typeof metaSchema>;

/** La meta guardada en `organizations.settings.meta_mes`; lo roto cuenta como «sin meta». */
export function metaDeLaOrganizacion(settings: unknown): Meta | null {
  const r = metaSchema.safeParse((settings as { meta_mes?: unknown } | null)?.meta_mes);
  return r.success ? r.data : null;
}

export interface FilaVenta {
  id: string;
  title: string;
  contact_id: string | null;
  value_cents: number | null;
  currency: string | null;
  closed_at: string | null;
}

export interface FilaRecorrido {
  id: string;
  pipeline_id: string;
  stage_id: string;
  status: string;
  lost_reason: string | null;
}

export interface EtapaMin {
  id: string;
  pipeline_id: string;
  name: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
  is_archived: boolean;
}

export function sumarPorMoneda(filas: readonly { value_cents: number | null; currency: string | null }[], porDefecto: string): Importe[] {
  const m = new Map<string, number>();
  for (const f of filas) {
    if (f.value_cents === null) continue;
    const k = f.currency ?? porDefecto;
    m.set(k, (m.get(k) ?? 0) + f.value_cents);
  }
  return [...m].map(([moneda, cents]) => ({ moneda, cents })).sort((a, b) => b.cents - a.cents);
}

/** Los importes con la moneda de referencia aparte: las figuras se dibujan con una sola moneda y las demás van escritas al lado. */
export function separarMoneda(lista: readonly Importe[], moneda: string): { cents: number; otras: Importe[] } {
  return { cents: lista.find((i) => i.moneda === moneda)?.cents ?? 0, otras: lista.filter((i) => i.moneda !== moneda) };
}

const enUTC = (dia: string) => Date.parse(`${dia}T00:00:00Z`);
export const diasEntre = (a: string, b: string): number => Math.round((enUTC(b) - enUTC(a)) / 86_400_000);
const masDias = (dia: string, n: number) => new Date(enUTC(dia) + n * 86_400_000).toISOString().slice(0, 10);
/** El lunes de la semana de ese día. */
export const lunesDe = (dia: string): string => masDias(dia, -((new Date(enUTC(dia)).getUTCDay() + 6) % 7));

const partes = (dia: string) => {
  const [ano = 1970, mes = 1, d = 1] = dia.split("-").map(Number);
  return { ano, mes, dia: d };
};
/** El instante en que empieza ese día en la zona. */
export const comienzoDe = (dia: string, zona: string): Date => instanteDe(partes(dia), zona);

/** El mes (`YYYY-MM`) como intervalo de instantes: `[desde, hasta)`. */
export function mesEnInstantes(mes: string, zona: string): { desde: Date; hasta: Date } {
  const { ano, mes: m } = partes(`${mes}-01`);
  const sigue = m === 12 ? `${ano + 1}-01-01` : `${ano}-${String(m + 1).padStart(2, "0")}-01`;
  return { desde: comienzoDe(`${mes}-01`, zona), hasta: comienzoDe(sigue, zona) };
}

export const SEMANAS = 26;
/** Desde cuándo hay que leer ventas para dibujar las semanas y el mes en curso. */
export function desdeParaSemanas(ahora: Date, zona: string): Date {
  const hoy = diaLocalISO(ahora, zona);
  const lunes = masDias(lunesDe(hoy), -7 * (SEMANAS - 1));
  const primero = `${hoy.slice(0, 7)}-01`;
  return comienzoDe(lunes < primero ? lunes : primero, zona);
}

/** Lo ganado por semana (lunes a domingo) en las últimas 26, en una sola moneda. La última es la semana en curso. */
export function ganadoPorSemana(filas: readonly FilaVenta[], moneda: string, porDefecto: string, ahora: Date, zona: string): number[] {
  const lunes = lunesDe(diaLocalISO(ahora, zona));
  const r = new Array<number>(SEMANAS).fill(0);
  for (const f of filas) {
    if (!f.closed_at || f.value_cents === null || (f.currency ?? porDefecto) !== moneda) continue;
    const i = SEMANAS - 1 - Math.round(diasEntre(lunesDe(diaLocalISO(new Date(f.closed_at), zona)), lunes) / 7);
    if (i >= 0 && i < SEMANAS) r[i] = (r[i] ?? 0) + f.value_cents;
  }
  return r;
}

export interface Tramo {
  id: string;
  nombre: string;
  /** Cuántos llegaron a esta etapa o más allá. */
  llegaron: number;
  /** Cuántos se perdieron y esta era la etapa más avanzada a la que habían llegado. */
  perdidos: number;
}

export interface Recorrido {
  embudo: { id: string; nombre: string };
  dias: number;
  total: number;
  ganados: number;
  tramos: Tramo[];
  /** Motivo más repetido entre los perdidos del período. */
  motivo: { texto: string; n: number } | null;
}

export const DIAS_RECORRIDO = 90;

/**
 * Hasta dónde llegó lo que entró en los últimos `DIAS_RECORRIDO` días, en el embudo con más movimiento.
 * Un ganado recorrió todas las etapas; un perdido, hasta la última etapa abierta que pisó (`pisadas`: negocio → etapas de sus cambios).
 */
export function recorridoDeVentas(
  filas: readonly FilaRecorrido[],
  etapas: readonly EtapaMin[],
  embudos: readonly { id: string; name: string; position: number }[],
  pisadas: ReadonlyMap<string, readonly string[]>,
): Recorrido | null {
  const cuantas = (id: string) => filas.filter((f) => f.pipeline_id === id).length;
  const [embudo] = [...embudos].sort((a, b) => cuantas(b.id) - cuantas(a.id) || a.position - b.position);
  if (!embudo || cuantas(embudo.id) === 0) return null;
  const mias = filas.filter((f) => f.pipeline_id === embudo.id);
  const abiertas = etapas.filter((e) => e.pipeline_id === embudo.id && !e.is_won && !e.is_lost && !e.is_archived).sort((a, b) => a.position - b.position);
  if (abiertas.length === 0) return null;
  const indice = new Map(abiertas.map((e, i) => [e.id, i]));
  // Sin dato (se cargó ya cerrado) cuenta en la primera etapa.
  const lugar = (f: FilaRecorrido) =>
    f.status === "won" ? abiertas.length - 1 : Math.max(0, ...[f.stage_id, ...(pisadas.get(f.id) ?? [])].map((id) => indice.get(id) ?? 0));
  const motivos = new Map<string, number>();
  for (const f of mias) if (f.status === "lost" && f.lost_reason) motivos.set(f.lost_reason, (motivos.get(f.lost_reason) ?? 0) + 1);
  const [motivo] = [...motivos].sort((a, b) => b[1] - a[1]);
  return {
    embudo: { id: embudo.id, nombre: embudo.name },
    dias: DIAS_RECORRIDO,
    total: mias.length,
    ganados: mias.filter((f) => f.status === "won").length,
    tramos: abiertas.map((e, i) => ({
      id: e.id,
      nombre: e.name,
      llegaron: mias.filter((f) => lugar(f) >= i).length,
      perdidos: mias.filter((f) => f.status === "lost" && lugar(f) === i).length,
    })),
    motivo: motivo ? { texto: motivo[0], n: motivo[1] } : null,
  };
}

export const nombreDelMes = (mes: string, idioma: string): string =>
  new Intl.DateTimeFormat(idioma, { month: "long", timeZone: "UTC" }).format(new Date(`${mes}-15T12:00:00Z`));
