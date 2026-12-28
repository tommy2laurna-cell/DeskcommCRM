import type { SupabaseClient } from "@supabase/supabase-js";

import { FUSO_PADRAO, fusoValido } from "@/lib/tempo/fusos";
import { celdaCsv } from "@/lib/reports/tablero";

/**
 * Los datos de UNA organización en CSV: lo que se lleva el cliente cuando se va.
 *
 * Se lee por páginas con cursor (fecha, id) y se emite a medida que llega: una
 * bandeja de años no entra en memoria ni en el tope de filas de PostgREST. La
 * lectura termina con una página VACÍA, no con una corta: si el servidor recorta
 * a menos de `PAGINA`, cortar en la primera corta dejaría un archivo incompleto
 * con cara de entero. Un error a mitad de camino corta la descarga.
 */
export const EXPORTABLES = ["contactos", "negocios", "conversaciones"] as const;
export type Exportable = (typeof EXPORTABLES)[number];

type Celda = string | number | null;
type Registro = Record<string, unknown> & { id: string };
type Formato = { fecha: (v: unknown) => string | null; persona: (id: unknown) => Promise<string | null> };

interface Definicion {
  tabla: string;
  /** Columna del cursor: siempre NOT NULL. */
  orden: string;
  select: string;
  /** Un contacto fusionado ya vive en el que quedó: exportarlo lo duplicaría. */
  sinFusionados?: boolean;
  encabezado: string[];
  fila: (r: Registro, f: Formato) => Promise<Celda[]>;
}

export const PAGINA = 1000;

const texto = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const lista = (v: unknown): string | null => (Array.isArray(v) && v.length ? v.join(", ") : null);
const deVer = (v: unknown): string => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
/** «clave: valor | clave: valor», para los campos propios de cada rubro. */
const campos = (v: unknown): string | null => {
  if (!v || typeof v !== "object") return null;
  const pares = Object.entries(v).filter(([, x]) => x != null && x !== "");
  return pares.length ? pares.map(([k, x]) => `${k}: ${deVer(x)}`).join(" | ") : null;
};
const rel = (v: unknown): Record<string, unknown> => ((Array.isArray(v) ? v[0] : v) ?? {}) as Record<string, unknown>;
const nombreDe = (c: Record<string, unknown>): string | null => texto(c.name) ?? texto(c.display_name);
/** Fecha sin hora: «2026-12-28» → «28/12/2026», sin pasar por husos. */
const dia = (v: unknown): string | null => texto(v)?.slice(0, 10).split("-").reverse().join("/") ?? null;

