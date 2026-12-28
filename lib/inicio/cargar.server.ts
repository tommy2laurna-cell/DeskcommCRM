import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { diaLocalISO, instanteDe } from "@/lib/agenda/fuso";
import { ROLE_RANK, type Role } from "@/lib/auth/types";
import { nomeDoContato, type ContatoNomeavel } from "@/lib/contacts/rotulo-do-contato";
import { CONTACTOS_EJEMPLO, ORIGEN_EJEMPLO } from "@/lib/ejemplo/datos";
import type { Database } from "@/lib/database.types";
import { MOEDA_PADRAO } from "@/lib/money";
import { emLotes } from "@/lib/supabase/em-lotes";

import {
  DIAS_RECORRIDO,
  desdeParaSemanas,
  ganadoPorSemana,
  mesEnInstantes,
  metaDeLaOrganizacion,
  recorridoDeVentas,
  sumarPorMoneda,
  type EtapaMin,
  type FilaRecorrido,
  type FilaVenta,
  type Importe,
  type Meta,
  type Recorrido,
} from "./calculo";

type SB = SupabaseClient<Database>;
type TareaDelDia = { id: string; title: string; due_date: string | null; contacts: ContatoNomeavel | ContatoNomeavel[] | null };

export interface QuienMira {
  orgId: string;
  userId: string;
  role: Role;
  /** Zona elegida por la persona; sin ella rige la de la organización. */
  zona: string | null;
}

export interface CitaDeHoy {
  id: string;
  titulo: string;
  empieza: string;
  termina: string;
  contacto: string | null;
  contactId: string | null;
}
export interface TareaDeHoy {
  id: string;
  titulo: string;
  vence: string;
  contacto: string | null;
}
export interface EsperaRespuesta {
  id: string;
  nombre: string | null;
  desde: string;
}

export interface DatosDeInicio {
  /** `true` = las cifras son de toda la organización; `false` = solo lo que esa persona tiene a su nombre. */
  verTodo: boolean;
  zona: string;
  hoy: string;
  /** Moneda de las figuras: la de la meta o, sin meta, la de la organización. */
  moneda: string;
  monedaBase: string;
  meta: Meta | null;
  ganadoMes: Importe[];
  ventasMes: FilaVenta[];
  enJuego: Importe[];
  abiertas: number;
  /** Abiertas que llevan `DIAS_QUIETO` días o más en la misma etapa. */
  quietas: number;
  semanas: number[];
  recorrido: Recorrido | null;
  embudoId: string | null;
  citas: CitaDeHoy[];
  tareas: TareaDeHoy[];
  esperan: EsperaRespuesta[];
  esperanTotal: number;
  /** No hay ningún contacto ni negocio: se ofrecen los datos de ejemplo. */
  vacia: boolean;
  hayEjemplo: boolean;
}

export const DIAS_QUIETO = 7;
const PAGINA = 1000;
const TOPE_LISTA = 8;

interface Respuesta<T> {
  data: T[] | null;
  error: { message: string } | null;
}

/** Lee todas las páginas: la API corta en 1000 filas sin avisar, y una suma con filas de menos es una cifra falsa. */
export async function leerTodo<T>(pagina: (desde: number, hasta: number) => PromiseLike<Respuesta<T>>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGINA) return filas;
  }
}

const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Ganado en un mes (`YYYY-MM`), de más nuevo a más viejo. Lo usan Inicio y el resumen imprimible. */
export function ventasEntre(sb: SB, orgId: string, dueno: string | null, desde: Date, hasta: Date | null): Promise<FilaVenta[]> {
  return leerTodo<FilaVenta>((a, b) => {
    let q = sb
      .from("crm_leads")
      .select("id, title, contact_id, value_cents, currency, closed_at")
      .eq("organization_id", orgId)
      .eq("status", "won")
      .gte("closed_at", desde.toISOString());
    if (hasta) q = q.lt("closed_at", hasta.toISOString());
    if (dueno) q = q.eq("owner_user_id", dueno);
    return q.order("closed_at", { ascending: false }).order("id").range(a, b);
  });
}

