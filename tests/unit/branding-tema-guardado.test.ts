import { isDeepStrictEqual } from "node:util";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Guardar el tema de la organización — lo que se puede probar SIN Postgres.
 *
 * `fn_definir_marca_da_organizacao` (SQL 0158) REEMPLAZA `settings.branding` y solo preserva `logo_path`. Acá no hay base
 * para correr el SQL real: `fnDefinirMarca` de abajo es un MODELO en JS de esa función (misma regla, leída de la
 * migración), y los tests prueban que lo que mandan las acciones, pasado por ese modelo, no pierde nada. Que el modelo y
 * el SQL real coincidan lo vigilan `tests/invariants/marca-*.test.ts`, que necesitan Postgres y NO corrieron.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON suelto de prueba: se le meten formas inválidas a propósito
type Settings = Record<string, any>;
const bd = new Map<string, Settings>();
const llamadas: { fn: string; args: Settings }[] = [];

/** Modelo de la 0158: `p_marca || {logo_path}`; `null` = limpiar (conserva el logo si hay). */
function fnDefinirMarca(settings: Settings, pMarca: Record<string, unknown> | null): Settings {
  const logo = settings.branding?.logo_path;
  if (pMarca === null) {
    const { branding: _b, ...resto } = settings;
    return logo ? { ...resto, branding: { logo_path: logo } } : resto;
  }
  return { ...settings, branding: { ...pMarca, ...(logo ? { logo_path: logo } : {}) } };
}

let sesion: { userId: string; orgId: string; role: "admin" | "manager" | "agent"; platform?: boolean } | null;
let mfaPendiente = false;

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ supportWriteError: () => null }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: async () => (sesion ? { id: sesion.userId, is_platform_admin: !!sesion.platform, support: null } : null),
  resolveActiveOrg: async () => (sesion ? { orgId: sesion.orgId, role: sesion.role } : null),
  mfaEmDivida: async () => mfaPendiente,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: bd.has(id) ? { settings: bd.get(id) } : null, error: null }) }) }),
    }),
    rpc: async (fn: string, args: { p_org: string; p_actor: string; p_marca: Record<string, unknown> | null; p_leido: unknown }) => {
      llamadas.push({ fn, args });
      if (!bd.has(args.p_org)) return { data: 0, error: null };
      // Modelo de la 0303: lo que leyó la pantalla contra lo que hay ahora.
      if (!isDeepStrictEqual(args.p_leido, brandingActual(bd.get(args.p_org))))
        return { data: null, error: { code: "P0001", message: "marca_cambio_mientras_tanto" } };
      bd.set(args.p_org, fnDefinirMarca(bd.get(args.p_org)!, args.p_marca));
      return { data: 1, error: null };
    },
  }),
}));

import { updateMarcaDaOrganizacao } from "@/app/actions/settings/updateMarcaDaOrganizacao";
import { updateTemaDaOrganizacao } from "@/app/actions/settings/updateTemaDaOrganizacao";
import { brandingActual, brandingLeido, marcaConNombreYColor, marcaConTema } from "@/lib/branding/tema/guardado";
import { aObjeto, defecto } from "@/lib/branding/tema/esquema";
import { salidaDeLaMarcaDeLaOrganizacion, resolverMarcaDaOrganizacao } from "@/lib/branding/organizacao";

const TEMA = aObjeto({ ...defecto(), nombre: "Astillero", forma: "recta", densidad: "compacta", colores: { acento: "#0f5c73", grises: { matiz: 220, tinte: "medio" } } });
const ORG_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const ORG_B = "bbbbbbbb-0000-4000-8000-00000000000b";

beforeEach(() => {
  bd.clear();
  llamadas.length = 0;
  mfaPendiente = false;
  sesion = { userId: "u-admin", orgId: ORG_A, role: "admin" };
  bd.set(ORG_A, { visibility_mode: "own", branding: { app_name: "Acme", accent_hex: "#2563eb", logo_path: `${ORG_A}/logo.png` } });
  bd.set(ORG_B, { visibility_mode: "all", branding: { app_name: "Otra", accent_hex: "#dc2626" } });
});

