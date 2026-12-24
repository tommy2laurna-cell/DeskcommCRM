// Supabase FALSO para la demo local. Solo stdlib, solo 127.0.0.1, todo en memoria.
// Imita /auth/v1/*, /rest/v1/* (+ rpc) y responde 404 al resto. NO prueba RLS ni la base real.
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { Motor, partir } from "./motor.mjs";
import { cargarEsquema } from "./esquema.mjs";
import { crearDatos, USUARIO, ORGS, rpcs, calculados } from "./datos.mjs";

export const SECRETO_JWT = "secreto-ficticio-solo-para-la-demo-local-0123456789";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

export function firmarJwt(payload) {
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64(payload);
  const s = createHmac("sha256", SECRETO_JWT).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}
export const claveAnon = () => firmarJwt({ iss: "demo", role: "anon", exp: 4102444800 });
export const claveServicio = () => firmarJwt({ iss: "demo", role: "service_role", exp: 4102444800 });

function decodificar(token) {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")); } catch { return null; }
}

export function sesionDemo() {
  const ahora = Math.floor(Date.now() / 1000);
  const exp = ahora + 60 * 60 * 24 * 30;
  const access_token = firmarJwt({
    iss: "demo", sub: USUARIO.id, aud: "authenticated", role: "authenticated", aal: "aal1",
    amr: [{ method: "password", timestamp: ahora }], session_id: randomUUID(), email: USUARIO.email, iat: ahora, exp,
  });
  return { access_token, refresh_token: "refresh-ficticio", token_type: "bearer", expires_in: exp - ahora, expires_at: exp, user: usuarioAuth() };
}

function usuarioAuth() {
  return {
    id: USUARIO.id, aud: "authenticated", role: "authenticated", email: USUARIO.email,
    email_confirmed_at: "2026-01-05T12:00:00Z", phone: "", last_sign_in_at: "2026-12-24T09:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { full_name: USUARIO.nombre, timezone: "America/Argentina/Buenos_Aires", locale: "es" },
    identities: [], factors: [], created_at: "2026-01-05T12:00:00Z", updated_at: "2026-12-24T09:00:00Z",
  };
}

