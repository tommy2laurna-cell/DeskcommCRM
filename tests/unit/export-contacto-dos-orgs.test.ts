// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { collectExportData } from "@/lib/lgpd/export-collector";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      const rows = ["A", "B"].map((org) => ({
        id: table === "organizations" ? org : "contact-" + org,
        organization_id: org,
        name: "fixture-" + org,
        display_name: "fixture-" + org,
      }));
      const filters = new Map<string, string>();
      return {
        select() { return this; },
        eq(key: string, value: string) { filters.set(key, value); return this; },
        maybeSingle() {
          const data = rows.find((row) =>
            [...filters].every(([key, value]) => row[key as keyof typeof row] === value));
          return { data: data ?? null, error: null };
        },
        order() { return this; },
        or() { return this; },
        in() { return this; },
        range() { return this; },
        limit() { return this; },
        data: [],
        count: 0,
        error: null,
      };
    },
  }),
}));

describe("exportación de contacto entre dos organizaciones ficticias", () => {
  it.each([["A", "B"], ["B", "A"]])("separa %s de %s", async (org, other) => {
    const args = { organizationId: org, requestId: "test", externalCustomerId: null };
    const own = await collectExportData({ ...args, contactId: "contact-" + org });
    expect(own.contact?.name).toBe("fixture-" + org);
    const foreign = await collectExportData({ ...args, contactId: "contact-" + other });
    expect(foreign.contact).toBeNull();
    expect(JSON.stringify(foreign)).not.toContain("fixture-" + other);
    expect(foreign.no_local_footprint).toBe(true);
  });
});
