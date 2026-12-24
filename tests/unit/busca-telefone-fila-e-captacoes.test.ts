/**
 * La cola de seguimientos y los leads captados buscan el teléfono por sus dígitos,
 * igual que Contactos y la bandeja: lo guardado es E.164 y la persona lo escribe
 * con espacios, guiones o el 15.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ filtros: [] as string[] }));

vi.mock("@/lib/supabase/server", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain: any = {};
  for (const m of ["select", "eq", "order", "limit", "gte", "lte", "is", "in"]) chain[m] = () => chain;
  chain.or = (expr: string) => {
    estado.filtros.push(expr);
    return chain;
  };
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return { createClient: async () => ({ from: () => chain }) };
});
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: "u-1", idioma: "es" },
    org: { orgId: "11111111-1111-4111-8111-111111111111" },
  }),
}));

import { NextRequest } from "next/server";
import { GET as cola } from "@/app/api/v1/ai/followups/queue/route";
import { GET as captaciones } from "@/app/api/v1/lead-captures/route";

const RUTAS = [
  { nombre: "cola de seguimientos", get: cola, columna: "phone_number" },
  { nombre: "leads captados", get: captaciones, columna: "captured_phone" },
];

beforeEach(() => {
  estado.filtros.length = 0;
});

describe.each(RUTAS)("$nombre", ({ get, columna }) => {
  async function filtro(q: string): Promise<string> {
    const res = await get(new NextRequest(`http://local.test/x?q=${encodeURIComponent(q)}`));
    expect(res.status).toBe(200);
    return estado.filtros[0] ?? "";
  }

  /** ¿Algún patrón de teléfono del filtro encuentra este número guardado? */
  const encuentra = (f: string, guardado: string) =>
    f
      .split(",")
      .filter((r) => r.startsWith(`${columna}.ilike.%`))
      .some((r) => guardado.includes(r.slice(`${columna}.ilike.%`.length, -1)));

  it.each(["4444-7777", "11 4444 7777", "011 15 4444-7777", "+54 9 11 4444-7777"])(
    "«%s» encuentra +5491144447777",
    async (q) => {
      expect(encuentra(await filtro(q), "+5491144447777")).toBe(true);
    },
  );

  it("un correo con números no agrega búsqueda por dígitos", async () => {
    const ramas = (await filtro("ana20261234@ejemplo.test")).split(",");
    expect(ramas.filter((r) => r.startsWith(columna))).toHaveLength(1);
  });

  it("la búsqueda por nombre sigue igual", async () => {
    expect(await filtro("Ana")).toContain("name.ilike.%Ana%");
  });
});
