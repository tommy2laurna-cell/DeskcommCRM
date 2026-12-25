// Recorrido real de recordatorios: la ruta del cron de verdad (auth, selección de grados vencidos,
// contacto dentro de la organización, ventana, envío, sello). Doble SOLO de la base y del envío.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  admin: null as unknown,
  send: vi.fn(),
  audit: vi.fn(async () => undefined),
  ventana: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => h.admin }));
vi.mock("@/lib/env", () => ({ env: { INTERNAL_CRON_SECRET: "cron-secret", INTERNAL_SECRET: "" } }));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: h.send }));
vi.mock("@/lib/audit", () => ({ audit: h.audit, isServiceRoleConfigured: () => false }));
vi.mock("@/lib/automation/start-conversation", () => ({ ensureConversation: vi.fn(async () => "conv-1") }));
vi.mock("@/lib/automation/janela-do-canal", () => ({ adiarAteAJanelaAbrir: h.ventana }));
vi.mock("@/lib/automation/throttle", () => ({ espacarEnvio: vi.fn(async () => undefined) }));

import { POST } from "@/app/api/v1/cron/agenda-reminder/route";

type Row = Record<string, unknown>;
const AHORA = new Date("2026-12-24T12:00:00Z");
const ORG_A = "org-a";
const ORG_B = "org-b";

// Base en memoria: los filtros .eq son reales (si la ruta se olvida de organization_id, la fila ajena aparece).
// El recorte por fecha/estado de calendar_appointments es SQL de PostgREST: acá se siembra ya filtrado.
function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = JSON.parse(JSON.stringify(seed));
  function from(table: string) {
    const rows = tables[table] ?? [];
    let patch: Row | null = null;
    const filters: Array<(r: Row) => boolean> = [];
    const b: Record<string, unknown> = {};
    const chain = () => b;
    for (const m of ["select", "not", "gt", "lte", "order", "limit", "or"]) b[m] = chain;
    // los filtros sobre la relación unida (a.b) los resuelve SQL: acá solo se aplican los de columnas propias
    b.eq = (c: string, v: unknown) => (c.includes(".") || filters.push((r) => r[c] === v), b);
    b.update = (p: Row) => ((patch = p), b);
    const hits = () => rows.filter((r) => filters.every((f) => f(r)));
    b.maybeSingle = async () => ({ data: hits()[0] ?? null, error: null });
    b.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      if (patch) for (const r of hits()) Object.assign(r, patch);
      return Promise.resolve({ data: patch ? null : hits(), error: null }).then(ok, ko);
    };
    return b;
  }
  return { from, tables };
}

