/**
 * Importador contra Postgres real (Supabase local + baseline.sql). Datos ficticios.
 * Env: IMPORTAR_DB_URL, IMPORTAR_SUPABASE_URL, IMPORTAR_SERVICE_ROLE_KEY.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { observaTravessias } from "@/lib/leads/risk-worker";

import { crearFixture } from "../scripts/fixture-base";
import { type Db, type Opciones, importar } from "../scripts/importar-base";
import { type Base, leerBase } from "../scripts/importar-base-plan";

const URL_DB = process.env.IMPORTAR_DB_URL!;
const TABLAS = [
  "crm_pipelines", "crm_stages", "contacts", "crm_leads", "crm_lead_activities", "lead_notes", "crm_tasks",
  "calendar_appointments", "message_templates", "review_requests", "crm_lead_risk_states", "crm_lead_reactivations",
  "event_log", "job_queue", "conversations", "messages", "cron_jobs", "followup_enrollments", "automation_rule_runs", "agent_inbox_items",
];
/** Nada de esto puede moverse por importar: es lo que manda mensajes, corre automatizaciones o despierta al agente. */
const QUIETAS = ["event_log", "job_queue", "conversations", "messages", "cron_jobs", "followup_enrollments", "automation_rule_runs", "agent_inbox_items"];