describe("dos administradores a la vez", () => {
  it("el segundo recibe el aviso y no pisa lo del primero, en las dos acciones", async () => {
    const visto = brandingLeido(bd.get(ORG_A));
    expect(await updateMarcaDaOrganizacao({ app_name: "Primera", accent_hex: null }, visto)).toEqual({ ok: true });
    const antes = structuredClone(bd.get(ORG_A));
    expect(await updateTemaDaOrganizacao(TEMA, visto)).toEqual({ ok: false, error: "branding_conflict" });
    expect(await updateMarcaDaOrganizacao({ app_name: "Segunda", accent_hex: null }, visto)).toEqual({ ok: false, error: "branding_conflict" });
    expect(await updateTemaDaOrganizacao(TEMA, "no es json")).toEqual({ ok: false, error: "branding_conflict" });
    expect(bd.get(ORG_A)).toEqual(antes);
    expect(await updateTemaDaOrganizacao(TEMA, brandingLeido(antes))).toEqual({ ok: true });
  });
});

describe("guardar el tema conserva nombre, color y logo (y las demás claves de settings)", () => {
  it("la acción de tema manda todo junto y el resultado conserva lo que había", async () => {
    expect(await updateTemaDaOrganizacao(TEMA)).toEqual({ ok: true });
    const a = bd.get(ORG_A)!;
    expect(a.branding).toMatchObject({ app_name: "Acme", accent_hex: "#2563eb", logo_path: `${ORG_A}/logo.png`, tema: TEMA });
    expect(a.visibility_mode).toBe("own");
    // y lo que se mandó NO lleva `logo_path`: la función SQL lo preserva sola
    expect(llamadas[0]!.args.p_marca).not.toHaveProperty("logo_path");
  });

  it("guardar nombre y color conserva el tema", async () => {
    await updateTemaDaOrganizacao(TEMA);
    expect(await updateMarcaDaOrganizacao({ app_name: "Acme 2", accent_hex: "#FFF" })).toEqual({ ok: true });
    expect(bd.get(ORG_A)!.branding).toMatchObject({ app_name: "Acme 2", accent_hex: "#ffffff", tema: TEMA, logo_path: `${ORG_A}/logo.png` });
  });

  it("limpiar nombre y color conserva el tema; sin tema borra la marca (y el logo sigue)", async () => {
    await updateTemaDaOrganizacao(TEMA);
    await updateMarcaDaOrganizacao({ app_name: null, accent_hex: null });
    expect(bd.get(ORG_A)!.branding).toMatchObject({ tema: TEMA, logo_path: `${ORG_A}/logo.png` });
    expect(bd.get(ORG_A)!.branding.app_name ?? null).toBeNull();

    await updateTemaDaOrganizacao(null);
    expect(bd.get(ORG_A)!.branding).toEqual({ logo_path: `${ORG_A}/logo.png` });
    expect(llamadas.at(-1)!.args.p_marca).toBeNull();
  });

  it("volver a lo de fábrica borra SOLO el tema", async () => {
    await updateTemaDaOrganizacao(TEMA);
    expect(await updateTemaDaOrganizacao(null)).toEqual({ ok: true });
    const b = bd.get(ORG_A)!.branding;
    expect(b).not.toHaveProperty("tema");
    expect(b).toMatchObject({ app_name: "Acme", accent_hex: "#2563eb", logo_path: `${ORG_A}/logo.png` });
  });

  it("las funciones puras: ninguna pierde claves ajenas ni el tema", () => {
    const settings = { branding: { app_name: "X", accent_hex: "#112233", logo_path: "p/l.png", futuro: { a: 1 }, tema: TEMA } };
    expect(marcaConNombreYColor(settings, { app_name: "Y", accent_hex: null }, { id: "u", ahora: "t" })).toMatchObject({ app_name: "Y", futuro: { a: 1 }, tema: TEMA });
    expect(marcaConTema(settings, null)).toMatchObject({ app_name: "X", futuro: { a: 1 } });
    expect(marcaConTema(settings, null)).not.toHaveProperty("tema");
    expect(marcaConTema(settings, null)).not.toHaveProperty("logo_path");
    expect(marcaConTema({}, null)).toBeNull();
    expect(marcaConNombreYColor({}, { app_name: null, accent_hex: null }, { id: "u", ahora: "t" })).toBeNull();
  });
});

