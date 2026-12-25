import { execFileSync } from "node:child_process";

import { beforeAll, describe, expect, it } from "vitest";

/** Anonimizar un contacto limpia sus notas (migración 0306) y no toca las de otros. */

const container = process.env.TEST_DB_CONTAINER;
if (!container) throw new Error("TEST_DB_CONTAINER not set — corré con `pnpm test:db`");
const containerName: string = container;

function sql(script: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", containerName, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-tA", "-f", "-"],
    { input: script, encoding: "utf8" },
  ).trim();
}

const ORG = "7a5f0306-0000-4000-8000-00000000000a";
const ALVO = "7a5f0306-2222-4000-8000-000000000001";
const VECINO = "7a5f0306-2222-4000-8000-000000000002";

const notas = (contacto: string) =>
  sql(`select headline || '|' || body || '|' || coalesce(embedding::text, 'null')
         from public.lead_notes where contact_id = '${contacto}' order by headline;`).split("\n");

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'notas-lgpd', 'Notas LGPD', 'Notas LGPD') on conflict (id) do nothing;
    delete from public.lead_notes where organization_id = '${ORG}';
    delete from public.contacts where organization_id = '${ORG}';
    insert into public.contacts (id, organization_id, name) values
      ('${ALVO}', '${ORG}', 'Maria Silva'), ('${VECINO}', '${ORG}', 'Joao Pereira');
    insert into public.lead_notes (organization_id, contact_id, headline, body, embedding)
      select '${ORG}', id, h, 'Llamar a ' || name || ' al 351 555 0100', '[0.1]'::jsonb
        from public.contacts, unnest(array['Base c12 · ' || name, 'Prefiere a ' || name]) h
       where organization_id = '${ORG}';
  `);
});

describe("anonimizar alcanza las notas del contacto", () => {
  it("control: antes se lee el nombre", () => {
    expect(notas(ALVO)).toHaveLength(2);
    expect(notas(ALVO).join()).toContain("Maria");
  });

  it("limpia titular, cuerpo y vector; deja el prefijo del importador", () => {
    sql(`select public.fn_lgpd_cascade_redact_contact('${ORG}', '${ALVO}', gen_random_uuid());`);
    expect(notas(ALVO)).toEqual([
      "Base c12 · Nota anonimizada|Nota anonimizada|null",
      "Nota anonimizada|Nota anonimizada|null",
    ]);
  });

  it("no toca las notas de otro contacto", () => {
    expect(notas(VECINO)).toHaveLength(2);
    expect(notas(VECINO).join()).toContain("Joao");
  });
});
