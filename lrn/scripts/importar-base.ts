/**
 * Importa una copia .sqlite del CRM Base de un cliente a UNA organización de su CRM Conectado.
 * Lo corre LRN. Guía: lrn/importar-base/GUIA.md · Campo por campo: lrn/importar-base/MAPEO.md.
 *
 *   npx tsx lrn/scripts/importar-base.ts <copia.sqlite> --org <slug|uuid> [--marca <marca.json>]
 *       [--salida <carpeta>] [--aplicar] [--pisar-marca]
 *
 * Sin --aplicar es un ensayo: hace todo dentro de una transacción y la deshace.
 * Con --aplicar va todo en UNA transacción: si se corta, no queda nada a medias.
 * Env (o .env.local/.env): SUPABASE_DB_URL; para subir el logo, además NEXT_PUBLIC_SUPABASE_URL y
 * SUPABASE_SERVICE_ROLE_KEY. Nunca se imprimen.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";
import pg from "pg";

import { validarTema, aObjeto, problemaDeLogo } from "@/lib/branding/tema/esquema";
import { classifyRisk, resolveStageWindow } from "@/lib/leads/risk-radar";
import { sinceDoBucket } from "@/lib/leads/risk-since";

import { type Base, type Fila, type Plan, type PlanToque, leerBase, planificar, recortar } from "./importar-base-plan";

export const SOURCE = "importar-base";

/**
 * Id fijo (UUID v5) del contacto que crea el importador. La anonimización vacía `source_metadata`,
 * teléfono y mail: el id es lo que queda para reconocerlo y no volver a cargarlo.
 */
