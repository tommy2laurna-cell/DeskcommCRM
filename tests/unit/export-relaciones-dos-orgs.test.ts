// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { collectExportData } from "@/lib/lgpd/export-collector";

/**
 * Peor caso: las dos organizaciones tienen filas en todas las tablas con el MISMO contact_id.
 * Lo único que las separa es el filtro por organización de cada consulta.
 */
const CONTACT = "contact-shared";
const read = new Set<string>();
const unscoped = new Set<string>();

function row(table: string, org: string): Record<string, unknown> {
  const known: Record<string, unknown> = {
    id: table === "organizations" ? org : table === "contacts" ? CONTACT : `${table}-${org}`,
    organization_id: org,
    contact_id: CONTACT,
    consent: { marketing: { granted: true, source: `fixture-${table}-${org}` } },
    source_metadata: {},
    metadata: {},
    payload: {},
    created_at: "2030-01-01T00:00:00Z",
  };
  // Cada columna que nadie definió lleva la marca de su organización: si se filtra, se ve en la salida.
  return new Proxy(known, {
    get: (target, key) =>
      typeof key !== "string" || key in target || key === "then" || key === "toJSON"
        ? target[key as string]
        : `fixture-${table}-${org}`,
  });
}

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      read.add(table);
      let rows = ["A", "B"].map((org) => row(table, org));
      let scoped = table === "organizations";
      const result = () => {
        if (!scoped) unscoped.add(table);
        return { data: rows, count: rows.length, error: null };
      };
      const query = {
        select: () => query,
        order: () => query,
        or: () => query,
        in: () => query,
        is: () => query,
        not: () => query,
        gte: () => query,
        range: () => query,
        limit: () => query,
        eq(key: string, value: unknown) {
          if (key === "organization_id") scoped = true;
          if (["id", "organization_id", "contact_id"].includes(key)) rows = rows.filter((r) => r[key] === value);
          return query;
        },
        maybeSingle: async () => ({ data: result().data[0] ?? null, error: null }),
        then: (ok: (value: unknown) => unknown, bad?: (reason: unknown) => unknown) =>
          Promise.resolve(result()).then(ok, bad),
      };
      return query;
    },
  }),
}));

describe("exportación con relaciones en dos organizaciones ficticias", () => {
  beforeEach(() => {
    read.clear();
    unscoped.clear();
  });

  it.each([
    ["A", "B", { contactId: CONTACT, externalCustomerId: null }],
    ["B", "A", { contactId: CONTACT, externalCustomerId: null }],
    ["B", "A", { contactId: null, externalCustomerId: "ext" }],
  ])("la de %s no trae nada de %s (%o)", async (org, other, who) => {
    const output = JSON.stringify(await collectExportData({ organizationId: org, requestId: "test", ...who }));
    expect([...unscoped]).toEqual([]);
    expect(output).not.toMatch(new RegExp(`(fixture-)?[a-z_]+-${other}\\b`));
    // Control positivo: cada tabla consultada aporta sus propios datos, así que la ausencia de arriba dice algo.
    const mute = [...read].filter((table) => !output.includes(`${table}-${org}`));
    expect(mute).toEqual([]);
  });
});