describe("permisos y validación del servidor", () => {
  it("un miembro que no es admin no guarda: ni tema ni marca, y no se toca la base", async () => {
    for (const role of ["manager", "agent"] as const) {
      sesion = { userId: "u-x", orgId: ORG_A, role };
      expect(await updateTemaDaOrganizacao(TEMA)).toMatchObject({ ok: false, error: "forbidden_role" });
      expect(await updateTemaDaOrganizacao(null)).toMatchObject({ ok: false, error: "forbidden_role" });
      expect(await updateMarcaDaOrganizacao({ app_name: "Hack", accent_hex: null })).toMatchObject({ ok: false, error: "forbidden_role" });
    }
    expect(llamadas).toEqual([]);
    expect(bd.get(ORG_A)!.branding.tema).toBeUndefined();
  });

  it("sin sesión, sin organización o con el segundo factor pendiente: rechazo", async () => {
    sesion = null;
    expect(await updateTemaDaOrganizacao(TEMA)).toMatchObject({ error: "unauthenticated" });
    sesion = { userId: "u", orgId: ORG_A, role: "admin" };
    mfaPendiente = true;
    expect(await updateTemaDaOrganizacao(TEMA)).toMatchObject({ error: "mfa_required" });
    expect(llamadas).toEqual([]);
  });

  it("el servidor valida con el estricto: lista todos los problemas y no guarda nada", async () => {
    const r = await updateTemaDaOrganizacao({ ...TEMA, forma: "x", densidad: "y", colores: { acento: "rojo", grises: { matiz: 1, tinte: "leve" } } });
    expect(r).toMatchObject({ ok: false, error: "validation_failed" });
    if (r.ok === false) expect(r.problemas?.length).toBeGreaterThanOrEqual(3);
    expect(await updateTemaDaOrganizacao({ formato: 2 })).toMatchObject({ ok: false });
    expect(await updateTemaDaOrganizacao("texto")).toMatchObject({ ok: false });
    expect(await updateTemaDaOrganizacao({ ...TEMA, extra: "x".repeat(500 * 1024) })).toMatchObject({ ok: false });
    expect(llamadas).toEqual([]);
  });

  it("lo que se guarda es lo que devuelve el validador, no lo que mandó el cliente", async () => {
    await updateTemaDaOrganizacao({ ...TEMA, colores: { acento: "#0F5C73", grises: { matiz: 220, tinte: "medio" } }, logo: null });
    expect(bd.get(ORG_A)!.branding.tema.colores.acento).toBe("#0f5c73");
  });

  it("el id de organización sale de la sesión: ningún campo del cliente lo cambia", async () => {
    await updateTemaDaOrganizacao({ ...TEMA, organization_id: ORG_B, p_org: ORG_B, orgId: ORG_B });
    expect(llamadas.every((l) => l.args.p_org === ORG_A)).toBe(true);
    expect(bd.get(ORG_B)!.branding.tema).toBeUndefined();
    expect(bd.get(ORG_B)!.branding.app_name).toBe("Otra");
  });

  it("organización A no ve ni cambia el tema de B", async () => {
    await updateTemaDaOrganizacao(TEMA); // A
    sesion = { userId: "u-b", orgId: ORG_B, role: "admin" };
    await updateMarcaDaOrganizacao({ app_name: "Otra 2", accent_hex: "#dc2626" }); // B guarda su marca
    expect(bd.get(ORG_B)!.branding.tema).toBeUndefined(); // B no heredó el tema de A
    expect(bd.get(ORG_A)!.branding.tema).toEqual(TEMA); // y A sigue con el suyo
    // lo que se renderiza: B sin tema = salida de siempre; A con tema = bloque con su forma
    const salida = (id: string) => {
      const settings = bd.get(id)!;
      return salidaDeLaMarcaDeLaOrganizacion(settings, resolverMarcaDaOrganizacao(settings, null, {}));
    };
    expect(salida(ORG_A).css).toContain("--radius-md: 3px;");
    expect(salida(ORG_B).css ?? "").not.toContain("--radius-md");
    expect(salida(ORG_B).attrs).toEqual({});
  });
});