function idDeContacto(org: string, ext: string): string {
  const espacio = Buffer.from("8c0f5b1e6a2d4f7e9b3a1d5c7e9f2a46", "hex");
  const h = createHash("sha1").update(espacio).update(`${org}:${SOURCE}:${ext}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  return h.toString("hex", 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

export interface Marca {
  negocio?: string;
  logo?: string;
  colores?: { primario?: string; acento?: string };
  palabras?: Record<string, string>;
  campos_extra?: Record<string, { clave: string; etiqueta: string; tipo: string }[]>;
  motivos_perdida?: string[];
}

/** Lo único que se usa de `pg.Client`: así el test puede cortar la conexión a mitad. */
export interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface Opciones {
  aplicar: boolean;
  pisarMarca?: boolean;
  marca?: Marca;
  carpetaMarca?: string;
  /** Sube el logo al bucket `brand-logos`. Sin esto, el logo se informa como no subido. */
  subirLogo?: (ruta: string, bytes: Uint8Array, tipo: string) => Promise<void>;
  ahora?: Date;
}

type Estado = "importados" | "existentes" | "rechazados";
export interface Cuenta { origen: number; importados: number; existentes: number; rechazados: number; motivos: Record<string, number> }
export interface Resultado {
  aplicado: boolean;
  entidades: Record<string, Cuenta>;
  bloqueos: string[];
  marca: string[];
  avisos: string[];
  /** Filas del Base que no entraron (de `ajuste` solo la clave: ahí viven las contraseñas). */
  noImportado: { tabla: string; motivo: string; fila: Fila }[];
}

/** Una marca por fila del Base. Si al final sobra o falta una, la importación termina en error. */
const ANONIMIZADO = "en el Conectado está anonimizado: no se le vuelven a cargar datos";

/** Filas del Base que hablan de alguien anonimizado en el Conectado: al informe va solo su id. */
function filasDeAnonimizados(base: Base, marcas: Map<Fila, { motivo?: string }>): (tabla: string, f: Fila) => boolean {
  const T = (n: string) => base.tablas[n] ?? [];
  const ids = (filas: Fila[]) => new Set(filas.map((f) => f.id));
  const personas = T("contacto").filter((c) => marcas.get(c)?.motivo === ANONIMIZADO);
  const contactos = ids(personas);
  const cuentas = new Set(personas.map((c) => c.cuenta_id).filter((x) => x != null));
  const oportunidades = ids(T("oportunidad").filter((o) => contactos.has(o.contacto_id ?? null)));
  const presupuestos = ids(T("presupuesto").filter((p) => oportunidades.has(p.oportunidad_id ?? null)));
  return (tabla, f) =>
    (tabla === "contacto" && contactos.has(f.id)) ||
    (tabla === "cuenta" && f.id != null && cuentas.has(f.id)) ||
    (f.contacto_id != null && contactos.has(f.contacto_id)) ||
    (f.oportunidad_id != null && oportunidades.has(f.oportunidad_id)) ||
    (f.presupuesto_id != null && presupuestos.has(f.presupuesto_id));
}

function libro(base: Base) {
  const marcas = new Map<Fila, { estado: Estado; motivo?: string }>();
  const indice = new Map<string, Fila>();
  for (const [tabla, filas] of Object.entries(base.tablas)) for (const f of filas) if (f.id != null) indice.set(`${tabla}:${f.id}`, f);
  const fila = (tabla: string, ref: number | Fila): Fila => {
    const f = typeof ref === "number" ? indice.get(`${tabla}:${ref}`) : ref;
    if (!f) throw new Error(`conteo: no existe ${tabla} ${String(ref)}`);
    return f;
  };
  return {
    anotar(tabla: string, ref: number | Fila, estado: Estado, motivo?: string) {
      const f = fila(tabla, ref);
      if (marcas.has(f)) throw new Error(`conteo: ${tabla} ${f.id ?? ""} se contó dos veces`);
      marcas.set(f, { estado, motivo });
    },
    cerrar(res: Resultado) {
      const reservada = filasDeAnonimizados(base, marcas);
      for (const [tabla, filas] of Object.entries(base.tablas)) {
        const c: Cuenta = { origen: filas.length, importados: 0, existentes: 0, rechazados: 0, motivos: {} };
        for (const f of filas) {
          const m = marcas.get(f);
          if (!m) continue;
          c[m.estado]++;
          if (m.estado !== "rechazados") continue;
          c.motivos[m.motivo!] = (c.motivos[m.motivo!] ?? 0) + 1;
          res.noImportado.push({ tabla, motivo: m.motivo!, fila: tabla === "ajuste" ? { clave: f.clave ?? null } : reservada(tabla, f) ? { id: f.id ?? null } : f });
        }
        if (c.origen !== c.importados + c.existentes + c.rechazados)
          throw new Error(`conteo: ${tabla} no cierra (${c.origen} en el Base, ${c.importados} importados, ${c.existentes} ya existentes, ${c.rechazados} rechazados)`);
        if (c.origen) res.entidades[tabla] = c;
      }
    },
  };
}

export async function importar(db: Db, orgRef: string, base: Base, op: Opciones): Promise<Resultado> {
  await db.query("begin");
  try {
    const res = await dentro(db, orgRef, base, op);
    await db.query(op.aplicar ? "commit" : "rollback");
    return res;
  } catch (e) {
    await db.query("rollback").catch(() => {}); // con la conexión caída, Postgres deshace solo
    throw e;
  }
}

async function dentro(db: Db, orgRef: string, base: Base, op: Opciones): Promise<Resultado> {
  const ahora = op.ahora ?? new Date();
  const plan: Plan = planificar(base);
  const res: Resultado = { aplicado: op.aplicar, entidades: {}, bloqueos: [], marca: [], avisos: [...plan.avisos], noImportado: [] };
  const conteo = libro(base);
  const T = (n: string) => base.tablas[n] ?? [];
  for (const o of plan.omitidos) conteo.anotar(o.tabla, o.id, "rechazados", o.motivo);

  const q = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as R[];
  const uno = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await q<R>(sql, params))[0];
  const crear = async (tabla: string, fila: Record<string, unknown>): Promise<string> => {
    const cols = Object.keys(fila).filter((c) => fila[c] !== undefined);
    const r = await uno<{ id: string }>(
      `insert into public.${tabla} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
      cols.map((c) => fila[c]),
    );
    return r!.id;
  };

  const esUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgRef);
  const orgRow = await uno<{ id: string; timezone: string | null; settings: Record<string, unknown> | null }>(
    `select id, timezone, settings from public.organizations where ${esUuid ? "id" : "slug"} = $1`,
    [orgRef],
  );
  if (!orgRow) throw new Error(`No existe la organización «${orgRef}»`);
  const org = orgRow.id;
  const zona = orgRow.timezone || "America/Argentina/Buenos_Aires";
  // Dos corridas a la vez sobre la misma organización: la segunda espera.
  await q("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`${SOURCE}:${org}`]);

  // — Lo que podría reaccionar a los datos nuevos (ver MAPEO.md § Efectos secundarios) —
  const bloqueo = async (sql: string, que: string) => {
    const filas = await q<{ name: string }>(sql, [org]);
    if (filas.length) res.bloqueos.push(`${que}: ${filas.map((f) => `«${f.name}»`).join(", ")}`);
  };
  await bloqueo("select name from public.automation_rules where organization_id = $1 and is_active", "Automatizaciones prendidas");
  await bloqueo("select name from public.followup_flow_pointers where organization_id = $1 and status = 'active'", "Flujos de seguimiento activos");
  await bloqueo("select name from public.campaigns where organization_id = $1 and status in ('confirmada', 'enviando')", "Campañas sin terminar");
  const crm = (orgRow.settings?.crm ?? {}) as Record<string, unknown>;
  if (crm.cliente_pela_agenda === true && T("toque").some((x) => x.hora != null))
    res.bloqueos.push("La regla «cliente por la agenda» está prendida y el Base trae turnos");
  // Antes de escribir una sola fila (o subir el logo). El ensayo sigue y los lista en el informe.
  if (op.aplicar && res.bloqueos.length)
    throw new Error(`No se importó nada. Apagá esto en la organización y volvé a correr:\n- ${res.bloqueos.join("\n- ")}`);

  // — Embudos y etapas —
  const marcaMotivos = op.marca?.motivos_perdida ?? [];
  const tipoDeCampo: Record<string, string> = { texto: "text", numero: "number", fecha: "date" };
  const campos = (op.marca?.campos_extra?.oportunidad ?? []).map((c) => ({ key: c.clave, label: c.etiqueta, type: tipoDeCampo[c.tipo] ?? "text" }));
  const palabra = op.marca?.palabras?.oportunidad ?? "Oportunidad";
  const contacto = op.marca?.palabras?.contacto ?? "Contacto";
  const vocabulary = { lead: contacto, lead_plural: `${contacto}s`, deal: palabra, deal_plural: `${palabra}es`, won: "Ganada", lost: "Perdida", stage: "Etapa", stage_plural: "Etapas" };
  let hayDefault = !!(await uno("select 1 as x from public.crm_pipelines where organization_id = $1 and is_default", [org]));
  const embudoId = new Map<number, string>();
  const etapaId = new Map<number, string>();
  const etapaHoras = new Map<number, number>();
  for (const e of plan.embudos) {
    const motivos = [...new Set([...plan.leads.filter((l) => l.embudoId === e.baseId && l.motivoPerdida).map((l) => l.motivoPerdida!), ...marcaMotivos])];
    const ya = await uno<{ id: string; settings: Record<string, unknown> | null }>(
      "select id, settings from public.crm_pipelines where organization_id = $1 and slug = $2",
      [org, e.slug],
    );
    let id: string;
    if (ya) {
      id = ya.id;
      const tenia = (ya.settings?.lost_reasons ?? []) as string[];
      // Solo si falta un motivo: la segunda corrida no toca nada.
      if (motivos.some((x) => !tenia.includes(x)))
        await q("update public.crm_pipelines set settings = $3 where id = $1 and organization_id = $2", [
          id, org, { ...(ya.settings ?? {}), lost_reasons: [...new Set([...tenia, ...motivos])] },
        ]);
    } else {
      const porDefecto = !hayDefault && !e.archivado;
      id = await crear("crm_pipelines", {
        organization_id: org, name: e.nombre, slug: e.slug, position: e.posicion, is_archived: e.archivado, is_default: porDefecto, vocabulary,
        settings: { importado_por: SOURCE, fields: campos, canonical_tags: [], lost_reasons: motivos, identity_resolution: { fields_in_priority_order: ["cpf", "phone_e164", "email"] } },
      });
      hayDefault ||= porDefecto;
    }
    conteo.anotar("embudo", e.baseId, ya ? "existentes" : "importados");
    embudoId.set(e.baseId, id);
    for (const s of e.etapas) {
      etapaHoras.set(s.baseId, s.horas);
      if (s.fusionadaEn !== null) {
        etapaId.set(s.baseId, etapaId.get(s.fusionadaEn)!);
        const usada = T("oportunidad").some((o) => o.etapa_id === s.baseId && !o.borrada);
        conteo.anotar("etapa", s.baseId, usada ? (ya ? "existentes" : "importados") : "rechazados", "segunda etapa de cierre sin oportunidades: el Conectado admite una sola");
        continue;
      }
      const ex = await uno<{ id: string; is_won: boolean; is_lost: boolean }>("select id, is_won, is_lost from public.crm_stages where organization_id = $1 and pipeline_id = $2 and slug = $3", [org, id, s.slug]);
      if (ex && (ex.is_won !== s.won || ex.is_lost !== s.lost))
        throw new Error(`La etapa «${s.nombre}» del embudo «${e.nombre}» ya existe en el Conectado con otro tipo de cierre: no se importó nada. Dejala como en el Base y volvé a correr.`);
      etapaId.set(
        s.baseId,
        ex?.id ??
          (await crear("crm_stages", {
            organization_id: org, pipeline_id: id, name: s.nombre, slug: s.slug, position: s.posicion, color: s.color,
            is_won: s.won, is_lost: s.lost, is_archived: s.archivada, expected_duration_hours: s.horas,
          })),
      );
      conteo.anotar("etapa", s.baseId, ex ? "existentes" : "importados");
    }
  }

  // — Contactos —
  const contactoId = new Map<number, string>();
  const estadoContacto = new Map<number, Estado>();
  /** `last_activity_at` de antes de importar: se restaura al final. */
  const actividadPrevia = new Map<string, unknown>();
  const planContactos: Plan["contactos"] = [];

  /** Nota del contacto (lead_notes). Se reconoce por el titular. */
  const nota = async (cid: string, titular: string, cuerpo: string, creada: string | null): Promise<Estado> => {
    const ex = await uno("select id from public.lead_notes where organization_id = $1 and contact_id = $2 and headline = $3", [org, cid, titular]);
    if (ex) return "existentes";
    await crear("lead_notes", { organization_id: org, contact_id: cid, headline: titular, body: cuerpo, created_at: creada ?? undefined });
    return "importados";
  };

  type Hallado = { id: string; phone_number: string | null; is_anonymized: boolean; is_merged_into: string | null; last_activity_at: unknown; source: string; ext: string | null };
  const SEL = "select id, phone_number, is_anonymized, is_merged_into, last_activity_at::text as last_activity_at, source, source_metadata->>'id_externo' as ext from public.contacts where organization_id = $1 and";
  for (const c of plan.contactos) {
    const ext = `c${c.baseId}`;
    const idFijo = idDeContacto(org, ext);
    let ex = await uno<Hallado>(`${SEL} ((source = $2 and source_metadata->>'id_externo' = $3) or id = $4) order by created_at limit 1`, [org, SOURCE, ext, idFijo]);
    // El id sale del número de ficha: la ficha 1 de OTRO Base caería sobre la persona 1 del primero.
    if (ex?.id === idFijo && c.creado) {
      const otra = await uno("select 1 as x from public.contacts where organization_id = $1 and id = $2 and created_at <> $3::timestamptz", [org, idFijo, c.creado]);
      if (otra)
        throw new Error("Esta organización ya tiene importado OTRO CRM Base: no se importó nada. Cada Base va a su propia organización.");
    }
    // Ya existía (se reutilizó) y después se anonimizó: quedan las notas y las oportunidades
    // que dejó el importador, que la anonimización no desvincula. No guardan nada nuevo.
    ex ??= await uno<Hallado>(
      `${SEL} is_anonymized and (id in (select contact_id from public.lead_notes where organization_id = $1 and headline like $2)
        or id in (select contact_id from public.crm_leads where organization_id = $1 and source = $3 and external_id = any($4))) limit 1`,
      [org, `Base ${ext} · %`, SOURCE, plan.leads.filter((l) => l.contactoId === c.baseId).map((l) => `o${l.baseId}`)],
    );
    // Fusionado a mano después de importar: seguimos al que quedó.
    if (ex?.is_merged_into) ex = await uno<Hallado>(`${SEL} id = $2`, [org, ex.is_merged_into]);
    // Dos fichas del Base son dos personas aunque compartan el fijo del local o el mail: nunca se unen.
    // El Conectado no admite el dato repetido, así que la segunda entra sin él y queda en su nota.
    const yaEnElBase = new Set(contactoId.values());
    let { telefono, email } = c;
    const repetidos: string[] = [];
    if (!ex && telefono) {
      const h = await uno<Hallado>(`${SEL} phone_number = $2 and is_merged_into is null`, [org, telefono]);
      if (h && (h.source === SOURCE || yaEnElBase.has(h.id))) {
        repetidos.push(`teléfono ${telefono}`);
        telefono = null;
      } else ex = h;
    }
    if (!ex && email) {
      const h = await uno<Hallado>(`${SEL} email_normalized = $2 and is_merged_into is null`, [org, email]);
      // Mismo mail y otro teléfono: no alcanza para decir que es la misma persona.
      if (h && (h.source === SOURCE || yaEnElBase.has(h.id) || (c.telefono && h.phone_number && h.phone_number !== c.telefono))) {
        repetidos.push(`email ${email}`);
        email = null;
      } else ex = h;
    }
    if (ex?.is_anonymized) {
      conteo.anotar("contacto", c.baseId, "rechazados", ANONIMIZADO);
      estadoContacto.set(c.baseId, "rechazados");
      continue;
    }
    planContactos.push(c);
    const estado: Estado = ex ? "existentes" : "importados";
    const id =
      ex?.id ??
      (await crear("contacts", {
        id: idFijo, organization_id: org, name: c.nombre, phone_number: telefono, email, birthdate: c.nacimiento, tags: c.tags,
        custom_fields: c.customFields, source: SOURCE, source_metadata: { via: SOURCE, id_externo: ext }, created_at: c.creado ?? undefined,
        // Posterga el cron que pide la foto de perfil a WhatsApp para todos los contactos nuevos a la vez.
        avatar_updated_at: ahora.toISOString(),
      }));
    contactoId.set(c.baseId, id);
    estadoContacto.set(c.baseId, estado);
    conteo.anotar("contacto", c.baseId, estado);
    if (ex && !actividadPrevia.has(id)) actividadPrevia.set(id, ex.last_activity_at);
    if (!ex) actividadPrevia.set(id, null);

    // Ya estaba cargado por otro camino: no se pisa; lo del Base va a una nota.
    if (ex && !(ex.source === SOURCE && ex.ext === ext)) {
      const datos = [`En el CRM Base se llamaba «${c.nombre}»`, c.email, c.telefono, c.nacimiento && `nacimiento ${c.nacimiento}`, c.tags.length ? `etiquetas: ${c.tags.join(", ")}` : null,
        c.recomendadoPor !== null && `lo recomendó «${plan.contactos.find((o) => o.baseId === c.recomendadoPor)?.nombre ?? `contacto ${c.recomendadoPor} del Base`}»`];
      if ((await nota(id, `Base ${ext} · contacto ya existente`, datos.filter(Boolean).join(" · "), c.creado)) === "importados")
        res.avisos.push(`Contacto ${c.baseId}: ya existía por teléfono o email; se reutiliza sin pisarlo y lo del Base va a una nota.`);
    }
    if (!ex && repetidos.length) {
      await nota(id, `Base ${ext} · dato repetido`, `Lo comparte con otro contacto: ${repetidos.join(" · ")}`, c.creado);
      res.avisos.push(`Contacto ${c.baseId}: comparte ${repetidos.join(" y ")} con otro contacto; entra aparte y el dato queda en su nota.`);
    }
    if (c.nota) await nota(id, `Base ${ext} · datos del CRM Base`, c.nota, c.creado);
  }

  // Recomendado por: segunda pasada, solo sobre contactos que creó el importador y que no tengan uno.
  for (const c of planContactos) {
    if (c.recomendadoPor === null) continue;
    const de = contactoId.get(c.recomendadoPor);
    const a = contactoId.get(c.baseId)!;
    if (!de || de === a) {
      res.avisos.push(`Contacto ${c.baseId}: quien lo recomendó (contacto ${c.recomendadoPor}) no se importó; el dato no tiene dónde quedar.`);
      continue;
    }
    await q(
      "update public.contacts set referred_by_contact_id = $3 where id = $1 and organization_id = $2 and source = $4 and referred_by_contact_id is null",
      [a, org, de, SOURCE],
    );
  }

  // Cuentas: no existen en el Conectado; viven en la ficha y la nota de cada contacto.
  for (const cta of T("cuenta")) {
    const suyos = planContactos.filter((c) => c.cuentaId === cta.id).map((c) => estadoContacto.get(c.baseId));
    if (!suyos.length) conteo.anotar("cuenta", cta, "rechazados", "sin contactos importados: el Conectado no tiene cuentas");
    else conteo.anotar("cuenta", cta, suyos.includes("importados") ? "importados" : "existentes");
  }

  // — Oportunidades —
  const leadId = new Map<number, string>();
  const estadoLead = new Map<number, Estado>();
  const posicion = new Map<number, number>();
  const nuevos: { id: string; etapaId: number; creada: string | null; abierto: boolean }[] = [];
  for (const l of plan.leads) {
    const cid = contactoId.get(l.contactoId);
    if (!cid) {
      conteo.anotar("oportunidad", l.baseId, "rechazados", "contacto no importado");
      continue;
    }
    const ext = `o${l.baseId}`;
    const ex = await uno<{ id: string }>("select id from public.crm_leads where organization_id = $1 and source = $2 and external_id = $3", [org, SOURCE, ext]);
    const estado: Estado = ex ? "existentes" : "importados";
    estadoLead.set(l.baseId, estado);
    conteo.anotar("oportunidad", l.baseId, estado);
    if (ex) {
      leadId.set(l.baseId, ex.id);
      continue;
    }
    const pos = (posicion.get(l.etapaId) ?? 0) + 1000;
    posicion.set(l.etapaId, pos);
    const id = await crear("crm_leads", {
      organization_id: org, pipeline_id: embudoId.get(l.embudoId), stage_id: etapaId.get(l.etapaId), contact_id: cid,
      title: l.titulo, status: l.estado, lost_reason: l.motivoPerdida, value_cents: l.monto, currency: l.moneda, closed_at: l.cerrada,
      source: SOURCE, external_id: ext, source_metadata: { via: SOURCE, id_externo: ext, ...l.meta }, custom_fields: l.customFields,
      tags: l.tags, position_in_stage: pos, stage_changed_at: l.enEtapaDesde ?? undefined, created_at: l.creada ?? undefined,
    });
    leadId.set(l.baseId, id);
    nuevos.push({ id, etapaId: l.etapaId, creada: l.creada, abierto: l.estado === "open" });
    // Pedido de reseña: nace ya «omitido» para que el cron no le escriba a nadie por una venta vieja.
    if (l.estado === "won")
      await q(
        "insert into public.review_requests (organization_id, lead_id, contact_id, due_at, status, error) values ($1, $2, $3, $4, 'omitido', 'importado del CRM Base') on conflict (lead_id) do nothing",
        [org, id, cid, l.cerrada],
      );
  }

  // — Toques: historial, tareas y turnos —
  const local = async (fecha: string, hora: string) =>
    (await uno<{ t: Date }>("select ($1::timestamp at time zone $2) as t", [`${fecha} ${hora}`, zona]))!.t;
  const toque = async (x: PlanToque): Promise<Estado | null> => {
    const cid = contactoId.get(x.contactoId);
    if (!cid) return null;
    const lid = x.leadId === null ? null : (leadId.get(x.leadId) ?? null);
    const marcador = `base:t${x.baseId}`;
    if (x.tipo !== "tarea") {
      const titular = `Base t${x.baseId} · ${x.tipo} · ${recortar(x.texto, 60)}`;
      const estado = await nota(cid, titular, `${x.tipo}: ${x.texto}`, x.creado);
      // Lo que cuelga de una oportunidad se ve además en la línea de tiempo (ficha y negocio).
      if (estado === "importados" && lid)
        await crear("crm_lead_activities", {
          organization_id: org, lead_id: lid, contact_id: cid, type: "note", source_module: SOURCE, actor_kind: "user",
          reason: recortar(`${x.tipo}: ${x.texto}`, 500), payload: { base_toque: x.baseId, tipo: x.tipo, texto: x.texto },
          performed_at: x.creado ?? undefined,
        });
      return estado;
    }
    // Un turno que fue tarea en una corrida no vuelve a entrar como turno (ni al revés).
    const ya =
      (await uno("select id from public.crm_tasks where organization_id = $1 and description = $2", [org, marcador])) ??
      (await uno("select id from public.calendar_appointments where organization_id = $1 and notes = $2", [org, marcador]));
    if (ya) return "existentes";
    if (x.hora) {
      const inicio = await local(x.vence!, x.hora);
      if (x.hecho || inicio > ahora) {
        await crear("calendar_appointments", {
          organization_id: org, contact_id: cid, title: recortar(x.texto, 200), notes: marcador, time_zone: zona,
          starts_at: inicio, ends_at: new Date(inicio.getTime() + x.duracionMin * 60_000),
          status: x.hecho ? "completed" : "confirmed", source: "ui", created_by_kind: "system", created_at: x.creado ?? undefined,
        });
        return "importados";
      }
      res.avisos.push(`Turno ${x.baseId}: ya pasó y no estaba marcado como hecho; entra como tarea pendiente (un turno pasado pediría confirmar asistencia).`);
    }
    await crear("crm_tasks", {
      organization_id: org, title: recortar(x.hora ? `Turno ${x.hora} · ${x.texto}` : x.texto, 200), description: marcador,
      due_date: await local(x.vence!, x.hora ?? "12:00"), status: x.hecho ? "done" : "pending",
      contact_id: cid, lead_id: lid, created_at: x.creado ?? undefined,
    });
    return "importados";
  };
  for (const x of plan.toques) {
    const estado = await toque(x);
    conteo.anotar("toque", x.baseId, estado ?? "rechazados", "contacto no importado");
  }

  // — Presupuestos y recibos —
  const estadoPresupuesto = new Map<number, Estado>();
  for (const d of plan.documentos) {
    const cid = contactoId.get(d.contactoId);
    const estado = cid ? await nota(cid, d.titular, d.cuerpo, d.creado) : "rechazados";
    if (d.tabla === "presupuesto") estadoPresupuesto.set(d.baseId, estado);
    conteo.anotar(d.tabla, d.baseId, estado, "contacto no importado");
  }
  for (const i of T("presupuesto_item"))
    conteo.anotar("presupuesto_item", i, estadoPresupuesto.get(Number(i.presupuesto_id)) ?? "rechazados", "su presupuesto no se importó");
  for (const p of T("etapa_paso"))
    conteo.anotar("etapa_paso", p, estadoLead.get(Number(p.oportunidad_id)) ?? "rechazados", "su oportunidad no se importó");

  // — Respuestas rápidas —
  for (const r of T("respuesta")) {
    const ex = await uno("select id from public.message_templates where organization_id = $1 and title = $2 and body = $3", [org, r.titulo, r.texto]);
    if (!ex) await crear("message_templates", { organization_id: org, title: r.titulo, body: r.texto });
    conteo.anotar("respuesta", r, ex ? "existentes" : "importados");
  }

  // — Etiquetas —
  const relaciones = [
    ["contacto_etiqueta", "contacto_id", estadoContacto],
    ["oportunidad_etiqueta", "oportunidad_id", estadoLead],
  ] as const;
  const usos = new Map<unknown, Estado[]>();
  for (const [tabla, col, estados] of relaciones)
    for (const r of T(tabla)) {
      const estado = estados.get(Number(r[col])) ?? "rechazados";
      conteo.anotar(tabla, r, estado, "su contacto u oportunidad no se importó");
      if (estado !== "rechazados") usos.set(r.etiqueta_id, [...(usos.get(r.etiqueta_id) ?? []), estado]);
    }
  for (const e of T("etiqueta")) {
    const u = usos.get(e.id);
    conteo.anotar("etiqueta", e, !u ? "rechazados" : u.includes("importados") ? "importados" : "existentes", "sin uso: en el Conectado las etiquetas viven en cada ficha");
  }
  if (T("etiqueta").length) res.avisos.push(`${T("etiqueta").length} etiqueta(s): se conserva el nombre (en minúsculas); el color no tiene lugar.`);

  // — Sin lugar —
  for (const r of T("lista")) conteo.anotar("lista", r, "rechazados", "no tiene lugar: listas guardadas");
  for (const r of T("regla")) conteo.anotar("regla", r, "rechazados", "no tiene lugar: se arma como automatización en el Conectado");
  for (const d of base.desconocido) res.avisos.push(`El Base trae ${d.que} (${d.cantidad}) que este importador no conoce: no tiene lugar, no se importa.`);
  for (const [tabla, filas] of Object.entries(base.tablas))
    if (base.desconocido.some((d) => d.que === `tabla ${tabla}`)) for (const f of filas) conteo.anotar(tabla, f, "rechazados", "tabla desconocida");

  await marcaYTema(q, org, orgRow.settings ?? {}, base, op, res, conteo);

  // — Que nada reaccione después —
  // La historia vieja no cuenta como actividad: si no, las recetas de «sin novedad» le escribirían a gente del Base.
  for (const [id, previa] of actividadPrevia)
    await q("update public.contacts set last_activity_at = $3 where id = $1 and organization_id = $2 and last_activity_at is distinct from $3", [id, org, previa]);
  for (const n of nuevos) {
    await q("update public.crm_leads set last_activity_at = null where id = $1 and organization_id = $2", [n.id, org]);
    if (!n.abierto) continue;
    // Foto inicial del radar de riesgo: sin ella, cada oportunidad vieja «se enfría» hoy y genera una propuesta.
    const window = resolveStageWindow({ expected_duration_hours: etapaHoras.get(n.etapaId) });
    const desde = n.creada ? new Date(n.creada) : ahora;
    const { bucket } = classifyRisk({ lastActivityAt: desde, now: ahora, inFlight: false, window });
    await q(
      "insert into public.crm_lead_risk_states (lead_id, organization_id, bucket, since, cold_hours) values ($1, $2, $3, least($4::timestamptz, now()), $5) on conflict (lead_id) do nothing",
      [n.id, org, bucket, sinceDoBucket(bucket, desde, window), window.coldHours],
    );
  }

  conteo.cerrar(res);
  return res;
}

