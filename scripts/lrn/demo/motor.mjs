// Mini PostgREST en memoria: lo justo de /rest/v1 que consume la app (select con embeds, filtros,
// orden, límites, count, insert/upsert/update/delete). NO modela RLS, triggers ni constraints.
import { randomUUID } from "node:crypto";

export class Motor {
  constructor(esquema, filas) {
    this.esq = esquema; // { tabla: {cols:Map, pk, uniques, fks} }
    this.db = filas; // { tabla: [fila,...] }
    this.rpc = {}; // nombre -> (args, ctx) => valor
    this.calc = {}; // tabla -> { columna_calculada: (fila, motor) => valor }  (campos calculados de PostgREST)
    this.desconocidas = new Set(); // tablas/rpc sin datos vistas (para depurar)
  }

  filas(t) { return (this.db[t] ??= []); }

  // ---------- select ----------
  parseSelect(s) {
    const items = [];
    for (const raw of partir(s ?? "*")) {
      const m = /^(?:([A-Za-z0-9_]+):)?([A-Za-z0-9_*.>\-]+?)(?:!([A-Za-z0-9_]+))?(?:!([A-Za-z0-9_]+))?(?:\((.*)\))?(?:::[a-z]+)?$/s.exec(raw.trim());
      if (!m) continue;
      const [, alias, nombre, h1, h2, sub] = m;
      const hints = [h1, h2].filter(Boolean);
      const inner = hints.includes("inner");
      const hint = hints.find((h) => h !== "inner" && h !== "left");
      if (sub !== undefined) items.push({ tipo: "embed", alias: alias ?? nombre, nombre, hint, inner, sub: this.parseSelect(sub || "*") });
      else items.push({ tipo: "col", alias: alias ?? (nombre.includes("->") ? nombre.split(/->>?/).pop() : nombre), nombre });
    }
    return items;
  }

  relacion(t, nombre, hint) {
    const esqT = this.esq[t];
    const hacia = (esqT?.fks ?? []).filter((f) => f.refTable === nombre || f.cols.includes(nombre) || f.name === nombre);
    const desde = (this.esq[nombre]?.fks ?? []).filter((f) => f.refTable === t);
    const elegir = (arr) => (hint ? arr.find((f) => f.name === hint || f.cols.includes(hint)) ?? arr[0] : arr[0]);
    const h = elegir(hint ? hacia.filter((f) => f.name === hint || f.cols.includes(hint)).concat(hacia) : hacia);
    // Sin hint y con FK en ambos sentidos (p. ej. ai_agents.published_version_id ↔ ai_agent_versions.agent_id) el código de la app
    // espera la colección hija: se prefiere o2m salvo que haya hint o sea una auto-referencia.
    const preferirHijas = !hint && desde.length > 0 && nombre !== t;
    if (h && !preferirHijas && !(hint && desde.some((f) => f.name === hint))) return { tipo: "m2o", fk: h, destino: h.refTable };
    const d = elegir(desde);
    if (d) {
      const unico = this.esq[nombre].pk.join() === d.cols.join() || this.esq[nombre].uniques.some((u) => u.join() === d.cols.join());
      return { tipo: unico ? "o2o" : "o2m", fk: d, destino: nombre };
    }
    // many-to-many por tabla puente
    for (const [j, ej] of Object.entries(this.esq)) {
      const aT = ej.fks.find((f) => f.refTable === t);
      const aN = ej.fks.find((f) => f.refTable === nombre);
      if (aT && aN && j !== t && j !== nombre) return { tipo: "m2m", puente: j, aT, aN, destino: nombre };
    }
    return null;
  }

  proyectar(t, fila, items) {
    const out = {};
    for (const it of items) {
      if (it.tipo === "col") {
        if (it.nombre === "*") {
          for (const c of this.esq[t]?.cols.keys() ?? []) out[c] = fila[c] ?? null;
          for (const [k, v] of Object.entries(fila)) if (!(k in out)) out[k] = v;
        } else out[it.alias] = this.valor(t, fila, it.nombre);
      } else {
        out[it.alias] = this.embed(t, fila, it);
      }
    }
    return out;
  }

  embed(t, fila, it) {
    const rel = this.relacion(t, it.nombre, it.hint);
    if (!rel) { this.desconocidas.add(`embed:${t}>${it.nombre}`); return null; }
    let hijas = [];
    if (rel.tipo === "m2o") {
      hijas = this.filas(rel.destino).filter((r) => rel.fk.cols.every((c, i) => fila[c] != null && r[rel.fk.refCols[i]] === fila[c]));
    } else if (rel.tipo === "o2m" || rel.tipo === "o2o") {
      hijas = this.filas(rel.destino).filter((r) => rel.fk.cols.every((c, i) => r[c] != null && r[c] === fila[rel.fk.refCols[i]]));
    } else {
      const pts = this.filas(rel.puente).filter((p) => p[rel.aT.cols[0]] === fila[rel.aT.refCols[0]]);
      hijas = this.filas(rel.destino).filter((r) => pts.some((p) => p[rel.aN.cols[0]] === r[rel.aN.refCols[0]]));
    }
    if (it.filtros) hijas = hijas.filter((r) => it.filtros.every((f) => f(r)));
    if (it.orden) hijas = ordenar(hijas, it.orden);
    if (it.limite != null) hijas = hijas.slice(0, it.limite);
    const proy = hijas.map((r) => this.proyectar(rel.destino, r, it.sub));
    if (rel.tipo === "m2o" || rel.tipo === "o2o") return proy[0] ?? null;
    return proy;
  }

