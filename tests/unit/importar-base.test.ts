// @vitest-environment node
/**
 * Importador CRM Base → Conectado, sin base de datos: esquema conocido y plan.
 * Lo que escribe se prueba contra Postgres real en lrn/importar-base/importar-base.pgtest.ts.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { crearFixture } from "../../lrn/scripts/fixture-base";
import { ESQUEMA, leerBase, leerEsquema, planificar, slugify } from "../../lrn/scripts/importar-base-plan";

const MIGRACIONES = join(process.cwd(), "lrn/fixtures/base-migraciones");

describe("importar-base: esquema y plan", () => {
  let dir: string;
  let archivo: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "importar-base-"));
    archivo = join(dir, "base.sqlite");
    crearFixture(archivo, MIGRACIONES);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("el mapeo conoce cada tabla y columna del Base, y MAPEO.md las nombra", () => {
    const db = new DatabaseSync(archivo, { readOnly: true });
    const esquema = leerEsquema(db);
    db.close();
    const sinDestino = Object.entries(esquema).flatMap(([t, cols]) => cols.filter((c) => !ESQUEMA[t]?.includes(c)).map((c) => `${t}.${c}`));
    expect(sinDestino, "columnas del Base sin destino: agregalas a ESQUEMA y a MAPEO.md").toEqual([]);

    const mapeo = readFileSync(join(process.cwd(), "lrn/importar-base/MAPEO.md"), "utf8");
    const sinNombrar = Object.entries(esquema).flatMap(([t, cols]) => cols.filter((c) => !mapeo.includes(`\`${t}.${c}\``)).map((c) => `${t}.${c}`));
    expect(sinNombrar, "columnas que MAPEO.md no nombra").toEqual([]);
  });

  it("una tabla o columna nueva del Base se informa con cantidad", () => {
    const otra = join(dir, "nueva.sqlite");
    crearFixture(otra, MIGRACIONES);
    const db = new DatabaseSync(otra);
    db.exec("ALTER TABLE contacto ADD COLUMN apodo TEXT; UPDATE contacto SET apodo = 'x' WHERE id <= 2; CREATE TABLE factura (id INTEGER PRIMARY KEY); INSERT INTO factura VALUES (1), (2), (3);");
    db.close();
    expect(leerBase(otra).desconocido).toEqual(
      expect.arrayContaining([{ que: "columna contacto.apodo", cantidad: 2 }, { que: "tabla factura", cantidad: 3 }]),
    );
  });

  it("planifica sin perder nada en silencio", () => {
    const p = planificar(leerBase(archivo));
    expect(p.embudos.map((e) => e.slug)).toEqual(["base-ventas", "base-postventa"]);
    // dos etapas «ganada» en el mismo embudo: la segunda se fusiona en la primera
    const ventas = p.embudos[0]!.etapas;
    expect(ventas.filter((e) => e.won)).toHaveLength(1);
    expect(ventas.find((e) => e.nombre === "Cerrada con seña")?.fusionadaEn).toBe(3);
    expect(p.contactos.map((c) => c.baseId)).toEqual([1, 2, 3, 5]);
    expect(p.omitidos.map((o) => `${o.tabla}:${o.id}`).sort()).toEqual(["contacto:4", "oportunidad:7", "toque:11"]);
    const ana = p.contactos[0]!;
    expect(ana).toMatchObject({ telefono: "+5491123456789", email: "ana@ejemplo.com", nacimiento: "1990-03-14" });
    expect([...ana.tags].sort()).toEqual(["referido", "vip"]);
    expect(ana.customFields).toEqual({ zona: "Palermo", origen: "Instagram", cuenta: "Panadería Ñandú SRL", cuit: "30-12345678-9" });
    expect(ana.nota).toContain("Cuenta · rubro: Alimentos");
    expect(p.contactos[1]!.recomendadoPor).toBe(1);
    expect(p.contactos[2]!.nota).toContain("Teléfono (no se pudo normalizar): interno 22");
    expect(p.leads).toHaveLength(6);
    expect(p.leads.find((l) => l.baseId === 2)).toMatchObject({ estado: "won", etapaId: 3 });
    expect(p.leads.find((l) => l.baseId === 6)).toMatchObject({ estado: "lost", motivoPerdida: "Precio" });
    expect(p.leads.find((l) => l.baseId === 3)!.meta).toMatchObject({ base_moneda: "pesos" });
    expect(p.toques.filter((t) => t.tipo === "tarea").map((t) => [t.baseId, t.hora, t.hecho])).toEqual([
      [6, null, false], [7, null, true], [8, "10:30", false], [9, "09:00", false], [10, "16:00", true],
    ]);
    // presupuesto: 100.000 + 12 × 5.000 = 160.000, con 10 % de descuento
    expect(p.documentos.map((d) => d.tabla)).toEqual(["presupuesto", "recibo"]);
    expect(p.documentos[0]!.cuerpo).toContain("Total: ARS 144000.00");
  });

  it("slugify respeta el formato del Conectado", () => {
    expect(slugify("Cerrada con seña")).toBe("cerrada-con-sena");
    expect(slugify("¿?")).toMatch(/^[a-z0-9_-]{2,40}$/);
  });
});
