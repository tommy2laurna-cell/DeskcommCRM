import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { decodificarCsv, mapHeader, mapLinha, parseCsv } from "@/lib/contacts/csv";
import { csvDeLaOrganizacion, type Exportable } from "@/lib/exportar/csv-de-la-organizacion";

type Fila = Record<string, unknown>;

/** Imita a PostgREST: filtra, ordena y recorta a `tope` filas aunque le pidan más. */
function base(tablas: Record<string, Fila[]>, tope = 1000, fallaEnPagina = 0) {
  let paginas = 0;
  const db = {
    from: (tabla: string) => {
      let filas = tablas[tabla] ?? [];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((filas = filas.filter((f) => f[c] === v)), q),
        is: (c: string, v: unknown) => ((filas = filas.filter((f) => (f[c] ?? null) === v)), q),
        or: (filtro: string) => {
          const m = /^(\w+)\.gt\."([^"]+)",and\(\1\.eq\."\2",id\.gt\.([\w-]+)\)$/.exec(filtro);
          if (!m) throw new Error(`filtro inesperado: ${filtro}`);
          const [, col, valor, id] = m as unknown as [string, string, string, string];
          filas = filas.filter((f) => String(f[col]) > valor || (f[col] === valor && String(f.id) > id));
          return q;
        },
        order: () => q,
        limit: async (n: number) => {
          paginas++;
          if (paginas === fallaEnPagina) return { data: null, error: { message: "se cortó" } };
          const orden = "sent_at" in (filas[0] ?? {}) ? "sent_at" : "created_at";
          const clave = (f: Fila) => `${String(f[orden])}|${String(f.id)}`;
          return { data: [...filas].sort((a, b) => (clave(a) < clave(b) ? -1 : 1)).slice(0, Math.min(n, tope)), error: null };
        },
      };
      return q;
    },
  };
  return db as unknown as SupabaseClient;
}

async function bajar(db: SupabaseClient, que: Exportable, organizationId = "A") {
  let s = "";
  for await (const trozo of csvDeLaOrganizacion({
    db,
    organizationId,
    que,
    zona: "America/Argentina/Buenos_Aires",
    nombreDePersona: async (id) => `Vendedora ${id}`,
  }))
    s += trozo;
  return s;
}

const contacto = (n: number, extra: Fila = {}): Fila => ({
  id: `c${String(n).padStart(3, "0")}`,
  organization_id: "A",
  name: `Persona ${n}`,
  phone_number: "+5491155550100",
  email: null,
  tags: [],
  custom_fields: {},
  is_merged_into: null,
  created_at: "2026-12-01T12:00:00+00:00",
  ...extra,
});