  valor(t, fila, col) {
    const f = this.calc[t]?.[col];
    return f ? f(fila, this) : valorRuta(fila, col);
  }

  // ---------- filtros ----------
  tipoCol(t, c) { return this.esq[t]?.cols.get(c.split(/->>?/)[0]) ?? "text"; }

  compilarFiltros(t, params, items) {
    const filtros = [];
    const reservados = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
    for (const [clave, valor] of params) {
      if (reservados.has(clave)) continue;
      if (clave === "or" || clave === "and") { filtros.push(this.logico(t, clave, valor)); continue; }
      // filtro sobre embed: rel.col=op.x  /  rel.order / rel.limit
      const punto = clave.indexOf(".");
      if (punto > 0 && !clave.includes("->")) {
        const rel = clave.slice(0, punto), sub = clave.slice(punto + 1);
        const it = items.find((x) => x.tipo === "embed" && (x.alias === rel || x.nombre === rel));
        if (it) {
          const destino = this.relacion(t, it.nombre, it.hint)?.destino;
          if (sub === "order") (it.orden = parseOrden(valor));
          else if (sub === "limit") it.limite = Number(valor);
          else if (sub === "or" || sub === "and") (it.filtros ??= []).push(this.logico(destino, sub, valor));
          else (it.filtros ??= []).push(this.simple(destino, sub, valor));
          continue;
        }
      }
      filtros.push(this.simple(t, clave, valor));
    }
    return filtros;
  }

  logico(t, op, valor) {
    const inner = partir(valor.replace(/^\((.*)\)$/s, "$1")).map((p) => {
      const m = /^(and|or)\((.*)\)$/s.exec(p);
      if (m) return this.logico(t, m[1], `(${m[2]})`);
      const i = p.indexOf(".");
      const col = p.slice(0, i), resto = p.slice(i + 1);
      return this.simple(t, col, resto);
    });
    return op === "or" ? (r) => inner.some((f) => f(r)) : (r) => inner.every((f) => f(r));
  }

