import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ guard: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: h.guard }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: h.rpc, from: h.from }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ isServiceRoleConfigured: () => false }));

import { GET } from "@/app/api/v1/reports/activities/route";

const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

beforeEach(() => {
  vi.resetAllMocks();
  h.guard.mockResolvedValue({ ok: true, org: { orgId: ORG_A, role: "agent" } });
  h.rpc.mockResolvedValue({ data: {
    total: 2,
    by_actor: [
      { actor_kind: "user", user_id: "u1", agent_id: null, count: 1 },
      { actor_kind: "ai", user_id: null, agent_id: "a1", count: 1 },
    ],
    by_type: [], daily: [], items: [], items_truncated: false,
  }, error: null });
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null, error: null }), in: () => builder };
  h.from.mockReturnValue(builder);
});

describe("recorrido real del reporte por usuario", () => {
  it("pasa la organización autenticada al RPC y devuelve el resumen", async () => {
    const res = await GET(new NextRequest("http://localhost/api/v1/reports/activities?days=7&tz=UTC"));
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("fn_activity_report", expect.objectContaining({ p_org: ORG_A, p_tz: "UTC", p_limit: 200 }));
    expect((await res.json()).data.resumo).toEqual({ pessoas: 1, agentes: 1, automatico: 0 });
  });

  it("si cambia la organización activa, nunca reutiliza la anterior", async () => {
    h.guard.mockResolvedValue({ ok: true, org: { orgId: ORG_B, role: "agent" } });
    await GET(new NextRequest("http://localhost/api/v1/reports/activities"));
    expect(h.rpc.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ p_org: ORG_B }));
    expect(h.rpc.mock.calls[0]?.[1].p_org).not.toBe(ORG_A);
  });

  it("rechaza un fuso inválido antes de consultar la base", async () => {
    const res = await GET(new NextRequest("http://localhost/api/v1/reports/activities?tz=No/Such_Zone"));
    expect(res.status).toBe(422);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
