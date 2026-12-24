// Recorrido real de automatizaciones: el motor de verdad (engine.ts + condiciones + acciones
// add_tag / assign_owner + dispatcher). Doble SOLO de la base (en memoria) y de la auditoría.
import { beforeEach, describe, expect, it, vi } from "vitest";

const audit = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/audit", () => ({ audit, isServiceRoleConfigured: () => false }));
const adminHolder = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminHolder.current }));
// Las acciones pesadas (WhatsApp, IA, webhook) no hacen falta: registramos solo las dos reales de abajo.
vi.mock("@/lib/automation/actions/register-all", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import "@/lib/automation/actions/add-tag";
import "@/lib/automation/actions/assign-owner";
import { registerAction } from "@/lib/automation/actions";
import { AUTOMATION_CONSUMER_KEY, runAutomationForEvent } from "@/lib/automation/engine";
import { automationRulesHandler } from "@/lib/automation/engine.handler";
import { dispatchEvent, registerHandler, type EventRow } from "@/lib/event-log/dispatcher";

type Row = Record<string, unknown>;
const ORG_A = "org-a";
const ORG_B = "org-b";

// Base en memoria con el subconjunto de PostgREST que usa el motor. Los filtros eq/is son reales:
// si el motor se olvida del organization_id, la fila de otra organización aparece.
function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = JSON.parse(JSON.stringify(seed));
  const ops: string[] = [];
  let nextId = 1;
  function from(table: string) {
    const rows = (tables[table] ??= []);
    let patch: Row | null = null;
    let inserted: Row | null = null;
    const filters: Array<(r: Row) => boolean> = [];
    const matched = () => rows.filter((r) => filters.every((f) => f(r)));
    const exec = () => {
      if (patch) {
        for (const r of matched()) Object.assign(r, patch);
        ops.push(`update ${table} ${JSON.stringify(patch)}`);
      }
      return { data: null, error: null };
    };
    const b = {
      select: () => b,
      order: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
      insert: (row: Row) => {
        inserted = { id: `${table}-${nextId++}`, ...row };
        rows.push(inserted);
        ops.push(`insert ${table}`);
        return b;
      },
      update: (p: Row) => ((patch = p), b),
      maybeSingle: async () => ({ data: inserted ?? matched()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve(patch ? exec() : { data: inserted ? null : matched(), error: null }).then(ok, ko),
    };
    return b;
  }
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  return { client: { from, rpc } as unknown as SupabaseClient, tables, ops, rpc };
}

const regla = (o: Row): Row => ({
  id: "r1", name: "Regla", organization_id: ORG_A, trigger_event: "lead.created",
  is_active: true, conditions: [], actions: [], run_count: 0, ...o,
});
const evento = (o: Partial<EventRow> = {}): EventRow => ({
  id: "ev-1", organization_id: ORG_A, event_type: "lead.created", entity_kind: "crm_lead",
  entity_id: "lead-a", payload: {}, metadata: {}, consumed_by: [], attempts: 0, ...o,
});
const seedBase = (reglas: Row[]) => ({
  automation_rules: reglas,
  crm_leads: [
    { id: "lead-a", organization_id: ORG_A, contact_id: null, tags: [], source: "web" },
    { id: "lead-b", organization_id: ORG_B, contact_id: null, tags: [], source: "web" },
  ],
  user_organizations: [
    { organization_id: ORG_A, user_id: "u1", role: "agent", revoked_at: null },
    { organization_id: ORG_A, user_id: "u-viewer", role: "viewer", revoked_at: null },
  ],
});
const ACCIONES = [
  { type: "add_tag", config: { tags: ["nuevo"] } },
  { type: "assign_owner", config: { user_id: "u1" } },
];

beforeEach(() => audit.mockClear());

describe("recorrido real de automatizaciones", () => {
  it("evento que cumple: corre las acciones en orden y registra la corrida", async () => {
    const db = fakeDb(seedBase([regla({ actions: ACCIONES, conditions: [{ field: "lead.source", op: "eq", value: "web" }] })]));
    const r = await runAutomationForEvent(db.client, evento());
    expect(r).toEqual({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "ok" });
    // orden: primero la etiqueta, después el responsable
    expect(db.ops.filter((o) => o.startsWith("update crm_leads"))).toEqual([
      expect.stringContaining('"tags":["nuevo"]'),
      expect.stringContaining('"owner_user_id":"u1"'),
    ]);
    expect(db.tables.crm_leads![0]).toMatchObject({ tags: ["nuevo"], owner_user_id: "u1" });
    expect(db.tables.automation_rule_runs).toEqual([
      expect.objectContaining({
        organization_id: ORG_A, rule_id: "r1", event_id: "ev-1", status: "success",
        actions_result: [expect.objectContaining({ type: "add_tag", status: "success" }), expect.objectContaining({ type: "assign_owner", status: "success" })],
      }),
    ]);
    expect(db.tables.automation_rules![0]).toMatchObject({ run_count: 1 });
    expect(audit).not.toHaveBeenCalled(); // el éxito no infla la auditoría
  });

  it("regla apagada: no corre nada", async () => {
    const db = fakeDb(seedBase([regla({ actions: ACCIONES, is_active: false })]));
    const r = await runAutomationForEvent(db.client, evento());
    expect(r).toMatchObject({ status: "ok", detail: "no_rules" });
    expect(db.tables.automation_rule_runs).toBeUndefined();
    expect(db.tables.crm_leads![0]).toMatchObject({ tags: [] });
  });

  it("condición que no se cumple: no corre nada", async () => {
    const db = fakeDb(seedBase([regla({ actions: ACCIONES, conditions: [{ field: "lead.source", op: "eq", value: "instagram" }] })]));
    const r = await runAutomationForEvent(db.client, evento());
    expect(r).toMatchObject({ status: "ok", detail: "no_match" });
    expect(db.ops.filter((o) => o.startsWith("update crm_leads"))).toEqual([]);
    expect(db.tables.automation_rule_runs).toBeUndefined();
  });

  it("regla de otra organización: el evento no la dispara", async () => {
    const db = fakeDb(seedBase([regla({ organization_id: ORG_B, actions: ACCIONES })]));
    const r = await runAutomationForEvent(db.client, evento());
    expect(r).toMatchObject({ status: "ok", detail: "no_rules" });
    expect(db.tables.crm_leads!.map((l) => l.tags)).toEqual([[], []]);
    expect(db.tables.automation_rule_runs).toBeUndefined();
  });

  it("evento causado por otra regla (anti-bucle) o con entidad equivocada: se saltea", async () => {
    const db = fakeDb(seedBase([regla({ actions: ACCIONES })]));
    expect(await runAutomationForEvent(db.client, evento({ metadata: { caused_by_rule: "r9" } }))).toMatchObject({ status: "skipped", detail: "caused_by_rule" });
    expect(await runAutomationForEvent(db.client, evento({ entity_kind: "lead" }))).toMatchObject({ status: "skipped", detail: "entity_kind_mismatch" });
    expect(db.tables.automation_rule_runs).toBeUndefined();
  });

  it("mismo evento repetido: el dispatcher no lo reprocesa y la etiqueta no se duplica", async () => {
    const db = fakeDb(seedBase([regla({ actions: [ACCIONES[0]] })]));
    adminHolder.current = db.client;
    registerHandler(automationRulesHandler);

    const primera = await dispatchEvent(evento());
    expect(primera).toEqual([expect.objectContaining({ consumer_key: AUTOMATION_CONSUMER_KEY, status: "ok" })]);
    // el drain ya anotó la clave en consumed_by: el dispatcher no vuelve a llamar al motor
    expect(await dispatchEvent(evento({ consumed_by: [AUTOMATION_CONSUMER_KEY] }))).toEqual([]);
    expect(db.tables.automation_rule_runs).toHaveLength(1);

    // y si el motor igual se ejecutara de nuevo, la etiqueta (idempotente) no se repite
    await runAutomationForEvent(db.client, evento());
    expect(db.tables.crm_leads![0]!.tags).toEqual(["nuevo"]);
  });

  it("acción que falla queda registrada, las demás siguen y la corrida queda parcial con auditoría", async () => {
    registerAction({ type: "explota", execute: async () => { throw new Error("boom"); } });
    const db = fakeDb(seedBase([regla({ actions: [
      { type: "assign_owner", config: { user_id: "u-viewer" } }, // viewer: el motor la rechaza
      { type: "explota" },
      { type: "no_existe" },
      ACCIONES[0],
    ] })]));
    const r = await runAutomationForEvent(db.client, evento());
    expect(r.status).toBe("ok"); // el evento se consume igual: la falla queda en la corrida, no en el drain
    const [run] = db.tables.automation_rule_runs! as [Row, ...Row[]];
    expect(run.status).toBe("partial");
    expect(run.actions_result).toEqual([
      expect.objectContaining({ type: "assign_owner", status: "failed", error: "invalid_owner" }),
      expect.objectContaining({ type: "explota", status: "failed", error: "boom" }),
      expect.objectContaining({ type: "no_existe", status: "failed", error: "unknown_action" }),
      expect.objectContaining({ type: "add_tag", status: "success" }),
    ]);
    expect(db.tables.crm_leads![0]).toMatchObject({ tags: ["nuevo"] });
    expect(db.tables.crm_leads![0]).not.toHaveProperty("owner_user_id");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ organizationId: ORG_A, metadata: expect.objectContaining({ status: "partial" }) }));
  });

  it("si todas las acciones fallan la corrida queda failed", async () => {
    const db = fakeDb(seedBase([regla({ actions: [{ type: "assign_owner", config: { user_id: "fantasma" } }] })]));
    await runAutomationForEvent(db.client, evento());
    expect(db.tables.automation_rule_runs![0]).toMatchObject({
      status: "failed", actions_result: [expect.objectContaining({ error: "user_not_in_org" })],
    });
  });
});
