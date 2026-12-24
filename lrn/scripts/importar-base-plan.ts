/**
 * Lectura de la copia .sqlite del CRM Base y plan de importación. Puro: sin red y sin escribir.
 * El destino de cada tabla y columna está en lrn/importar-base/MAPEO.md.
 */
import { DatabaseSync } from "node:sqlite";

import { normalizarTag } from "@/lib/contacts/tag-normalizada";
import { normalizePhoneBR } from "@/lib/webhooks/inbound";

export type Fila = Record<string, string | number | null>;

/**
 * Todo lo que el importador sabe leer. Una tabla o columna del Base que no esté acá se informa como
 * «no tiene lugar» y hace fallar el test del esquema: al sumar una migración al Base, decidí su destino
 * acá y en MAPEO.md.
 */
export const ESQUEMA: Record<string, readonly string[]> = {
  embudo: ["id", "nombre", "orden", "activo"],
  etapa: ["id", "nombre", "orden", "color", "dias_estancada", "cierre", "activa", "embudo_id"],
  cuenta: ["id", "nombre", "cuit", "telefono", "email", "notas", "extra", "creada", "actualizada", "borrada", "busqueda"],
  contacto: [
    "id", "cuenta_id", "nombre", "telefono", "email", "notas", "extra", "creado", "actualizado", "borrado", "busqueda",
    "origen", "recomendado_por", "nacimiento",
    "cumple", // bases de prueba anteriores a 0004
  ],
  oportunidad: [
    "id", "contacto_id", "titulo", "etapa_id", "en_etapa_desde", "monto_centavos", "moneda", "motivo_perdida",
    "cerrada", "extra", "creada", "actualizada", "borrada",
  ],
  toque: ["id", "contacto_id", "oportunidad_id", "tipo", "texto", "vence", "hecho", "creado", "hora", "duracion_min", "avisado"],
  etiqueta: ["id", "nombre", "tono"],
  contacto_etiqueta: ["contacto_id", "etiqueta_id"],
  oportunidad_etiqueta: ["oportunidad_id", "etiqueta_id"],
  lista: ["id", "sobre", "nombre", "filtros", "creada"],
  ajuste: ["clave", "valor"],
  presupuesto: ["id", "oportunidad_id", "numero", "emitido", "vence", "descuento_bp", "notas", "creado"],
  presupuesto_item: ["id", "presupuesto_id", "orden", "descripcion", "cantidad_milesimas", "precio_centavos"],
  recibo: ["id", "oportunidad_id", "numero", "fecha", "concepto", "monto_centavos", "medio", "creado"],
  etapa_paso: ["oportunidad_id", "etapa_id", "desde"],
  respuesta: ["id", "titulo", "texto", "orden"],
  regla: ["id", "evento", "etapa_id", "texto", "dias", "activa"],
};
/** Tablas internas (no son datos del cliente). */
const INTERNAS = /^(sqlite_|_sqlx_)/;

export interface Base {
  tablas: Record<string, Fila[]>;
  /** Tablas o columnas que este importador no conoce. */
  desconocido: { que: string; cantidad: number }[];
}

export function leerEsquema(db: DatabaseSync): Record<string, string[]> {
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(
    tablas
      .filter((t) => !INTERNAS.test(t.name))
      .map((t) => [t.name, (db.prepare("SELECT name FROM pragma_table_xinfo(?)").all(t.name) as { name: string }[]).map((c) => c.name)]),
  );
}