/** Zona, moneda, meta y alcance de quien mira: el punto de partida de Inicio y del resumen. */
export async function contextoDeInicio(sb: SB, quien: QuienMira) {
  const { data: org, error } = await sb.from("organizations").select("currency, timezone, settings").eq("id", quien.orgId).maybeSingle();
  if (error) throw new Error(error.message);
  const verTodo = ROLE_RANK[quien.role] >= ROLE_RANK.manager;
  // La meta es de toda la organización: contra las ventas de una sola persona daría un porcentaje sin sentido.
  const meta = verTodo ? metaDeLaOrganizacion(org?.settings) : null;
  const monedaBase = org?.currency ?? MOEDA_PADRAO;
  return { verTodo, meta, monedaBase, moneda: meta?.currency ?? monedaBase, zona: quien.zona ?? org?.timezone ?? "America/Argentina/Buenos_Aires", dueno: verTodo ? null : quien.userId };
}

/** Recorrido de lo que entró desde `desde` (y hasta `hasta`, si se pasa). */
export async function leerRecorrido(sb: SB, orgId: string, dueno: string | null, desde: Date, hasta: Date | null): Promise<Recorrido | null> {
  const [crudas, etapas, embudos] = await Promise.all([
    leerTodo<FilaRecorrido & { movido: string | null }>((a, b) => {
      let q = sb
        .from("crm_leads")
        .select("id, pipeline_id, stage_id, status, lost_reason, movido:source_metadata->>movido_para")
        .eq("organization_id", orgId)
        .gte("created_at", desde.toISOString());
      if (hasta) q = q.lt("created_at", hasta.toISOString());
      if (dueno) q = q.eq("owner_user_id", dueno);
      return q.order("id").range(a, b) as unknown as PromiseLike<Respuesta<FilaRecorrido & { movido: string | null }>>;
    }),
    leerTodo<EtapaMin>((a, b) => sb.from("crm_stages").select("id, pipeline_id, name, position, is_won, is_lost, is_archived").eq("organization_id", orgId).order("id").range(a, b)),
    leerTodo<{ id: string; name: string; position: number }>((a, b) =>
      sb.from("crm_pipelines").select("id, name, position").eq("organization_id", orgId).eq("is_archived", false).order("id").range(a, b),
    ),
  ]);
  // Cambiar un negocio de embudo cierra el original como «perdido» en la base: no es una venta caída.
  const filas = crudas.filter((f) => !f.movido);
  const pisadas = new Map<string, string[]>();
  const perdidos = filas.filter((f) => f.status === "lost").map((f) => f.id);
  if (perdidos.length > 0) {
    const { data, error } = await emLotes<{ lead_id: string; payload: unknown }>(perdidos, (lote) =>
      sb.from("crm_lead_activities").select("lead_id, payload").eq("organization_id", orgId).eq("type", "stage_changed").in("lead_id", lote).limit(PAGINA),
    );
    if (error) throw new Error(error.message);
    for (const a of data) {
      const p = (a.payload ?? {}) as { from_stage_id?: string; to_stage_id?: string };
      const lista = pisadas.get(a.lead_id) ?? [];
      for (const id of [p.from_stage_id, p.to_stage_id]) if (id) lista.push(id);
      pisadas.set(a.lead_id, lista);
    }
  }
  return recorridoDeVentas(filas, etapas, embudos, pisadas);
}

/**
 * Todo lo que dibuja Inicio, en una sola lectura. Usa el cliente de SESIÓN (rige RLS) y además filtra por organización a mano: quien
 * participa de dos no tiene que ver las dos mezcladas. Si algo falla lanza: una cifra a medias es peor que un aviso.
 */