const tipo = { name: "Consulta", reminder_enabled: true, reminder_minutes_before: 60, reminder_extra_offsets_minutes: null, reminder_template_name: null, location_details: null };
const cita = (o: Row = {}): Row => ({
  id: "ap-1", organization_id: ORG_A, status: "confirmed", contact_id: "c-1", title: "Control de rutina",
  starts_at: new Date(AHORA.getTime() + 30 * 60_000).toISOString(), location_details: "Calle 1",
  reminder_sent_offsets_minutes: null, calendar_event_types: tipo, ...o,
});
const seed = (citas: Row[], contactos?: Row[]) => ({
  calendar_appointments: citas,
  contacts: contactos ?? [{ id: "c-1", organization_id: ORG_A, name: "Rosa", display_name: null, phone_number: "+5491111111111", is_blocked: false }],
  channel_sessions: [{ id: "ch-1", organization_id: ORG_A, status: "WORKING", platform: "whatsapp" }],
  organizations: [{ id: ORG_A, timezone: "America/Argentina/Buenos_Aires", locale: "es" }],
});
const llamar = (token = "cron-secret") =>
  POST(new NextRequest("http://localhost/api/v1/cron/agenda-reminder", { method: "POST", headers: { authorization: `Bearer ${token}` } }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  h.send.mockReset().mockResolvedValue(undefined);
  h.audit.mockClear();
  h.ventana.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe("recorrido real del cron de recordatorios", () => {
  it("compromiso a 30 min con aviso a 60: manda UN mensaje a su contacto, lo sella y audita", async () => {
    const db = fakeDb(seed([cita()]));
    h.admin = db;
    const res = await llamar();
    expect((await res.json()).data).toMatchObject({ examinados: 1, enviados: 1, pulados: 0 });
    expect(h.send).toHaveBeenCalledTimes(1);
    const [, ctx, entrada] = h.send.mock.calls[0]!;
    expect(ctx).toMatchObject({ organization_id: ORG_A, requestId: "agenda-reminder:ap-1" });
    expect(entrada).toMatchObject({ conversation_id: "conv-1", type: "text" });
    expect(entrada.body).toContain("Rosa");
    expect(entrada.body).toContain("Control de rutina");
    expect(entrada.body).toContain("09:30"); // 12:30 UTC en Buenos Aires
    expect(db.tables.calendar_appointments![0]).toMatchObject({ reminder_sent_offsets_minutes: [60] });
    expect(h.audit).toHaveBeenCalledTimes(1);
  });

  it("una sesión social nunca es el canal del recordatorio", async () => {
    const social = { id: "ig-1", organization_id: ORG_A, status: "WORKING", platform: "instagram" };
    h.admin = fakeDb({ ...seed([cita()]), channel_sessions: [social] });
    expect((await (await llamar()).json()).data.motivos).toEqual({ sem_canal: 1 });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("corrida repetida: lo ya avisado no se manda de nuevo", async () => {
    h.admin = fakeDb(seed([cita()]));
    await llamar();
    await llamar();
    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it("todavía no es la hora (a 3 h con aviso a 60 min): no manda nada y no audita", async () => {
    h.admin = fakeDb(seed([cita({ starts_at: new Date(AHORA.getTime() + 180 * 60_000).toISOString() })]));
    const res = await llamar();
    expect((await res.json()).data).toMatchObject({ enviados: 0, motivos: { ainda_nao: 1 } });
    expect(h.send).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("contacto de otra organización: no se le escribe", async () => {
    const ajeno = [{ id: "c-1", organization_id: ORG_B, name: "Ajeno", display_name: null, phone_number: "+54911", is_blocked: false }];
    h.admin = fakeDb(seed([cita()], ajeno));
    const res = await llamar();
    expect((await res.json()).data.motivos).toEqual({ contato_fora_da_org: 1 });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("contacto bloqueado: no se le escribe", async () => {
    h.admin = fakeDb(seed([cita()], [{ id: "c-1", organization_id: ORG_A, name: "Rosa", phone_number: "+54911", is_blocked: true }]));
    expect((await (await llamar()).json()).data.motivos).toEqual({ contato_bloqueado: 1 });
    expect(h.send).not.toHaveBeenCalled();
  });

  it("fuera de la ventana de envío: no manda y no sella, para reintentar en la próxima rodada", async () => {
    h.ventana.mockResolvedValue("2026-12-25T11:00:00Z");
    const db = fakeDb(seed([cita()]));
    h.admin = db;
    expect((await (await llamar()).json()).data.motivos).toEqual({ fora_da_janela: 1 });
    expect(h.send).not.toHaveBeenCalled();
    expect(db.tables.calendar_appointments![0]!.reminder_sent_offsets_minutes).toBeNull();
  });

  it("si el envío falla: queda como error y NO se sella (se reintenta)", async () => {
    h.send.mockRejectedValue(new Error("canal caído"));
    const db = fakeDb(seed([cita()]));
    h.admin = db;
    const res = await llamar();
    expect((await res.json()).data).toMatchObject({ enviados: 0, motivos: { erro_no_envio: 1 } });
    expect(db.tables.calendar_appointments![0]!.reminder_sent_offsets_minutes).toBeNull();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("sin el secreto del cron: 403 y no toca la base", async () => {
    h.admin = fakeDb(seed([cita()]));
    expect((await llamar("otro")).status).toBe(403);
    expect(h.send).not.toHaveBeenCalled();
  });
});