describe("importar-base contra Postgres", () => {
  const db = new pg.Client({ connectionString: URL_DB });
  const org = randomUUID();
  const otra = randomUUID();
  const subidas: string[] = [];
  let dir: string;
  let base: Base;
  let op: Opciones;

  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as Record<string, unknown>[];
  /** Huella por tabla de una organización: cantidad y contenido. */
  const foto = async (o: string) => {
    const out: Record<string, string> = {};
    for (const t of TABLAS)
      out[t] = (await q(`select count(*) || ' ' || md5(coalesce(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text), '')) as h from public.${t} x where organization_id = $1`, [o]))[0]!.h as string;
    out.organizations = JSON.stringify((await q("select settings, updated_at from public.organizations where id = $1", [o]))[0]);
    return out;
  };
  const cuantos = async (t: string, extra = "true") => Number((await q(`select count(*) as n from public.${t} where organization_id = $1 and ${extra}`, [org]))[0]!.n);

  beforeAll(async () => {
    await db.connect();
    for (const [id, nombre] of [[org, "destino"], [otra, "vecina"]])
      await q("insert into public.organizations (id, slug, display_name, legal_name, timezone) values ($1, $2, $3, $3, 'America/Argentina/Buenos_Aires')", [
        id, `imp-${nombre}-${id!.slice(0, 8)}`, `Ficticia ${nombre}`,
      ]);
    // La vecina tiene a alguien con el mismo teléfono que Ana; la destino ya tenía a Bruno cargado a mano.
    await q("insert into public.contacts (organization_id, name, phone_number) values ($1, 'Vecino', '+5491123456789')", [otra]);
    await q("insert into public.contacts (organization_id, name, phone_number) values ($1, 'Bruno cargado a mano', '+5493515550101')", [org]);

    dir = mkdtempSync(join(tmpdir(), "importar-pg-"));
    const archivo = join(dir, "base.sqlite");
    crearFixture(archivo, join(process.cwd(), "lrn/fixtures/base-migraciones"));
    const s = new DatabaseSync(archivo);
    // Historia vieja: es la que podría despertar recetas y radar de riesgo.
    s.exec("UPDATE oportunidad SET creada = '2025-01-10T12:00:00Z'; UPDATE toque SET creado = '2025-01-11T12:00:00Z';");
    s.close();
    writeFileSync(join(dir, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    base = leerBase(archivo);
    op = {
      aplicar: true,
      marca: { negocio: "Cliente Ficticio", logo: "logo.png", motivos_perdida: ["Precio", "No contestó"] },
      carpetaMarca: dir,
      subirLogo: async (ruta) => void subidas.push(ruta),
    };
  });
  afterAll(async () => {
    await db.end();
    rmSync(dir, { recursive: true, force: true });
  });

  it("el ensayo no escribe nada", async () => {
    const antes = await foto(org);
    const r = await importar(db, org, base, { ...op, aplicar: false });
    expect(r.entidades.contacto).toMatchObject({ origen: 5, importados: 3, existentes: 1, rechazados: 1 });
    expect(await foto(org)).toEqual(antes);
    expect(subidas).toEqual([]);
  });

  it("con una automatización prendida se niega y no escribe", async () => {
    await q("insert into public.automation_rules (organization_id, name, trigger_event, is_active) values ($1, 'Saludo de cumpleaños', 'contact.birthday', true)", [org]);
    const antes = await foto(org);
    await expect(importar(db, org, base, op)).rejects.toThrow(/Saludo de cumpleaños/);
    expect(await foto(org)).toEqual(antes);
    await q("update public.automation_rules set is_active = false where organization_id = $1", [org]);
  });

  it("si se corta a la mitad no deja la organización a medias", async () => {
    let total = 0;
    await importar({ query: (s, p) => (total++, db.query(s, p)) }, org, base, { ...op, aplicar: false });
    const antes = await foto(org);
    const victima = new pg.Client({ connectionString: URL_DB });
    victima.on("error", () => {});
    await victima.connect();
    const pid = (await victima.query("select pg_backend_pid() as pid")).rows[0].pid;
    let n = 0;
    const cortada: Db = {
      query: async (s, p) => {
        if (++n === Math.floor(total * 0.7)) await q("select pg_terminate_backend($1)", [pid]);
        return victima.query(s, p);
      },
    };
    await expect(importar(cortada, org, base, op)).rejects.toThrow();
    await victima.end().catch(() => {});
    expect(n).toBeGreaterThanOrEqual(Math.floor(total * 0.7));
    expect(await foto(org)).toEqual(antes);
  });

  it("importa todo, no toca a la vecina y no despierta nada; la segunda corrida no duplica", async () => {
    const vecinaAntes = await foto(otra);
    const antes = await foto(org);
    const marcaInstalacion = await q("select to_jsonb(p) as f from public.platform_branding p");

    const r1 = await importar(db, org, base, op);
    for (const [t, c] of Object.entries(r1.entidades)) expect(c.importados + c.existentes + c.rechazados, t).toBe(c.origen);
    expect(r1.entidades.oportunidad).toMatchObject({ origen: 7, importados: 6, rechazados: 1 });
    expect(r1.entidades.toque).toMatchObject({ origen: 11, importados: 10, rechazados: 1 });
    expect(r1.entidades.presupuesto).toMatchObject({ importados: 1 });
    expect(r1.entidades.recibo).toMatchObject({ importados: 1 });
    expect(r1.noImportado.map((x) => x.tabla)).toEqual(expect.arrayContaining(["lista", "regla", "cuenta", "etiqueta", "ajuste"]));
    expect(JSON.stringify(r1.noImportado)).not.toContain("hash-ficticio-no-exportar");

    expect(await cuantos("contacts")).toBe(4);
    expect(await cuantos("crm_leads")).toBe(6);
    expect(await cuantos("crm_leads", "status = 'won' and value_cents = 80000 and currency = 'USD' and closed_at is not null")).toBe(1);
    expect(await cuantos("crm_leads", "status = 'lost' and lost_reason = 'Precio'")).toBe(1);
    expect(await cuantos("crm_tasks")).toBe(3);
    expect(await cuantos("calendar_appointments", "status = 'confirmed' and starts_at = '2099-05-10T13:30:00Z' and ends_at = '2099-05-10T14:15:00Z'")).toBe(1);
    expect(await cuantos("calendar_appointments", "status = 'completed'")).toBe(1);
    expect(await cuantos("crm_lead_activities", "source_module = 'importar-base'")).toBe(3);
    expect(await cuantos("message_templates")).toBe(3);
    expect(await cuantos("contacts", "birthdate = '1990-03-14' and custom_fields->>'cuit' = '30-12345678-9' and 'vip' = any(tags)")).toBe(1);
    expect(await cuantos("contacts", "name = 'Bruno cargado a mano' and referred_by_contact_id is null")).toBe(1);
    const branding = (await q("select settings->'branding' as b from public.organizations where id = $1", [org]))[0]!.b as Record<string, unknown>;
    expect(branding).toMatchObject({ app_name: "Cliente Ficticio", accent_hex: "#710014", tema: { nombre: "Vino" } });
    expect(subidas).toHaveLength(1);
    expect(branding.logo_path).toBe(subidas[0]);

    // Aislamiento.
    expect(await foto(otra)).toEqual(vecinaAntes);
    expect(await q("select to_jsonb(p) as f from public.platform_branding p")).toEqual(marcaInstalacion);

    // Efectos secundarios, durante…
    const despues = await foto(org);
    for (const t of QUIETAS) expect(despues[t], t).toBe(antes[t]);
    expect(await cuantos("contacts", "last_activity_at is not null")).toBe(0);
    expect(await cuantos("crm_leads", "last_activity_at is not null")).toBe(0);
    expect(await cuantos("review_requests", "status <> 'omitido'")).toBe(0);
    expect(await cuantos("review_requests")).toBe(await cuantos("crm_leads", "status = 'won'"));
    // …y después: el radar de riesgo y el barrido de turnos no encuentran nada nuevo.
    const admin = createClient(process.env.IMPORTAR_SUPABASE_URL!, process.env.IMPORTAR_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const radar = await observaTravessias(admin, org);
    expect(radar).toMatchObject({ esfriaram: 0, propostas: 0 });
    await q("select public.fn_appointment_confirmation_sweep(500)");
    expect(await cuantos("agent_inbox_items")).toBe(0);

    const trasCrons = await foto(org);
    const r2 = await importar(db, org, base, op);
    for (const [t, c] of Object.entries(r2.entidades)) {
      expect(c.importados, t).toBe(0);
      expect(c.existentes, t).toBe(r1.entidades[t]!.importados + r1.entidades[t]!.existentes);
      expect(c.rechazados, t).toBe(r1.entidades[t]!.rechazados);
    }
    expect(await foto(org)).toEqual(trasCrons);
    expect(subidas).toHaveLength(1);
  });

  it("dos personas del Base que comparten teléfono o mail no se unen, tampoco en la segunda corrida", async () => {
    const tercera = randomUUID();
    await q("insert into public.organizations (id, slug, display_name, legal_name, timezone) values ($1, $2, 'Ficticia tercera', 'Ficticia tercera', 'America/Argentina/Buenos_Aires')", [tercera, `imp-tercera-${tercera.slice(0, 8)}`]);
    await q("insert into public.contacts (organization_id, name, phone_number, email) values ($1, 'Otra persona con ese mail', '+5491160000001', 'local@ejemplo.com')", [tercera]);
    const archivo = join(dir, "compartidos.sqlite");
    crearFixture(archivo, join(process.cwd(), "lrn/fixtures/base-migraciones"));
    const s = new DatabaseSync(archivo);
    s.exec(`INSERT INTO contacto(id, nombre, telefono, email) VALUES
      (20, 'Fabio (mismo teléfono que Ana)', '11 2345-6789', NULL),
      (21, 'Gabi (mismo mail que Carla)', '11 6000-0002', 'carla@ejemplo.com'),
      (22, 'Hugo (mail del local, otro teléfono)', '11 6000-0003', 'local@ejemplo.com');
      INSERT INTO oportunidad(id, contacto_id, titulo, etapa_id) VALUES (20, 20, 'Pedido de Fabio', 1);`);
    s.close();
    const con = leerBase(archivo);
    const r = await importar(db, tercera, con, { aplicar: true });
    expect(r.entidades.contacto).toMatchObject({ origen: 8, importados: 7, existentes: 0, rechazados: 1 });
    const filas = await q("select c.name, c.phone_number, c.email, (select count(*)::int from public.lead_notes n where n.contact_id = c.id and n.headline like '%dato repetido') as notas from public.contacts c where organization_id = $1 and source_metadata->>'id_externo' in ('c20', 'c21', 'c22') order by c.source_metadata->>'id_externo'", [tercera]);
    expect(filas).toMatchObject([
      { phone_number: null, notas: 1 },
      { phone_number: "+5491160000002", email: null, notas: 1 },
      { phone_number: "+5491160000003", email: null, notas: 1 },
    ]);
    const [deFabio] = await q("select c.name from public.crm_leads l join public.contacts c on c.id = l.contact_id where l.organization_id = $1 and l.external_id = 'o20'", [tercera]);
    expect(deFabio!.name).toMatch(/^Fabio/);
    const antes = await foto(tercera);
    const r2 = await importar(db, tercera, con, { aplicar: true });
    expect(r2.entidades.contacto).toMatchObject({ importados: 0, existentes: 7 });
    expect(await foto(tercera)).toEqual(antes);
  });

  it("un contacto anonimizado no vuelve con sus datos al importar de nuevo, lo haya creado el importador o no", async () => {
    const cuarta = randomUUID();
    await q("insert into public.organizations (id, slug, display_name, legal_name, timezone) values ($1, $2, 'Ficticia cuarta', 'Ficticia cuarta', 'America/Argentina/Buenos_Aires')", [cuarta, `imp-cuarta-${cuarta.slice(0, 8)}`]);
    // Bruno ya estaba cargado a mano: el importador lo reutiliza. A Ana la crea.
    await q("insert into public.contacts (organization_id, name, phone_number) values ($1, 'Bruno cargado a mano', '+5493515550101')", [cuarta]);
    await importar(db, cuarta, base, { aplicar: true });
    const ids = await q("select id from public.contacts where organization_id = $1 and phone_number in ('+5491123456789', '+5493515550101')", [cuarta]);
    expect(ids).toHaveLength(2);
    for (const { id } of ids) await q("select public.fn_lgpd_cascade_redact_contact($1, $2, $3)", [cuarta, id, randomUUID()]);

    /** Filas que la importación podría volver a cargar (las notas quedan de antes: no se agregan). */
    const volvio = async () => {
      const out: Record<string, unknown> = {};
      for (const t of ["contacts", "lead_notes", "crm_leads", "crm_tasks", "calendar_appointments", "crm_lead_activities", "review_requests"])
        out[t] = (await q(`select count(*)::int as n from public.${t} where organization_id = $1`, [cuarta]))[0]!.n;
      out.personales = (await q(
        "select count(*)::int as n from public.contacts where organization_id = $1 and (phone_number in ('+5491123456789', '+5493515550101') or email = 'ana@ejemplo.com' or name ~ '^(Ana|Bruno) ')",
        [cuarta],
      ))[0]!.n;
      return out;
    };
    const antes = await volvio();
    expect(antes.personales).toBe(0);

    const r = await importar(db, cuarta, base, { aplicar: true });
    expect(r.entidades.contacto).toMatchObject({ origen: 5, importados: 0, existentes: 2, rechazados: 3 });
    expect(r.entidades.contacto!.motivos["en el Conectado está anonimizado: no se le vuelven a cargar datos"]).toBe(2);
    // El informe de lo que no entró no vuelve a sacar a la luz a quien pidió ser anonimizado.
    const informe = JSON.stringify(r.noImportado);
    expect(informe).not.toMatch(/5491123456789|3515550101|ana@ejemplo\.com|"nombre":"(Ana|Bruno) /);
    expect(r.entidades.oportunidad!.importados).toBe(0);
    expect(r.entidades.toque!.importados).toBe(0);
    expect(await volvio()).toEqual(antes);

    // La vuelta atrás sigue andando y no borra la ficha anonimizada ni el rastro que la reconoce.
    const slug = (await q("select slug from public.organizations where id = $1", [cuarta]))[0]!.slug as string;
    await db.query(readFileSync(join(process.cwd(), "lrn/importar-base/deshacer.sql"), "utf8").replaceAll(":'org'", `'${slug}'`));
    const quedan = await q("select c.is_anonymized from public.crm_leads l join public.contacts c on c.id = l.contact_id where l.organization_id = $1 and l.source = 'importar-base'", [cuarta]);
    expect(quedan.length).toBeGreaterThan(0);
    expect(quedan.every((f) => f.is_anonymized)).toBe(true);
    const r3 = await importar(db, cuarta, base, { aplicar: true });
    expect(r3.entidades.contacto!.motivos["en el Conectado está anonimizado: no se le vuelven a cargar datos"]).toBe(2);
    expect((await volvio()).personales).toBe(0);
  });

  it("un segundo Base en la misma organización frena sin escribir", async () => {
    const antes = await foto(org);
    const otroBase: Base = {
      ...base,
      tablas: { ...base.tablas, contacto: base.tablas.contacto!.map((c) => ({ ...c, creado: "2020-02-02 02:02:02" })) },
    };
    await expect(importar(db, org, otroBase, op)).rejects.toThrow(/OTRO CRM Base/);
    expect(await foto(org)).toEqual(antes);
  });

  it("una etapa que en el Conectado tiene otro cierre frena la importación sin escribir", async () => {
    await q("update public.crm_stages set is_lost = false where organization_id = $1 and name = 'Perdida'", [org]);
    const antes = await foto(org);
    await expect(importar(db, org, base, op)).rejects.toThrow(/Perdida/);
    expect(await foto(org)).toEqual(antes);
    await q("update public.crm_stages set is_lost = true where organization_id = $1 and name = 'Perdida'", [org]);
  });

  it("la vuelta atrás borra lo importado y deja lo que ya estaba", async () => {
    await q("insert into public.crm_pipelines (organization_id, name, slug) values ($1, 'Hecho a mano', 'base-manual')", [org]);
    const slug = (await q("select slug from public.organizations where id = $1", [org]))[0]!.slug as string;
    await db.query(readFileSync(join(process.cwd(), "lrn/importar-base/deshacer.sql"), "utf8").replaceAll(":'org'", `'${slug}'`));
    expect(await cuantos("contacts")).toBe(1);
    for (const t of ["crm_leads", "crm_tasks", "calendar_appointments", "crm_lead_activities", "lead_notes"]) expect(await cuantos(t), t).toBe(0);
    expect(await q("select name from public.crm_pipelines where organization_id = $1 and slug like 'base-%'", [org])).toEqual([{ name: "Hecho a mano" }]);
  });
});
