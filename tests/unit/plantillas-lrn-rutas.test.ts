import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn() }));

type Fila = Record<string, unknown>;
type Tablas = Record<string, Fila[]>;

/** Base en memoria que APLICA los filtros: si una ruta se olvida de la organización, acá se ve la fila ajena. */
function base(t: Tablas) {
  const from = (tabla: string) => {
    const filtros: ((f: Fila) => boolean)[] = [];
    let accion: "leer" | "borrar" | "insertar" | "cambiar" = "leer";
    let datos: Fila[] = [];
    const correr = () => {
      const filas = (t[tabla] ??= []);
      if (accion === "insertar") { filas.push(...datos); return []; }
      const mias = filas.filter((f) => filtros.every((x) => x(f)));
      if (accion === "borrar") t[tabla] = filas.filter((f) => !mias.includes(f));
      if (accion === "cambiar") for (const f of mias) Object.assign(f, datos[0]);
      return mias;
    };
    const c: Record<string, unknown> = {
      select: () => c, order: () => c, limit: () => c,
      eq: (k: string, v: unknown) => (filtros.push((f) => f[k] === v), c),
      is: (k: string, v: unknown) => (filtros.push((f) => (f[k] ?? null) === v), c),
      in: (k: string, v: unknown[]) => (filtros.push((f) => v.includes(f[k])), c),
      contains: (k: string, v: Fila) => (filtros.push((f) => Object.entries(v).every(([a, b]) => (f[k] as Fila | undefined)?.[a] === b)), c),
      delete: () => ((accion = "borrar"), c),
      insert: (x: Fila[]) => ((accion = "insertar"), (datos = x), c),
      update: (x: Fila) => ((accion = "cambiar"), (datos = [x]), c),
      maybeSingle: () => Promise.resolve({ data: correr()[0] ?? null, error: null }),
      then: (r: (v: unknown) => unknown) => Promise.resolve({ data: correr(), error: null }).then(r),
    };
    return c;
  };
  return { from } as never;
}

const negado = () => new Response(null, { status: 403 });
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireSupportWrite).mockResolvedValue(null as never);
  vi.mocked(requireRole).mockResolvedValue({ ok: true, user: { id: "u1", idioma: "es" }, org: { orgId: "mia", role: "manager" } } as never);
});

const ETAPAS = [
  { id: "e1", organization_id: "mia", pipeline_id: "p", name: "Nuevo", position: 1, is_won: false, is_lost: false, is_archived: false },
  { id: "e2", organization_id: "mia", pipeline_id: "p", name: "Propuesta", position: 2, is_won: false, is_lost: false, is_archived: false },
];
const vacia = (): Tablas => ({ contacts: [], crm_leads: [], crm_tasks: [], organizations: [{ id: "mia", currency: "ARS" }], crm_pipelines: [{ id: "p", organization_id: "mia", is_archived: false }], crm_stages: [...ETAPAS] });