export function leerBase(archivo: string): Base {
  const db = new DatabaseSync(archivo, { readOnly: true });
  try {
    const esquema = leerEsquema(db);
    if (!esquema.contacto || !esquema.oportunidad || !esquema.etapa || !esquema.toque)
      throw new Error("El archivo no parece una base del CRM Base (faltan contacto, oportunidad, etapa o toque).");
    const tablas: Record<string, Fila[]> = {};
    const desconocido: Base["desconocido"] = [];
    for (const [tabla, columnas] of Object.entries(esquema)) {
      const nombre = `"${tabla.replace(/"/g, '""')}"`;
      const filas = db.prepare(`SELECT * FROM ${nombre}`).all() as Fila[];
      const conocidas = ESQUEMA[tabla];
      if (!conocidas) {
        desconocido.push({ que: `tabla ${tabla}`, cantidad: filas.length });
        tablas[tabla] = filas;
        continue;
      }
      for (const col of columnas.filter((c) => !conocidas.includes(c)))
        desconocido.push({ que: `columna ${tabla}.${col}`, cantidad: filas.filter((f) => f[col] != null).length });
      tablas[tabla] = filas.sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
    }
    // 0.1.0 todavía no tenía embudos: todo vive en uno solo.
    tablas.embudo ??= [{ id: 1, nombre: "Ventas", orden: 1, activo: 1 }];
    tablas.etapa = tablas.etapa!.map((e): Fila => ({ embudo_id: 1, ...e })).sort((a, b) => Number(a.orden) - Number(b.orden) || Number(a.id) - Number(b.id));
    return { tablas, desconocido };
  } finally {
    db.close();
  }
}

// ───────────────────────────── Plan ─────────────────────────────

export interface PlanEtapa {
  baseId: number;
  nombre: string;
  slug: string;
  posicion: number;
  color: string | null;
  won: boolean;
  lost: boolean;
  archivada: boolean;
  horas: number;
  /** El Conectado admite una sola ganada y una sola perdida por embudo: la 2.ª se fusiona en la 1.ª. */
  fusionadaEn: number | null;
}
export interface PlanEmbudo { baseId: number; nombre: string; slug: string; posicion: number; archivado: boolean; etapas: PlanEtapa[] }
export interface PlanContacto {
  baseId: number;
  nombre: string;
  telefono: string | null;
  email: string | null;
  nacimiento: string | null;
  tags: string[];
  creado: string | null;
  cuentaId: number | null;
  recomendadoPor: number | null;
  customFields: Record<string, unknown>;
  nota: string | null;
}
export interface PlanLead {
  baseId: number;
  contactoId: number;
  etapaId: number;
  embudoId: number;
  titulo: string;
  estado: "open" | "won" | "lost";
  motivoPerdida: string | null;
  monto: number | null;
  moneda: string | null;
  cerrada: string | null;
  creada: string | null;
  enEtapaDesde: string | null;
  tags: string[];
  customFields: Record<string, unknown>;
  meta: Record<string, unknown>;
}
export interface PlanToque {
  baseId: number;
  contactoId: number;
  leadId: number | null;
  tipo: string;
  texto: string;
  vence: string | null;
  hora: string | null;
  duracionMin: number;
  hecho: boolean;
  creado: string | null;
}
/** Presupuesto o recibo: el Conectado no tiene dónde, así que queda como nota del contacto. */
export interface PlanDocumento { tabla: "presupuesto" | "recibo"; baseId: number; contactoId: number; titular: string; cuerpo: string; creado: string | null }
export interface Omitido { tabla: string; id: number; motivo: string }
export interface Plan {
  embudos: PlanEmbudo[];
  contactos: PlanContacto[];
  leads: PlanLead[];
  toques: PlanToque[];
  documentos: PlanDocumento[];
  omitidos: Omitido[];
  avisos: string[];
}

export function slugify(texto: string, max = 40): string {
  const s = texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
  return s.length >= 2 ? s : `x${s}`.padEnd(2, "x");
}

const t = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const unaLinea = (s: string, n: number) => {
  const l = s.replace(/\s+/g, " ").trim();
  return l.length > n ? `${l.slice(0, n - 1)}…` : l;
};
export const recortar = unaLinea;
const plata = (centavos: number, moneda = "ARS") => `${moneda} ${(centavos / 100).toFixed(2)}`;