const ESTADO: Record<string, string> = { open: "Abierto", won: "Ganado", lost: "Perdido" };
const VIA: Record<string, string> = {
  crm: "CRM",
  user: "CRM",
  external_device: "Teléfono",
  automation: "Automatización",
  ai: "IA",
  system: "Sistema",
};
const RED: Record<string, string> = { whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Messenger" };

const DEFINICIONES: Record<Exportable, Definicion> = {
  contactos: {
    tabla: "contacts",
    orden: "created_at",
    sinFusionados: true,
    select:
      "id, name, display_name, phone_number, email, birthdate, tags, source, custom_fields, is_blocked, is_anonymized, created_at, last_activity_at",
    encabezado: [
      "Nombre", "Teléfono", "Email", "Nacimiento", "Etiquetas", "Origen", "Campos propios", "Bloqueado", "Creado", "Última actividad", "ID",
    ],
    fila: async (r, f) => [
      nombreDe(r), texto(r.phone_number), texto(r.email), dia(r.birthdate), lista(r.tags), texto(r.source), campos(r.custom_fields),
      r.is_blocked ? "Sí" : "No", f.fecha(r.created_at), f.fecha(r.last_activity_at), r.id,
    ],
  },
  negocios: {
    tabla: "crm_leads",
    orden: "created_at",
    select:
      "id, title, description, status, lost_reason, value_cents, currency, owner_user_id, expected_close_date, closed_at, source, custom_fields, tags, created_at, contact_id, contacto:contacts!crm_leads_contact_id_fkey(name, display_name, phone_number, email, is_anonymized), etapa:crm_stages!crm_leads_stage_id_fkey(name), embudo:crm_pipelines!crm_leads_pipeline_id_fkey(name)",
    encabezado: [
      "Título", "Contacto", "Teléfono", "Email", "Embudo", "Etapa", "Estado", "Motivo de pérdida", "Valor", "Moneda", "Responsable",
      "Cierre previsto", "Cerrado", "Descripción", "Etiquetas", "Origen", "Campos propios", "Creado", "ID", "ID del contacto",
    ],
    fila: async (r, f) => {
      const c = rel(r.contacto);
      // La anonimización tapa el título; el texto libre puede nombrar a la persona y no sale.
      const libre = <T,>(v: T) => (c.is_anonymized ? null : v);
      return [
        texto(r.title), nombreDe(c), texto(c.phone_number), texto(c.email), texto(rel(r.embudo).name), texto(rel(r.etapa).name),
        ESTADO[String(r.status)] ?? texto(r.status), libre(texto(r.lost_reason)), r.value_cents == null ? null : Number(r.value_cents) / 100,
        texto(r.currency), await f.persona(r.owner_user_id), dia(r.expected_close_date), f.fecha(r.closed_at), libre(texto(r.description)),
        lista(r.tags), texto(r.source), libre(campos(r.custom_fields)), f.fecha(r.created_at), r.id, texto(r.contact_id),
      ];
    },
  },
  conversaciones: {
    tabla: "messages",
    orden: "sent_at",
    select:
      "id, conversation_id, contact_id, direction, type, body, media_mime, media_storage_path, sent_via, sent_by_user_id, sent_at, contacto:contacts!messages_contact_id_fkey(name, display_name, phone_number, is_anonymized), canal:channel_sessions!messages_channel_session_id_fkey(platform)",
    encabezado: [
      "Fecha", "Contacto", "Teléfono", "Canal", "Sentido", "Enviado por", "Persona", "Tipo", "Mensaje", "Archivo", "ID de la conversación",
      "ID del contacto", "ID",
    ],
    fila: async (r, f) => {
      const c = rel(r.contacto);
      const red = String(rel(r.canal).platform ?? "whatsapp");
      const sale = r.direction === "outbound";
      return [
        f.fecha(r.sent_at), nombreDe(c), texto(c.phone_number), RED[red] ?? red, sale ? "Enviado" : "Recibido",
        sale ? (VIA[String(r.sent_via)] ?? texto(r.sent_via)) : null, sale ? await f.persona(r.sent_by_user_id) : null, texto(r.type),
        texto(r.body), texto(r.media_storage_path) ?? texto(r.media_mime), texto(r.conversation_id), texto(r.contact_id), r.id,
      ];
    },
  },
};

function formatoDeFecha(zona: string | null | undefined): Formato["fecha"] {
  const f = new Intl.DateTimeFormat("es-AR", {
    timeZone: zona && fusoValido(zona) ? zona : FUSO_PADRAO,
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  return (v) => (v == null ? null : f.format(new Date(String(v))).replace(", ", " "));
}

export interface PedidoDeExportacion {
  /** Cliente con la sesión de quien descarga: la RLS vale además del filtro por organización. */
  db: SupabaseClient;
  organizationId: string;
  que: Exportable;
  zona?: string | null;
  /** Nombre visible de un usuario del equipo. */
  nombreDePersona: (id: string) => Promise<string | null>;
}

/** Trozos de CSV (UTF-8 con BOM, «;»): el encabezado y después una página por vez. */
export async function* csvDeLaOrganizacion(p: PedidoDeExportacion): AsyncGenerator<string> {
  const d = DEFINICIONES[p.que];
  const personas = new Map<string, Promise<string | null>>();
  const formato: Formato = {
    fecha: formatoDeFecha(p.zona),
    persona: async (id) => {
      if (typeof id !== "string") return null;
      if (!personas.has(id)) personas.set(id, p.nombreDePersona(id));
      return personas.get(id)!;
    },
  };
  const linea = (celdas: Celda[]) => celdas.map(celdaCsv).join(";") + "\r\n";
  yield "\uFEFF" + linea(d.encabezado);

  let desde: { orden: string; id: string } | null = null;
  for (;;) {
    let q = p.db.from(d.tabla).select(d.select).eq("organization_id", p.organizationId);
    if (d.sinFusionados) q = q.is("is_merged_into", null);
    if (desde) q = q.or(`${d.orden}.gt."${desde.orden}",and(${d.orden}.eq."${desde.orden}",id.gt.${desde.id})`);
    const { data, error } = await q.order(d.orden, { ascending: true }).order("id", { ascending: true }).limit(PAGINA);
    if (error) throw new Error(`exportar_${p.que}: ${error.message}`);
    const filas = (data ?? []) as unknown as Registro[];
    if (!filas.length) return;
    let trozo = "";
    for (const r of filas) {
      // Quien pidió que lo borren no vuelve en el CSV: ni la persona ni lo que escribió.
      // Sus negocios quedan por los montos, sin texto libre.
      if (r.is_anonymized || (p.que !== "negocios" && rel(r.contacto).is_anonymized)) continue;
      trozo += linea(await d.fila(r, formato));
    }
    if (trozo) yield trozo;
    const ultima = filas[filas.length - 1]!;
    desde = { orden: String(ultima[d.orden]), id: ultima.id };
  }
}