describe("datos de ejemplo", () => {
  it("carga en una vacía, no carga dos veces y borra solo lo suyo", async () => {
    const { POST, DELETE } = await import("@/app/api/v1/settings/ejemplo/route");
    const t = vacia();
    t.contacts?.push({ id: "ajeno", organization_id: "otra", name: "Martina Quiroga", source: "ejemplo", source_metadata: { ejemplo: true } });
    vi.mocked(createClient).mockResolvedValue(base(t));
    expect((await POST()).status).toBe(201);
    expect((await POST()).status).toBe(409);
    const mios = () => (t.contacts ?? []).filter((c) => c.organization_id === "mia");
    const editado = mios()[1];
    if (!editado) throw new Error("no cargó");
    editado.phone_number = "+5491143210000"; // pasó a ser de verdad: queda, con su negocio
    const conNegocio = mios()[2]; // al que le cargaron una venta propia tampoco se lo lleva
    if (!conNegocio) throw new Error("no cargó");
    t.crm_leads?.push({ id: "venta-propia", organization_id: "mia", contact_id: conNegocio.id, source: "manual", source_metadata: {} });
    t.contacts?.push({ id: "propio", organization_id: "mia", name: "Cliente", source: "ejemplo", source_metadata: {} });
    expect((await DELETE()).status).toBe(200);
    expect((t.contacts ?? []).map((c) => c.id).sort()).toEqual(["ajeno", "propio", editado.id, conNegocio.id].sort());
    expect((t.crm_leads ?? []).map((l) => l.id)).toContain("venta-propia");
    expect((t.crm_leads ?? []).every((l) => l.contact_id === editado.id || l.contact_id === conNegocio.id)).toBe(true);
    expect(vi.mocked(audit).mock.calls.map(([a]) => a.action)).toEqual(["ejemplo.cargado", "ejemplo.borrado"]);
  });

  it("sin permiso, o en soporte de solo lectura, no toca nada", async () => {
    const { POST, DELETE } = await import("@/app/api/v1/settings/ejemplo/route");
    vi.mocked(requireRole).mockResolvedValue({ ok: false, response: negado() } as never);
    expect([(await POST()).status, (await DELETE()).status]).toEqual([403, 403]);
    vi.mocked(requireSupportWrite).mockResolvedValue(negado() as never);
    expect((await DELETE()).status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("meta del mes", () => {
  const pedir = async (cuerpo: unknown) => {
    const { PATCH } = await import("@/app/api/v1/settings/meta/route");
    return PATCH(new NextRequest("http://x/api/v1/settings/meta", { method: "PATCH", body: JSON.stringify(cuerpo), headers: { "content-type": "application/json" } }));
  };
  it("la guarda y la saca sin tocar los otros ajustes ni otra organización", async () => {
    const t: Tablas = { organizations: [{ id: "mia", settings: { puntaje: { x: 1 } } }, { id: "otra", settings: {} }] };
    vi.mocked(createAdminClient).mockReturnValue(base(t));
    expect((await pedir({ meta: { cents: 500, currency: "ARS" } })).status).toBe(200);
    expect(t.organizations).toEqual([{ id: "mia", settings: { puntaje: { x: 1 }, meta_mes: { cents: 500, currency: "ARS" } } }, { id: "otra", settings: {} }]);
    expect((await pedir({ meta: null })).status).toBe(200);
    expect(t.organizations?.[0]?.settings).toEqual({ puntaje: { x: 1 } });
    expect((await pedir({ meta: { cents: -1, currency: "ARS" } })).status).toBeGreaterThanOrEqual(400);
    expect((await pedir({ meta: null, organization_id: "otra" })).status).toBeGreaterThanOrEqual(400);
    expect(requireRole).toHaveBeenCalledWith("manager", expect.anything());
  });
});

describe("recorrido de un negocio", () => {
  it("no entrega el de otra organización", async () => {
    const { GET } = await import("@/app/api/v1/leads/[id]/recorrido/route");
    const l = (id: string, organization_id: string) => ({ id, organization_id, title: id, value_cents: 100, currency: "ARS", pipeline_id: "p", stage_id: "e2", created_at: "2026-12-01T00:00:00Z", stage_changed_at: "2026-12-10T00:00:00Z" });
    vi.mocked(createClient).mockResolvedValue(base({ crm_leads: [l("m", "mia"), l("o", "otra")], crm_stages: ETAPAS, crm_lead_activities: [] }));
    const pedir = (id: string) => GET(new NextRequest(`http://x/${id}`), { params: Promise.resolve({ id }) });
    expect((await pedir("o")).status).toBe(404);
    const r = await pedir("m");
    expect(r.status).toBe(200);
    const { data } = (await r.json()) as { data: { pasos: { nombre: string; paso: string }[] } };
    expect(data.pasos.map((p) => [p.nombre, p.paso])).toEqual([["Nuevo", "hecho"], ["Propuesta", "actual"]]);
  });
});