export function parseExtra(v: unknown): Record<string, unknown> {
  try {
    const j = JSON.parse(String(v ?? "{}"));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
/** `extra` que no es un objeto JSON no se puede repartir en campos: se conserva tal cual. */
const extraCrudo = (v: unknown): string | null => (v != null && v !== "{}" && Object.keys(parseExtra(v)).length === 0 ? String(v) : null);

/** Códigos ISO 4217 de verdad: «ABC» tiene la forma pero no es una moneda. */
const MONEDAS = new Set(Intl.supportedValuesOf("currency"));

export function planificar(b: Base): Plan {
  const T = (nombre: string) => b.tablas[nombre] ?? [];
  const omitidos: Omitido[] = [];
  const avisos: string[] = [];
  const omitir = (tabla: string, id: number, motivo: string) => omitidos.push({ tabla, id, motivo });

  // — Embudos y etapas —
  const embudos: PlanEmbudo[] = T("embudo").map((e) => ({
    baseId: Number(e.id),
    nombre: String(e.nombre),
    slug: `base-${slugify(String(e.nombre), 35)}`,
    posicion: Number(e.orden) * 1000,
    archivado: e.activo === 0,
    etapas: [],
  }));
  for (const [i, a] of embudos.entries())
    if (embudos.findIndex((o) => o.slug === a.slug) !== i) a.slug = `${a.slug.slice(0, 34)}-${a.baseId}`;
  const embudoDe = new Map(embudos.map((e) => [e.baseId, e]));
  const etapaPlan = new Map<number, PlanEtapa & { embudoId: number }>();
  for (const e of T("etapa")) {
    const emb = embudoDe.get(Number(e.embudo_id));
    if (!emb) {
      omitir("etapa", Number(e.id), `embudo ${e.embudo_id} inexistente`);
      continue;
    }
    let slug = slugify(String(e.nombre));
    if (emb.etapas.some((x) => x.slug === slug)) slug = `${slug.slice(0, 34)}-${e.id}`;
    const won = e.cierre === "ganada";
    const lost = e.cierre === "perdida";
    const archivada = e.activa === 0;
    const rep = archivada ? undefined : emb.etapas.find((x) => !x.archivada && ((won && x.won) || (lost && x.lost)));
    const p: PlanEtapa = {
      baseId: Number(e.id),
      nombre: String(e.nombre),
      slug,
      posicion: Number(e.orden) * 1000,
      color: typeof e.color === "string" ? e.color : null,
      won: won && !rep,
      lost: lost && !rep,
      archivada,
      horas: Number(e.dias_estancada ?? 7) * 24,
      fusionadaEn: rep ? rep.baseId : null,
    };
    if (rep) avisos.push(`Etapa «${p.nombre}» (cierre ${e.cierre}): el Conectado admite una sola por embudo; sus oportunidades pasan a «${rep.nombre}» y la de origen queda en source_metadata.base_etapa.`);
    emb.etapas.push(p);
    etapaPlan.set(p.baseId, { ...p, embudoId: emb.baseId });
  }

  const etiqueta = new Map(T("etiqueta").map((e) => [Number(e.id), normalizarTag(String(e.nombre))]));
  const tagsDe = (tabla: string, col: string, id: number) => [
    ...new Set(T(tabla).filter((r) => Number(r[col]) === id).map((r) => etiqueta.get(Number(r.etiqueta_id))).filter((x): x is string => !!x)),
  ];

  // — Contactos —
  const cuenta = new Map(T("cuenta").map((c) => [Number(c.id), c]));
  const conOportunidad = new Set(T("oportunidad").filter((o) => !o.borrada).map((o) => Number(o.contacto_id)));
  const contactos: PlanContacto[] = [];
  for (const c of T("contacto")) {
    const id = Number(c.id);
    if (c.borrado && !conOportunidad.has(id)) {
      omitir("contacto", id, "borrado en el Base");
      continue;
    }
    if (c.borrado) avisos.push(`Contacto ${id} estaba borrado pero tiene oportunidades vivas: se importa.`);
    const tel = t(c.telefono);
    const telE164 = tel ? normalizePhoneBR(tel) : null;
    const mail = t(c.email)?.toLowerCase() ?? null;
    const mailOk = mail !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail);
    const custom: Record<string, unknown> = { ...parseExtra(c.extra) };
    const lineas: string[] = [];
    if (mail && !mailOk) lineas.push(`Email (no es válido): ${mail}`);
    if (tel && !telE164) lineas.push(`Teléfono (no se pudo normalizar): ${tel}`);
    if (t(c.cumple)) lineas.push(`Cumpleaños (sin año): ${c.cumple}`);
    if (t(c.origen)) {
      custom.origen = t(c.origen);
      lineas.push(`Origen: ${c.origen}`);
    }
    const ct = c.cuenta_id != null ? cuenta.get(Number(c.cuenta_id)) : undefined;
    if (ct) {
      custom.cuenta = ct.nombre;
      if (t(ct.cuit)) custom.cuit = t(ct.cuit);
      const partes = [`Cuenta: ${ct.nombre}`, t(ct.cuit) && `CUIT ${ct.cuit}`, t(ct.telefono) && `tel. ${ct.telefono}`, t(ct.email), t(ct.notas) && `notas: ${ct.notas}`].filter(Boolean);
      lineas.push(partes.join(" · "));
      for (const [k, v] of Object.entries(parseExtra(ct.extra))) lineas.push(`Cuenta · ${k}: ${v}`);
      if (extraCrudo(ct.extra)) lineas.push(`Cuenta · datos extra: ${extraCrudo(ct.extra)}`);
      if (ct.borrada) avisos.push(`Contacto ${id}: su cuenta estaba borrada en el Base; se anota igual.`);
    }
    if (t(c.notas)) lineas.push(`Notas: ${c.notas}`);
    for (const [k, v] of Object.entries(parseExtra(c.extra))) lineas.push(`${k}: ${v}`);
    if (extraCrudo(c.extra)) lineas.push(`Datos extra: ${extraCrudo(c.extra)}`);
    contactos.push({
      baseId: id,
      nombre: String(c.nombre).trim(),
      telefono: telE164,
      email: mailOk ? mail : null,
      nacimiento: t(c.nacimiento),
      tags: tagsDe("contacto_etiqueta", "contacto_id", id),
      creado: t(c.creado),
      cuentaId: ct ? Number(ct.id) : null,
      recomendadoPor: c.recomendado_por == null ? null : Number(c.recomendado_por),
      customFields: custom,
      nota: lineas.length ? `Importado del CRM Base (contacto n.º ${id}).\n${lineas.join("\n")}` : null,
    });
  }
  const contactoIds = new Set(contactos.map((c) => c.baseId));

  // — Oportunidades —
  const leads: PlanLead[] = [];
  for (const o of T("oportunidad")) {
    const id = Number(o.id);
    if (o.borrada) {
      omitir("oportunidad", id, "borrada en el Base");
      continue;
    }
    const et = etapaPlan.get(Number(o.etapa_id));
    if (!et || !contactoIds.has(Number(o.contacto_id))) {
      omitir("oportunidad", id, !et ? "etapa sin embudo" : "contacto no importado");
      continue;
    }
    const destino = et.fusionadaEn !== null ? etapaPlan.get(et.fusionadaEn)! : et;
    const moneda = typeof o.moneda === "string" && MONEDAS.has(o.moneda) ? o.moneda : null;
    if (!moneda) avisos.push(`Oportunidad ${id}: la moneda «${o.moneda}» no es un código ISO; queda en source_metadata.base_moneda.`);
    const estado = destino.won ? "won" : destino.lost ? "lost" : "open";
    const pasos = T("etapa_paso")
      .filter((p) => Number(p.oportunidad_id) === id)
      .map((p) => ({ etapa: etapaPlan.get(Number(p.etapa_id))?.nombre ?? `etapa ${p.etapa_id}`, desde: p.desde }));
    const crudo = extraCrudo(o.extra);
    leads.push({
      baseId: id,
      contactoId: Number(o.contacto_id),
      etapaId: destino.baseId,
      embudoId: destino.embudoId,
      titulo: String(o.titulo).trim(),
      estado,
      motivoPerdida: estado === "lost" ? (t(o.motivo_perdida) ?? "Sin motivo (importado del Base)") : null,
      monto: o.monto_centavos == null ? null : Number(o.monto_centavos),
      moneda,
      cerrada: estado === "open" ? null : (t(o.cerrada) ?? t(o.actualizada) ?? new Date().toISOString()),
      creada: t(o.creada),
      enEtapaDesde: t(o.en_etapa_desde),
      tags: tagsDe("oportunidad_etiqueta", "oportunidad_id", id),
      customFields: parseExtra(o.extra),
      meta: {
        base_actualizada: o.actualizada,
        ...(t(o.motivo_perdida) && estado !== "lost" ? { base_motivo_perdida: o.motivo_perdida } : {}),
        ...(t(o.cerrada) && estado === "open" ? { base_cerrada: o.cerrada } : {}),
        ...(pasos.length ? { base_etapas: pasos } : {}),
        ...(et.fusionadaEn !== null ? { base_etapa: et.nombre } : {}),
        ...(moneda ? {} : { base_moneda: o.moneda }),
        ...(crudo ? { base_extra: crudo } : {}),
      },
    });
  }
  const leadDe = new Map(leads.map((l) => [l.baseId, l]));

  // — Toques —
  const toques: PlanToque[] = [];
  for (const q of T("toque")) {
    const id = Number(q.id);
    if (!contactoIds.has(Number(q.contacto_id))) {
      omitir("toque", id, "contacto no importado");
      continue;
    }
    const lead = q.oportunidad_id != null && leadDe.has(Number(q.oportunidad_id)) ? Number(q.oportunidad_id) : null;
    const huerfano = q.oportunidad_id != null && lead === null ? `\n(La oportunidad ${q.oportunidad_id} del Base no se importó.)` : "";
    toques.push({
      baseId: id,
      contactoId: Number(q.contacto_id),
      leadId: lead,
      tipo: String(q.tipo),
      texto: `${String(q.texto).trim()}${huerfano}`,
      vence: t(q.vence),
      hora: t(q.hora),
      duracionMin: Number(q.duracion_min ?? 30),
      hecho: !!q.hecho,
      creado: t(q.creado),
    });
  }

  // — Presupuestos y recibos —
  const documentos: PlanDocumento[] = [];
  const documento = (tabla: PlanDocumento["tabla"], f: Fila, texto: () => { titular: string; cuerpo: string }) => {
    const lead = leadDe.get(Number(f.oportunidad_id));
    if (!lead) return void omitir(tabla, Number(f.id), "su oportunidad no se importó");
    documentos.push({ tabla, baseId: Number(f.id), contactoId: lead.contactoId, creado: t(f.creado), ...texto() });
  };
  for (const p of T("presupuesto")) {
    documento("presupuesto", p, () => {
      const items = T("presupuesto_item").filter((i) => i.presupuesto_id === p.id).sort((a, b) => Number(a.orden) - Number(b.orden));
      const bruto = items.reduce((s, i) => s + Math.round((Number(i.cantidad_milesimas) * Number(i.precio_centavos)) / 1000), 0);
      const total = Math.round((bruto * (10000 - Number(p.descuento_bp))) / 10000);
      return {
        titular: `Base p${p.id} · presupuesto N° ${p.numero}`,
        cuerpo: [
          `Presupuesto N° ${p.numero} del ${p.emitido}${p.vence ? `, vence ${p.vence}` : ""} (oportunidad n.º ${p.oportunidad_id} del Base).`,
          ...items.map((i) => `- ${Number(i.cantidad_milesimas) / 1000} × ${i.descripcion} a ${plata(Number(i.precio_centavos))}`),
          Number(p.descuento_bp) ? `Descuento: ${Number(p.descuento_bp) / 100} %` : null,
          `Total: ${plata(total)}`,
          t(p.notas) ? `Notas: ${p.notas}` : null,
        ].filter(Boolean).join("\n"),
      };
    });
  }
  for (const r of T("recibo")) {
    documento("recibo", r, () => ({
      titular: `Base r${r.id} · recibo N° ${r.numero}`,
      cuerpo: `Recibo N° ${r.numero} del ${r.fecha} por ${plata(Number(r.monto_centavos))}${r.medio ? ` (${r.medio})` : ""}: ${r.concepto}. Oportunidad n.º ${r.oportunidad_id} del Base.`,
    }));
  }

  return { embudos, contactos, leads, toques, documentos, omitidos, avisos };
}