export function iniciarServidor({ puerto = 54321, raiz, log = null, tema = null } = {}) {
  const datos = crearDatos();
  // `tema`: objeto del contrato de temas; va en organizations.settings.branding.tema de todos los negocios de prueba.
  if (tema) for (const o of datos.organizations) o.settings = { ...o.settings, branding: { ...(o.settings?.branding ?? {}), tema } };
  const motor = new Motor(cargarEsquema(raiz), datos);
  Object.assign(motor.rpc, rpcs(motor));
  Object.assign(motor.calc, calculados());
  const estado = { orgId: ORGS[0].id, reqs: 0 };
  const vistos = new Map(); // "METODO ruta" -> cuenta

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const origen = req.headers.origin ?? "*";
    res.setHeader("Access-Control-Allow-Origin", origen);
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range,Content-Profile");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

    let cuerpo = "";
    for await (const c of req) cuerpo += c;
    const json = (codigo, obj, extra = {}) => {
      const txt = obj === undefined ? "" : JSON.stringify(obj);
      res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", ...extra });
      res.end(req.method === "HEAD" ? undefined : txt);
    };
    estado.reqs++;
    const clave = `${req.method} ${url.pathname}`;
    vistos.set(clave, (vistos.get(clave) ?? 0) + 1);
    if (log) appendFileSync(log, `${req.method} ${url.pathname}${url.search}${cuerpo && req.method !== "GET" ? "  BODY=" + cuerpo.slice(0, 200) : ""}\n`);

    try {
      // ---- control de la demo ----
      if (url.pathname === "/__demo/org" && req.method === "POST") {
        const { orgId } = JSON.parse(cuerpo);
        estado.orgId = orgId;
        return json(200, { ok: true });
      }
      if (url.pathname === "/__demo/tema" && req.method === "POST") { // pone (u objeto vacío = saca) el tema en todos los negocios
        const t = JSON.parse(cuerpo || "null");
        for (const o of motor.db.organizations) { const { tema: _, ...resto } = o.settings?.branding ?? {}; o.settings = { ...o.settings, branding: t ? { ...resto, tema: t } : resto }; }
        return json(200, { ok: true });
      }
      if (url.pathname === "/__demo/resumen") {
        return json(200, { reqs: estado.reqs, desconocidas: [...motor.desconocidas], vistos: Object.fromEntries(vistos) });
      }
      if (url.pathname === "/__demo/salud") return json(200, { ok: true });

      // ---- auth ----
      if (url.pathname.startsWith("/auth/v1/")) {
        const ruta = url.pathname.slice("/auth/v1/".length);
        if (ruta === "user") {
          const tok = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
          const pl = decodificar(tok);
          if (!pl || pl.sub !== USUARIO.id) return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
          return json(200, usuarioAuth());
        }
        if (ruta === "token") return json(200, sesionDemo());
        if (ruta.startsWith("admin/users")) {
          const resto = ruta.slice("admin/users".length).replace(/^\//, "");
          return json(200, resto ? { user: usuarioAuth() } : { users: [usuarioAuth()], aud: "authenticated" });
        }
        if (ruta === "logout") { res.writeHead(204); return res.end(); }
        if (ruta === ".well-known/jwks.json") return json(200, { keys: [] });
        if (ruta === "settings") return json(200, { external: {}, disable_signup: true, mailer_autoconfirm: true });
        return json(404, { code: 404, msg: `no implementado: ${ruta}` });
      }

      // ---- rest ----
      if (url.pathname.startsWith("/rest/v1/")) {
        const ruta = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
        const tok = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
        const rol = decodificar(tok)?.role ?? "anon";
        const params = new URLSearchParams(url.search);
        const prefer = req.headers.prefer ?? "";
        const accept = req.headers.accept ?? "";
        const cuerpoJson = cuerpo ? JSON.parse(cuerpo) : undefined;

        if (ruta.startsWith("rpc/")) {
          const nombre = ruta.slice(4);
          const fn = motor.rpc[nombre];
          const args = req.method === "GET" ? Object.fromEntries(params) : (cuerpoJson ?? {});
          if (!fn) {
            motor.desconocidas.add(`rpc:${nombre}`);
            return json(404, { code: "PGRST202", message: `Could not find the function public.${nombre} in the schema cache (demo)`, details: null, hint: null });
          }
          const r = await fn(args, { rol, orgId: estado.orgId, userId: USUARIO.id });
          return json(200, r === undefined ? null : r);
        }

        const t = ruta;
        // RLS de juguete: el cliente "de usuario" ve solo la organización activa; el de servicio ve todo.
        const aislar = () => {
          if (rol !== "service_role" && motor.esq[t]?.cols.has("organization_id") && !params.has("organization_id")) {
            params.append("organization_id", `eq.${estado.orgId}`);
          }
        };
        const conteo = /count=(exact|planned|estimated)/.test(prefer);
        const rango = (req.headers.range ?? "").match(/^(\d+)-(\d+)$/)?.slice(1).map(Number) ?? null;
        const unico = accept.includes("vnd.pgrst.object");

        if (req.method === "GET" || req.method === "HEAD") {
          aislar();
          const sel = motor.select(t, params);
          const filas = req.method === "HEAD" ? [] : motor.materializar(t, sel, params, rango);
          const off = Number(params.get("offset") ?? rango?.[0] ?? 0);
          const cr = conteo ? { "Content-Range": `${sel.total === 0 ? "*" : `${off}-${off + Math.max(filas.length, 1) - 1}`}/${sel.total}` } : {};
          if (unico) {
            if (sel.total !== 1) return json(406, { code: "PGRST116", message: "Cannot coerce the result to a single JSON object", details: `The result contains ${sel.total} rows`, hint: null });
            return json(200, filas[0], cr);
          }
          return json(200, filas, cr);
        }

        const devolver = /return=representation/.test(prefer);
        const params2 = new URLSearchParams(url.search);
        const proyectar = (filas) => {
          const items = motor.parseSelect(params2.get("select") ?? "*");
          const out = filas.map((r) => motor.proyectar(t, r, items));
          return unico ? out[0] : out;
        };
        if (req.method === "POST") {
          const upsert = /resolution=(merge|ignore)-duplicates/.test(prefer);
          const filas = motor.insertar(t, cuerpoJson, { upsert, ignorar: /ignore-duplicates/.test(prefer), conflicto: params.get("on_conflict")?.split(",") ?? null });
          return devolver ? json(201, proyectar(filas)) : (res.writeHead(201), res.end());
        }
        if (req.method === "PATCH") {
          aislar();
          const filas = motor.actualizar(t, params, cuerpoJson);
          return devolver ? json(200, proyectar(filas)) : (res.writeHead(204), res.end());
        }
        if (req.method === "DELETE") {
          aislar();
          const filas = motor.borrar(t, params);
          return devolver ? json(200, proyectar(filas)) : (res.writeHead(204), res.end());
        }
      }

      return json(404, { message: "no implementado en el Supabase falso", path: url.pathname });
    } catch (e) {
      if (log) appendFileSync(log, `ERROR ${req.method} ${url.pathname}: ${e?.stack ?? e}\n`);
      return json(500, { code: "DEMO500", message: String(e?.message ?? e) });
    }
  });

  return new Promise((resolver) => {
    server.listen(puerto, "127.0.0.1", () => resolver({ server, motor, estado, puerto, cerrar: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) }));
  });
}

// Ejecución directa: node scripts/lrn/demo/servidor.mjs  (útil para depurar)
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/")}`) {
  const raiz = new URL("../../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const { puerto } = await iniciarServidor({ raiz, log: process.env.DEMO_LOG ?? null });
  console.log(`Supabase falso en http://127.0.0.1:${puerto}`);
  void writeFileSync; void partir;
}