/** Marca y tema de ESTA organización (`settings.branding`). Solo llena lo vacío, salvo --pisar-marca. */
async function marcaYTema(
  q: (sql: string, params?: unknown[]) => Promise<unknown[]>,
  org: string,
  settings: Record<string, unknown>,
  base: Base,
  op: Opciones,
  res: Resultado,
  conteo: ReturnType<typeof libro>,
): Promise<void> {
  const m = op.marca ?? {};
  const actual = { ...((settings.branding ?? {}) as Record<string, unknown>) };
  const nuevo = { ...actual };
  const poner = (clave: string, valor: unknown) => {
    if (!valor) return false;
    if (actual[clave] && !op.pisarMarca) {
      res.marca.push(`${clave}: ya estaba cargado, no se toca (usá --pisar-marca para reemplazarlo)`);
      return false;
    }
    nuevo[clave] = valor;
    res.marca.push(`${clave}: se carga`);
    return true;
  };

  let tema: Record<string, unknown> | null = null;
  let logoDelTema: string | null = null;
  for (const a of base.tablas.ajuste ?? []) {
    if (a.clave !== "apariencia") {
      conteo.anotar("ajuste", a, "rechazados", "configuración de la app de escritorio (incluye la contraseña)");
      continue;
    }
    const v = validarTema(a.valor);
    if (!v.ok) {
      conteo.anotar("ajuste", a, "rechazados", `tema inválido: ${v.problemas.join("; ")}`);
      continue;
    }
    tema = aObjeto(v.tema);
    const logo = (JSON.parse(String(a.valor)) as { logo?: unknown }).logo;
    if (typeof logo === "string" && !problemaDeLogo(logo)) logoDelTema = logo;
    conteo.anotar("ajuste", a, poner("tema", tema) ? "importados" : "existentes");
  }

  poner("app_name", m.negocio?.trim());
  const acento = ((tema?.colores as { acento?: string } | undefined)?.acento ?? m.colores?.acento)?.toLowerCase();
  if (acento && /^#[0-9a-f]{6}$/.test(acento)) poner("accent_hex", acento);

  // Logo: el que la persona eligió en el tema gana sobre el de marca.json.
  const archivo = m.logo && op.carpetaMarca ? path.join(op.carpetaMarca, path.basename(m.logo)) : null;
  const bytes = logoDelTema
    ? new Uint8Array(Buffer.from(logoDelTema.split(",")[1]!, "base64"))
    : archivo && fs.existsSync(archivo)
      ? new Uint8Array(fs.readFileSync(archivo))
      : null;
  if (!bytes) {
    if (m.logo) res.marca.push(`logo «${m.logo}»: no se encontró junto a marca.json`);
  } else if (!actual.logo_path || op.pisarMarca) {
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!png && !jpg) res.marca.push("logo: el Conectado solo acepta PNG o JPG; subilo a mano en Configuración → Marca");
    else if (bytes.length > 512 * 1024) res.marca.push("logo: pesa más de 512 KB; subilo a mano en Configuración → Marca");
    else if (!op.subirLogo) res.marca.push("logo: NO se subió (faltan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY)");
    else {
      const ruta = `${org}/${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
      // En el ensayo no se sube nada. Si la transacción falla después, el archivo queda suelto e inofensivo.
      if (op.aplicar) await op.subirLogo(ruta, bytes, png ? "image/png" : "image/jpeg");
      poner("logo_path", ruta);
    }
  }

  if (m.campos_extra?.contacto?.length || m.campos_extra?.cuenta?.length)
    res.marca.push("definición de campos propios de contacto y cuenta: no tiene lugar (los valores sí se importan)");
  if (JSON.stringify(nuevo) !== JSON.stringify(actual))
    await q("update public.organizations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{branding}', $2::jsonb) where id = $1", [org, JSON.stringify(nuevo)]);
}

// ───────────────────────────── Informe y CLI ─────────────────────────────

export function informe(r: Resultado): string {
  return [
    `# Importación del CRM Base — ${r.aplicado ? "REAL" : "ENSAYO (no se escribió nada)"}`,
    "",
    `| Entidad | En el Base | ${r.aplicado ? "Importados" : "Se importarían"} | Ya existentes | Rechazados |`,
    "|---|---|---|---|---|",
    ...Object.entries(r.entidades).map(([k, c]) => `| ${k} | ${c.origen} | ${c.importados} | ${c.existentes} | ${c.rechazados} |`),
    "",
    "## Rechazados, con motivo",
    ...(r.noImportado.length
      ? Object.entries(r.entidades).flatMap(([k, c]) => Object.entries(c.motivos).map(([m, n]) => `- ${n} × ${k}: ${m}`))
      : ["- nada"]),
    "",
    "## Marca y tema",
    ...(r.marca.length ? r.marca.map((x) => `- ${x}`) : ["- nada para cargar"]),
    "",
    "## Avisos",
    ...(r.avisos.length ? r.avisos.map((x) => `- ${x}`) : ["- ninguno"]),
    ...(r.bloqueos.length ? ["", "## OJO: con --aplicar se va a negar hasta que apagues esto", ...r.bloqueos.map((x) => `- ${x}`)] : []),
  ].join("\n");
}

function argumentos(argv: string[]) {
  const a = { base: "", org: "", marca: "", salida: "", aplicar: false, pisarMarca: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]!;
    if (x === "--aplicar") a.aplicar = true;
    else if (x === "--pisar-marca") a.pisarMarca = true;
    else if (x === "--org" || x === "--marca" || x === "--salida") a[x.slice(2) as "org" | "marca" | "salida"] = argv[++i] ?? "";
    else if (!x.startsWith("--") && !a.base) a.base = x;
    else throw new Error(`Opción desconocida: ${x}`);
  }
  if (!a.base || !a.org) throw new Error("Uso: importar-base.ts <copia.sqlite> --org <slug|uuid> [--marca marca.json] [--salida carpeta] [--aplicar] [--pisar-marca]");
  return a;
}

function cargarEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...process.env };
  for (const file of [".env.local", ".env"]) {
    const p = path.join(process.cwd(), file);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !out[m[1]!]) out[m[1]!] = (m[2] ?? "").replace(/^["'](.*)["']$/, "$1");
    }
  }
  return out;
}

async function main(): Promise<void> {
  const a = argumentos(process.argv.slice(2));
  const env = cargarEnv();
  if (!env.SUPABASE_DB_URL) throw new Error("Falta SUPABASE_DB_URL (la conexión directa a la base del Conectado)");
  const base = leerBase(a.base);
  // Antes de escribir en la base: si acá no se puede guardar el informe, mejor enterarse ahora.
  if (a.salida) {
    fs.mkdirSync(a.salida, { recursive: true });
    const prueba = path.join(a.salida, ".prueba");
    fs.writeFileSync(prueba, "");
    fs.rmSync(prueba);
  }
  const marca = a.marca ? (JSON.parse(fs.readFileSync(a.marca, "utf8")) as Marca) : undefined;

  const supabase =
    env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
      ? createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } })
      : null;
  const db = new pg.Client({ connectionString: env.SUPABASE_DB_URL });
  db.on("error", () => {}); // el corte se informa por la consulta que falla
  await db.connect();
  try {
    const r = await importar(db, a.org, base, {
      aplicar: a.aplicar,
      pisarMarca: a.pisarMarca,
      marca,
      carpetaMarca: a.marca ? path.dirname(a.marca) : undefined,
      subirLogo: supabase
        ? async (ruta, bytes, contentType) => {
            const up = await supabase.storage.from("brand-logos").upload(ruta, bytes, { contentType, upsert: false });
            if (up.error) throw new Error(`logo: ${up.error.message}`);
          }
        : undefined,
    });
    const texto = informe(r);
    process.stdout.write(`${texto}\n`);
    if (a.salida) {
      const sello = a.aplicar ? "real" : "ensayo";
      try {
        fs.writeFileSync(path.join(a.salida, `informe-${sello}.md`), texto);
        fs.writeFileSync(path.join(a.salida, `no-importado-${sello}.json`), JSON.stringify(r.noImportado, null, 2));
      } catch (e) {
        throw new Error(`${a.aplicar ? "Los datos SÍ quedaron importados, pero " : ""}no se pudo guardar el informe: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    await db.end().catch(() => {});
  }
}

if (process.argv[1]?.endsWith("importar-base.ts")) {
  main().catch((e) => {
    console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