describe("exportar los datos de una organización", () => {
  it("trae todas las filas aunque el servidor devuelva páginas más cortas y haya fechas repetidas", async () => {
    const contacts = Array.from({ length: 25 }, (_, i) => contacto(i));
    const lineas = (await bajar(base({ contacts }, 7), "contactos")).trim().split("\r\n");
    expect(lineas).toHaveLength(26);
    expect(new Set(lineas).size).toBe(26);
  });

  it("no mezcla organizaciones ni repite un contacto fusionado", async () => {
    const contacts = [contacto(1), contacto(2, { organization_id: "B", name: "Ajena" }), contacto(3, { is_merged_into: "c001", name: "Fusionada" })];
    const csv = await bajar(base({ contacts }), "contactos");
    expect(csv).toContain("Persona 1");
    expect(csv).not.toMatch(/Ajena|Fusionada/);
  });

  it("si la lectura falla a mitad de camino, la descarga falla: nunca un archivo incompleto", async () => {
    const contacts = Array.from({ length: 25 }, (_, i) => contacto(i));
    await expect(bajar(base({ contacts }, 7, 3), "contactos")).rejects.toThrow(/se cortó/);
  });

  it("no trae a quien se anonimizó, ni sus mensajes", async () => {
    const contacts = [contacto(1), contacto(2, { name: "Borrada", is_anonymized: true })];
    const mensaje = (id: string, body: string, is_anonymized: boolean): Fila => ({
      id, organization_id: "A", sent_at: "2026-12-01T12:00:00+00:00", direction: "inbound", type: "text", body, contacto: { name: "X", is_anonymized },
    });
    const messages = [mensaje("m1", "sigue acá", false), mensaje("m2", "secreto", true)];
    expect(await bajar(base({ contacts }), "contactos")).not.toContain("Borrada");
    const csv = await bajar(base({ messages }), "conversaciones");
    expect(csv).toContain("sigue acá");
    expect(csv).not.toContain("secreto");
    const crm_leads = [
      { id: "l1", organization_id: "A", created_at: "2026-12-01T12:00:00+00:00", title: "[anonimizado]", description: "llamar a Borrada", lost_reason: "Borrada se mudó", custom_fields: { dato: "de Borrada" }, value_cents: 150000, contacto: { is_anonymized: true } },
    ];
    const negocios = await bajar(base({ crm_leads }), "negocios");
    expect(negocios).toContain("1500");
    expect(negocios).not.toContain("Borrada");
  });

  it("el CSV de contactos se puede volver a importar", async () => {
    const contacts = [contacto(1, { name: "Ana; Gómez", email: "ana@ejemplo.com", birthdate: "1990-03-07", tags: ["vip", "zona sur"] })];
    const csv = decodificarCsv(new TextEncoder().encode(await bajar(base({ contacts }), "contactos")));
    if ("erro" in csv) throw new Error(csv.erro);
    const [encabezado, ...filas] = parseCsv(csv.texto);
    const leido = JSON.stringify(mapLinha(filas[0]!, mapHeader(encabezado!).indices));
    for (const dato of ["Ana; Gómez", "+5491155550100", "ana@ejemplo.com", "vip"]) expect(leido).toContain(dato);
  });

  it("negocios: importe con coma, etapa, responsable y campos propios; neutraliza fórmulas", async () => {
    const crm_leads = [
      {
        id: "l1", organization_id: "A", title: "=HYPERLINK(1)", status: "won", value_cents: 123450, currency: "ARS", owner_user_id: "u1",
        expected_close_date: "2026-12-31", closed_at: null, custom_fields: { patente: "AB123CD", vacio: "" }, tags: [], contact_id: "c1",
        created_at: "2026-12-01T02:30:00+00:00", contacto: { name: "Ana" }, etapa: { name: "Ganada" }, embudo: { name: "Ventas" },
      },
    ];
    const fila = (await bajar(base({ crm_leads }), "negocios")).split("\r\n")[1]!;
    expect(fila).toContain("'=HYPERLINK(1);Ana;;;Ventas;Ganada;Ganado;;1234,5;ARS;Vendedora u1;31/12/2026;");
    expect(fila).toContain("patente: AB123CD;30/11/2026 23:30;");
  });

  it("conversaciones: sentido, canal, quién respondió y saltos de línea", async () => {
    const m = (id: string, extra: Fila) => ({
      id, organization_id: "A", conversation_id: "v1", contact_id: "c1", type: "text", contacto: { display_name: "Ana" },
      canal: { platform: "instagram" }, sent_at: `2026-12-01T12:00:0${id.slice(1)}+00:00`, ...extra,
    });
    const messages = [
      m("m1", { direction: "inbound", body: "hola\n¿precio?", sent_via: "external_device" }),
      m("m2", { direction: "outbound", body: "Hola Ana", sent_via: "user", sent_by_user_id: "u1" }),
    ];
    const csv = await bajar(base({ messages }), "conversaciones");
    expect(csv).toContain('01/12/2026 09:00;Ana;;Instagram;Recibido;;;text;"hola\n¿precio?"');
    expect(csv).toContain("Instagram;Enviado;CRM;Vendedora u1;text;Hola Ana");
  });
});
