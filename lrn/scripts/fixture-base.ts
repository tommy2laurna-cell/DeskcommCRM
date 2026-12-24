/**
 * Genera una base del CRM Base de ejemplo (datos ficticios): aplica SUS migraciones y carga datos que tocan
 * cada caso del mapeo.
 *
 *   npx tsx lrn/scripts/fixture-base.ts <salida.sqlite> [carpeta-de-migraciones]
 *
 * Por defecto usa lrn/fixtures/base-migraciones: copia de src-tauri/migrations del CRM Base (0001 a 0004).
 * Al sumar una migración al Base, copiala ahí: el test del esquema obliga a decidir el destino de lo nuevo.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";

const TEMA = JSON.stringify({ formato: 1, nombre: "Vino", modo: "claro", colores: { acento: "#710014", grises: { matiz: 20, tinte: "leve" } } });

export function crearFixture(salida: string, migraciones: string): void {
  if (fs.existsSync(salida)) fs.rmSync(salida);
  const db = new DatabaseSync(salida);
  const archivos = fs.readdirSync(migraciones).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  if (archivos.length === 0) throw new Error(`Sin migraciones en ${migraciones}`);
  for (const f of archivos) db.exec(fs.readFileSync(path.join(migraciones, f), "utf8"));
  db.exec(`
    INSERT INTO embudo(id, nombre, orden) VALUES (2, 'Postventa', 2);
    INSERT INTO etapa(id, nombre, orden, color, dias_estancada, embudo_id) VALUES
      (1, 'Nuevo', 1, '#3366CC', 5, 1), (2, 'Propuesta enviada', 2, NULL, 7, 1);
    INSERT INTO etapa(id, nombre, orden, cierre, embudo_id) VALUES
      (3, 'Ganada', 3, 'ganada', 1), (4, 'Cerrada con seña', 4, 'ganada', 1), (5, 'Perdida', 5, 'perdida', 1);
    INSERT INTO etapa(id, nombre, orden, embudo_id) VALUES (6, 'Reclamo', 1, 2);
    INSERT INTO etapa(id, nombre, orden, cierre, embudo_id) VALUES (7, 'Resuelto', 2, 'ganada', 2);

    INSERT INTO cuenta(id, nombre, cuit, telefono, notas, extra) VALUES
      (1, 'Panadería Ñandú SRL', '30-12345678-9', '011 4444-5555', 'Paga a 30 días', '{"rubro":"Alimentos"}'),
      (2, 'Cuenta sin contactos', NULL, NULL, NULL, '{}');
    INSERT INTO contacto(id, cuenta_id, nombre, telefono, email, notas, extra, nacimiento, origen) VALUES
      (1, 1, 'Ana Álvarez', '011 15 2345-6789', 'Ana@Ejemplo.com', 'Prefiere WhatsApp', '{"zona":"Palermo"}', '1990-03-14', 'Instagram'),
      (2, NULL, 'Bruno Díaz', '+54 9 351 555 0101', NULL, NULL, '{}', NULL, NULL),
      (3, NULL, 'Carla Gómez', 'interno 22', 'carla@ejemplo.com', NULL, '{}', NULL, NULL),
      (4, NULL, 'Diego Pérez', NULL, NULL, NULL, '{}', NULL, NULL),
      (5, NULL, 'Elena (borrada con oportunidad viva)', '0221 15 555-0000', NULL, NULL, '{}', NULL, NULL);
    UPDATE contacto SET recomendado_por = 1 WHERE id = 2;
    UPDATE contacto SET borrado = '2026-10-01T10:00:00Z' WHERE id IN (4, 5);

    INSERT INTO etiqueta(id, nombre, tono) VALUES (1, 'VIP', 5), (2, 'Referido', 2), (3, 'Sin uso', 1);
    INSERT INTO contacto_etiqueta VALUES (1, 1), (1, 2), (2, 2);
    INSERT INTO oportunidad(id, contacto_id, titulo, etapa_id, monto_centavos, moneda, extra) VALUES
      (1, 1, 'Web institucional', 2, 12000000, 'ARS', '{"plazo":"30 días"}'),
      (2, 2, 'Mantenimiento', 4, 4500000, 'ARS', '{}'),
      (3, 2, 'Rediseño de logo', 1, NULL, 'pesos', '{}'),
      (4, 3, 'Landing', 3, 80000, 'USD', '{}'),
      (5, 5, 'Reclamo de entrega', 6, NULL, 'ARS', '{}');
    INSERT INTO oportunidad(id, contacto_id, titulo, etapa_id, motivo_perdida) VALUES (6, 3, 'Tienda online', 5, 'Precio');
    INSERT INTO oportunidad(id, contacto_id, titulo, etapa_id) VALUES (7, 1, 'Oportunidad borrada', 1);
    UPDATE oportunidad SET borrada = '2026-10-02T10:00:00Z' WHERE id = 7;
    INSERT INTO oportunidad_etiqueta VALUES (1, 1);

    INSERT INTO toque(id, contacto_id, oportunidad_id, tipo, texto) VALUES
      (1, 1, 1, 'nota', 'Pidió presupuesto con dominio incluido'), (2, 1, NULL, 'llamada', 'Llamó para confirmar la reunión'),
      (3, 2, 2, 'whatsapp', 'Mandé el contrato'), (4, 3, 6, 'mail', 'Respondió que es caro'), (5, 2, NULL, 'reunion', 'Reunión en Córdoba'),
      (11, 4, NULL, 'nota', 'Nota de un contacto borrado');
    INSERT INTO toque(id, contacto_id, oportunidad_id, tipo, texto, vence) VALUES
      (6, 1, 1, 'tarea', 'Mandar propuesta v2', '2026-11-20'), (7, 2, 2, 'tarea', 'Cobrar la seña', '2026-10-30');
    UPDATE toque SET hecho = '2026-10-31T09:00:00Z' WHERE id = 7;
    INSERT INTO toque(id, contacto_id, tipo, texto, vence, hora, duracion_min) VALUES
      (8, 1, 'tarea', 'Turno de revisión', '2099-05-10', '10:30', 45),
      (9, 2, 'tarea', 'Turno viejo sin marcar', '2026-01-10', '09:00', NULL),
      (10, 3, 'tarea', 'Turno atendido', '2026-02-12', '16:00', 60);
    UPDATE toque SET hecho = '2026-02-12T20:00:00Z' WHERE id = 10;

    INSERT INTO presupuesto(id, oportunidad_id, numero, emitido, vence, descuento_bp, notas) VALUES (1, 1, 1, '2026-11-01', '2026-11-15', 1000, 'En dos pagos');
    INSERT INTO presupuesto_item(id, presupuesto_id, orden, descripcion, cantidad_milesimas, precio_centavos) VALUES
      (1, 1, 1, 'Diseño', 1000, 10000000), (2, 1, 2, 'Hosting (meses)', 12000, 500000);
    INSERT INTO recibo(id, oportunidad_id, numero, fecha, concepto, monto_centavos, medio) VALUES (1, 2, 1, '2026-10-30', 'Seña', 1500000, 'Transferencia');

    INSERT INTO lista(sobre, nombre, filtros) VALUES ('contactos', 'Clientes de Palermo', '{"cumpleDias":7}');
    INSERT INTO ajuste(clave, valor) VALUES ('apariencia', '${TEMA}'), ('clave_hash', 'hash-ficticio-no-exportar');
  `);
  db.close();
}

if (process.argv[1]?.endsWith("fixture-base.ts")) {
  const [salida, mig] = process.argv.slice(2);
  if (!salida) throw new Error("Uso: fixture-base.ts <salida.sqlite> [carpeta-de-migraciones]");
  crearFixture(salida, mig ?? path.join(process.cwd(), "lrn/fixtures/base-migraciones"));
  process.stdout.write(`Fixture escrito en ${salida}\n`);
}