  simple(t, col, expr) {
    let negar = false;
    if (expr.startsWith("not.")) { negar = true; expr = expr.slice(4); }
    const i = expr.indexOf(".");
    const op = expr.slice(0, i), val = expr.slice(i + 1);
    const tipo = this.tipoCol(t, col);
    const get = (r) => this.valor(t, r, col);
    const num = (v) => (tipo === "number" ? Number(v) : v);
    const igual = (a, b) => (a == null ? false : tipo === "number" ? Number(a) === Number(b) : tipo === "boolean" ? String(a) === String(b) : tipo === "date" ? Date.parse(a) === Date.parse(b) || String(a) === String(b) : String(a) === String(b));
    const cmp = (a, b) => (tipo === "number" ? Number(a) - Number(b) : tipo === "date" ? Date.parse(a) - Date.parse(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
    const like = (v, pat, ci) => {
      const re = new RegExp("^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*").replace(/_/g, ".") + "$", ci ? "is" : "s");
      return v != null && re.test(String(v));
    };
    const lista = () => partir(val.replace(/^\((.*)\)$/s, "$1")).map((x) => x.replace(/^"(.*)"$/, "$1"));
    const arr = () => partir(val.replace(/^\{(.*)\}$/s, "$1")).map((x) => x.replace(/^"(.*)"$/, "$1"));
    let f;
    switch (op) {
      case "eq": f = (r) => igual(get(r), val); break;
      case "neq": f = (r) => !igual(get(r), val); break;
      case "gt": f = (r) => get(r) != null && cmp(get(r), val) > 0; break;
      case "gte": f = (r) => get(r) != null && cmp(get(r), val) >= 0; break;
      case "lt": f = (r) => get(r) != null && cmp(get(r), val) < 0; break;
      case "lte": f = (r) => get(r) != null && cmp(get(r), val) <= 0; break;
      case "like": f = (r) => like(get(r), val, false); break;
      case "ilike": f = (r) => like(get(r), val, true); break;
      case "in": f = (r) => lista().some((x) => igual(get(r), x)); break;
      case "is": f = (r) => (val === "null" ? get(r) == null : val === "true" ? get(r) === true : val === "false" ? get(r) === false : false); break;
      case "cs": case "cd": case "ov": {
        f = (r) => {
          const v = get(r);
          if (val.startsWith("{") && val.includes('":')) { // jsonb contiene
            try { const o = JSON.parse(val); return v && typeof v === "object" && Object.entries(o).every(([k, x]) => JSON.stringify(v[k]) === JSON.stringify(x)); } catch { return false; }
          }
          const a = Array.isArray(v) ? v.map(String) : [];
          const b = arr();
          if (op === "cs") return b.every((x) => a.includes(x));
          if (op === "cd") return a.every((x) => b.includes(x));
          return b.some((x) => a.includes(x));
        };
        break;
      }
      case "fts": case "plfts": case "phfts": case "wfts": f = (r) => String(get(r) ?? "").toLowerCase().includes(val.replace(/^[a-z]*\./, "").toLowerCase()); break;
      default: f = () => true;
    }
    void num;
    return negar ? (r) => !f(r) : f;
  }

  // ---------- operaciones ----------
  select(t, params, { head = false } = {}) {
    if (!this.esq[t] && !this.db[t]) this.desconocidas.add(`tabla:${t}`);
    const items = this.parseSelect(params.get("select") ?? "*");
    const filtros = this.compilarFiltros(t, params, items);
    let filas = this.filas(t);
    // !inner: el padre solo queda si el embed (ya filtrado) tiene filas
    const inners = items.filter((it) => it.tipo === "embed" && it.inner);
    filas = filas.filter((r) => filtros.every((f) => f(r)));
    if (inners.length) filas = filas.filter((r) => inners.every((it) => { const v = this.embed(t, r, it); return Array.isArray(v) ? v.length > 0 : v != null; }));
    const total = filas.length;
    const ord = params.get("order");
    if (ord) filas = ordenar(filas, parseOrden(ord));
    return { filas, items, total, head };
  }

  materializar(t, sel, params, rango) {
    let filas = sel.filas;
    const off = Number(params.get("offset") ?? rango?.[0] ?? 0);
    const lim = params.get("limit") != null ? Number(params.get("limit")) : rango ? rango[1] - rango[0] + 1 : null;
    filas = filas.slice(off, lim == null ? undefined : off + lim);
    return filas.map((r) => this.proyectar(t, r, sel.items));
  }

  insertar(t, cuerpo, { upsert = false, conflicto = null, ignorar = false } = {}) {
    const lista = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
    const out = [];
    const ahora = new Date().toISOString();
    for (const dato of lista) {
      const cols = this.esq[t]?.cols;
      const claves = conflicto ?? this.esq[t]?.pk ?? ["id"];
      if (upsert) {
        const ex = this.filas(t).find((r) => claves.every((c) => dato[c] !== undefined && r[c] === dato[c]));
        if (ex) { if (!ignorar) Object.assign(ex, dato); out.push(ex); continue; }
      }
      const fila = { ...dato };
      if (cols?.has("id") && fila.id == null) fila.id = randomUUID();
      if (cols?.has("created_at") && fila.created_at == null) fila.created_at = ahora;
      if (cols?.has("updated_at") && fila.updated_at == null) fila.updated_at = ahora;
      this.filas(t).push(fila);
      out.push(fila);
    }
    return out;
  }

  actualizar(t, params, cuerpo) {
    const sel = this.select(t, params);
    for (const r of sel.filas) Object.assign(r, cuerpo);
    return sel.filas;
  }

  borrar(t, params) {
    const sel = this.select(t, params);
    const set = new Set(sel.filas);
    this.db[t] = this.filas(t).filter((r) => !set.has(r));
    return sel.filas;
  }
}

// ---------- utilidades ----------
export function partir(s) {
  const out = [];
  let prof = 0, ini = 0, q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') q = !q;
    if (q) continue;
    if (c === "(" || c === "{") prof++;
    else if (c === ")" || c === "}") prof--;
    else if (c === "," && prof === 0) { out.push(s.slice(ini, i)); ini = i + 1; }
  }
  const ult = s.slice(ini);
  if (ult.trim() !== "") out.push(ult);
  return out;
}

export function valorRuta(fila, ruta) {
  if (!ruta.includes("->")) return fila[ruta] ?? null;
  const [base, ...resto] = ruta.split(/->>?/);
  let v = fila[base];
  for (const k of resto) { if (v == null) return null; v = v[k]; }
  return v ?? null;
}

export function parseOrden(s) {
  return s.split(",").map((p) => {
    const [col, ...mods] = p.split(".");
    return { col, desc: mods.includes("desc"), nullsFirst: mods.includes("nullsfirst") ? true : mods.includes("nullslast") ? false : mods.includes("desc") };
  });
}

export function ordenar(filas, orden) {
  return [...filas].sort((a, b) => {
    for (const o of orden) {
      const x = valorRuta(a, o.col), y = valorRuta(b, o.col);
      if (x == null && y == null) continue;
      if (x == null) return o.nullsFirst ? -1 : 1;
      if (y == null) return o.nullsFirst ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
      if (c !== 0) return o.desc ? -c : c;
    }
    return 0;
  });
}