export async function cargarInicio(sb: SB, quien: QuienMira, ahora: Date): Promise<DatosDeInicio> {
  const { orgId, userId } = quien;
  const { verTodo, meta, monedaBase, moneda, zona, dueno } = await contextoDeInicio(sb, quien);
  const hoy = diaLocalISO(ahora, zona);
  const [ano = 1970, mesN = 1, dia = 1] = hoy.split("-").map(Number);
  const empiezaHoy = instanteDe({ ano, mes: mesN, dia }, zona);
  const terminaHoy = instanteDe({ ano, mes: mesN, dia: dia + 1 }, zona);
  const mes = mesEnInstantes(hoy.slice(0, 7), zona);

  let citasQ = sb
    .from("calendar_appointments")
    .select("id, title, starts_at, ends_at, status, contact_id, contacts(name, display_name)")
    .eq("organization_id", orgId)
    .in("status", ["pending", "confirmed"])
    .gte("starts_at", empiezaHoy.toISOString())
    .lt("starts_at", terminaHoy.toISOString());
  // `crm_tasks` todavía no está en los tipos generados (igual que en la ruta de tareas).
  let tareasQ = (sb as SupabaseClient)
    .from("crm_tasks")
    .select("id, title, due_date, contacts(name, display_name)")
    .eq("organization_id", orgId)
    .in("status", ["pending", "in_progress"])
    .lt("due_date", terminaHoy.toISOString());
  let esperanQ = sb
    .from("conversations")
    .select("id, last_inbound_at, contacts(name, display_name)", { count: "exact" })
    .eq("organization_id", orgId)
    .eq("sin_responder", true)
    .not("status", "in", "(closed,archived,resolved)");
  if (!verTodo) {
    citasQ = citasQ.eq("owner_user_id", userId);
    tareasQ = tareasQ.eq("assigned_to", userId);
    esperanQ = esperanQ.eq("assigned_to_user_id", userId);
  }

  const [ventas, abiertas, recorrido, citas, tareas, esperan, embudo, algunContacto, algunNegocio, ejemplo] = await Promise.all([
    ventasEntre(sb, orgId, dueno, desdeParaSemanas(ahora, zona), null),
    leerTodo<{ value_cents: number | null; currency: string | null; stage_changed_at: string | null; created_at: string }>((a, b) => {
      let q = sb.from("crm_leads").select("value_cents, currency, stage_changed_at, created_at").eq("organization_id", orgId).eq("status", "open");
      if (dueno) q = q.eq("owner_user_id", dueno);
      return q.order("id").range(a, b);
    }),
    leerRecorrido(sb, orgId, dueno, new Date(ahora.getTime() - DIAS_RECORRIDO * 86_400_000), null),
    citasQ.order("starts_at").limit(50),
    tareasQ.order("due_date").limit(TOPE_LISTA),
    esperanQ.order("last_inbound_at").limit(TOPE_LISTA),
    sb.from("crm_pipelines").select("id").eq("organization_id", orgId).eq("is_archived", false).order("is_default", { ascending: false }).order("position").limit(1).maybeSingle(),
    sb.from("contacts").select("id").eq("organization_id", orgId).limit(1),
    sb.from("crm_leads").select("id").eq("organization_id", orgId).limit(1),
    sb.from("contacts").select("id").eq("organization_id", orgId).eq("source", ORIGEN_EJEMPLO).in("name", [...CONTACTOS_EJEMPLO]).is("phone_number", null).is("email", null).limit(1),
  ]);
  for (const r of [citas, tareas, esperan, embudo, algunContacto, algunNegocio, ejemplo]) if (r.error) throw new Error(r.error.message);

  const enMes = (v: FilaVenta) => v.closed_at !== null && new Date(v.closed_at) >= mes.desde && new Date(v.closed_at) < mes.hasta;
  const ventasMes = ventas.filter(enMes);
  const nombre = (c: ContatoNomeavel | ContatoNomeavel[] | null) => nomeDoContato(uno(c));
  const limite = ahora.getTime() - DIAS_QUIETO * 86_400_000;
  return {
    verTodo,
    zona,
    hoy,
    moneda,
    monedaBase,
    meta,
    ganadoMes: sumarPorMoneda(ventasMes, monedaBase),
    ventasMes,
    enJuego: sumarPorMoneda(abiertas, monedaBase),
    abiertas: abiertas.length,
    quietas: abiertas.filter((l) => Date.parse(l.stage_changed_at ?? l.created_at) <= limite).length,
    semanas: ganadoPorSemana(ventas, moneda, monedaBase, ahora, zona),
    recorrido,
    embudoId: embudo.data?.id ?? null,
    citas: (citas.data ?? []).map((c) => ({ id: c.id, titulo: c.title ?? "", empieza: c.starts_at, termina: c.ends_at, contacto: nombre(c.contacts), contactId: c.contact_id })),
    tareas: ((tareas.data ?? []) as unknown as TareaDelDia[]).map((x) => ({ id: x.id, titulo: x.title, vence: x.due_date ?? "", contacto: nombre(x.contacts) })),
    esperan: (esperan.data ?? []).map((c) => ({ id: c.id, nombre: nombre(c.contacts), desde: c.last_inbound_at ?? "" })),
    esperanTotal: esperan.count ?? 0,
    vacia: (algunContacto.data?.length ?? 0) === 0 && (algunNegocio.data?.length ?? 0) === 0,
    hayEjemplo: (ejemplo.data?.length ?? 0) > 0,
  };
}
