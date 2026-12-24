// Lee el esquema (columnas, tipos, PK, UNIQUE y FK) de supabase/baseline.sql + supabase/migrations/*.sql.
// Solo stdlib. No ejecuta SQL: es un parser tolerante para que el Supabase falso sepa resolver embeds.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ident = (s) => s.trim().replace(/^"(.*)"$/, "$1");

// Parte `texto` por comas de primer nivel (fuera de paréntesis y comillas).
function partirComas(texto) {
  const out = [];
  let prof = 0, ini = 0, q = null;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === "(") prof++;
    else if (c === ")") prof--;
    else if (c === "," && prof === 0) { out.push(texto.slice(ini, i)); ini = i + 1; }
  }
  out.push(texto.slice(ini));
  return out.map((s) => s.trim()).filter(Boolean);
}

function listaCols(s) {
  return s.split(",").map(ident).filter(Boolean);
}

const NOMBRE = String.raw`(?:"?public"?\.)?"?([A-Za-z0-9_]+)"?`;

function tipoDe(resto) {
  const r = resto.trim().toLowerCase();
  if (/^"?(uuid)"?/.test(r)) return "uuid";
  if (/^("?(integer|int|bigint|smallint|numeric|real|double precision|serial|bigserial)"?)/.test(r)) return "number";
  if (/^"?boolean"?/.test(r)) return "boolean";
  if (/^"?jsonb?"?/.test(r)) return "json";
  if (/^"?timestamp|^"?date"?|^"?time"?/.test(r)) return "date";
  if (/\[\]/.test(r.split(/\s(default|not|null|check|references|primary|unique)\b/)[0])) return "array";
  return "text";
}

function tabla(esq, nombre) {
  return (esq[nombre] ??= { cols: new Map(), pk: [], uniques: [], fks: [] });
}

function aplicarItem(esq, nombreTabla, item) {
  const t = tabla(esq, nombreTabla);
  let m;
  // constraint a nivel de tabla
  const sinCon = item.replace(/^CONSTRAINT\s+"?[A-Za-z0-9_]+"?\s+/i, "");
  const nomCon = (/^CONSTRAINT\s+"?([A-Za-z0-9_]+)"?/i.exec(item) ?? [])[1];
  if ((m = /^PRIMARY KEY\s*\(([^)]*)\)/i.exec(sinCon))) { t.pk = listaCols(m[1]); return; }
  if ((m = /^UNIQUE\s*\(([^)]*)\)/i.exec(sinCon))) { t.uniques.push(listaCols(m[1])); return; }
  if ((m = new RegExp(String.raw`^FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s+${NOMBRE}\s*\(([^)]*)\)`, "i").exec(sinCon))) {
    t.fks.push({ name: nomCon ?? `${nombreTabla}_${listaCols(m[1]).join("_")}_fkey`, cols: listaCols(m[1]), refTable: m[2], refCols: listaCols(m[3]) });
    return;
  }
  if (/^(CHECK|EXCLUDE|CONSTRAINT)/i.test(item)) return;
  // columna
  if ((m = /^("?[A-Za-z0-9_]+"?)\s+(.*)$/s.exec(item))) {
    const col = ident(m[1]);
    const resto = m[2];
    t.cols.set(col, tipoDe(resto));
    if (/\bPRIMARY KEY\b/i.test(resto)) t.pk = [col];
    else if (/\bUNIQUE\b/i.test(resto)) t.uniques.push([col]);
    const r = new RegExp(String.raw`REFERENCES\s+${NOMBRE}\s*(?:\(([^)]*)\))?`, "i").exec(resto);
    if (r) t.fks.push({ name: `${nombreTabla}_${col}_fkey`, cols: [col], refTable: r[1], refCols: r[2] ? listaCols(r[2]) : ["id"] });
  }
}

function leerSql(esq, sql) {
  sql = sql.replace(/--[^\n]*/g, "");
  // CREATE TABLE
  const reCreate = new RegExp(String.raw`CREATE\s+TABLE\s+(?:IF NOT EXISTS\s+)?${NOMBRE}\s*\(`, "gi");
  let m;
  while ((m = reCreate.exec(sql))) {
    let prof = 1, i = reCreate.lastIndex;
    for (; i < sql.length && prof > 0; i++) { if (sql[i] === "(") prof++; else if (sql[i] === ")") prof--; }
    const cuerpo = sql.slice(reCreate.lastIndex, i - 1);
    for (const item of partirComas(cuerpo)) aplicarItem(esq, m[1], item);
    reCreate.lastIndex = i;
  }
  // ALTER TABLE ... ADD ...
  const reAlter = new RegExp(String.raw`ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF EXISTS\s+)?${NOMBRE}\s+((?:ADD|DROP|ALTER|ENABLE|DISABLE|OWNER|FORCE|RENAME)[\s\S]*?);`, "gi");
  while ((m = reAlter.exec(sql))) {
    for (const acc of partirComas(m[2])) {
      let a;
      if ((a = /^ADD\s+COLUMN\s+(?:IF NOT EXISTS\s+)?([\s\S]*)$/i.exec(acc))) aplicarItem(esq, m[1], a[1]);
      else if ((a = /^ADD\s+(CONSTRAINT[\s\S]*)$/i.exec(acc))) aplicarItem(esq, m[1], a[1]);
      else if ((a = /^ADD\s+(FOREIGN KEY[\s\S]*|PRIMARY KEY[\s\S]*|UNIQUE[\s\S]*)$/i.exec(acc))) aplicarItem(esq, m[1], a[1]);
      else if ((a = /^DROP\s+COLUMN\s+(?:IF EXISTS\s+)?"?([A-Za-z0-9_]+)"?/i.exec(acc))) tabla(esq, m[1]).cols.delete(a[1]);
    }
  }
}

export function cargarEsquema(raiz) {
  const esq = {};
  leerSql(esq, readFileSync(join(raiz, "supabase/baseline.sql"), "utf8"));
  const dir = join(raiz, "supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    leerSql(esq, readFileSync(join(dir, f), "utf8"));
  }
  return esq;
}
