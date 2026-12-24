import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ guard: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: h.guard }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: h.from }) }));

import { GET } from "@/app/api/v1/message-templates/route";
import { preencherModeloDeMensagem } from "@/lib/operacao/modelos-de-mensagem";

const ORG = "11111111-1111-4111-8111-111111111111";

// Los filtros .eq son reales: si el código olvida organization_id, aparece la fila de la otra organización.
function query(todas: Array<Record<string, unknown>>) {
  const filtros: Array<[string, unknown]> = [];
  const filas = () => todas.filter((r) => filtros.every(([c, v]) => r[c] === v));
  const builder = {
    select: () => builder,
    eq: (c: string, v: unknown) => (filtros.push([c, v]), builder),
    order: () => builder,
    maybeSingle: async () => ({ data: filas()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: filas(), error: null }).then(resolve),
  };
  return builder;
}

beforeEach(() => {
  vi.resetAllMocks();
  h.guard.mockResolvedValue({ ok: true, user: { id: "u1", idioma: "es" }, org: { orgId: ORG, role: "agent" } });
});

describe("recorrido real de respuestas rápidas", () => {
  it("lista la respuesta de la organización y la completa con el contacto", async () => {
    const modelo = { id: "tpl-1", organization_id: ORG, title: "Saludo", body: "Hola {{contact.name}}" };
    h.from.mockImplementation((table: string) => query(table === "message_templates" ? [modelo] : []));

    const respuesta = await GET(new NextRequest("http://localhost/api/v1/message-templates"));
    expect(respuesta.status).toBe(200);
    expect((await respuesta.json()).data[0].id).toBe("tpl-1");

    const deps = {
      organizationId: ORG,
      requestId: "req-1",
      supabase: {
        from: (table: string) => query(
          table === "message_templates" ? [modelo] : [{ id: "c1", organization_id: ORG, name: "Ana", phone_number: null, email: null }],
        ),
      },
    } as never;
    await expect(preencherModeloDeMensagem(deps, { templateId: "tpl-1", contactId: "c1" })).resolves.toMatchObject({
      texto: "Hola Ana",
      lacunas: [],
    });
  });

  it("no lista ni completa una respuesta de otra organización", async () => {
    const ajena = { id: "tpl-ajena", organization_id: "22222222-2222-4222-8222-222222222222", title: "Ajena", body: "Hola" };
    h.from.mockImplementation(() => query([ajena]));
    const lista = await (await GET(new NextRequest("http://localhost/api/v1/message-templates"))).json();
    expect(lista.data).toEqual([]);
    const deps = { organizationId: ORG, requestId: "req-2", supabase: { from: () => query([ajena]) } } as never;
    await expect(preencherModeloDeMensagem(deps, { templateId: "tpl-ajena" })).rejects.toMatchObject({ status: 404 });
  });
});
