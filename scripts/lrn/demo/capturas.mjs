// Demo local del CRM contra un Supabase FALSO (en memoria, solo 127.0.0.1) + capturas con Playwright.
//   node scripts/lrn/demo/capturas.mjs [--salida <carpeta>] [--orgs nautica,estetica,ferreteria]
//                                      [--tema <archivo.json>] [--solo <fragmentos,separados,por,coma>] [--rapido] [--reusar] [--mantener]
//                                      [--ancho 390|1440] [--tema-claro | --tema-oscuro]
// Levanta: (1) Supabase falso :54321, (2) `next dev` :3100. Al terminar los apaga. No lee archivos de entorno.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, readdirSync, existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { chromium } from "@playwright/test";
import { iniciarServidor, claveAnon, claveServicio, sesionDemo } from "./servidor.mjs";
import { ORGS, idsDe } from "./datos.mjs";

const raiz = new URL("../../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/\/$/, "");
const arg = (n, def) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : def; };
const flag = (n) => process.argv.includes(`--${n}`);

const SALIDA = arg("salida", join(tmpdir(), "demo-conectado", "capturas"));
const ARCHIVO_INFORME = arg("informe", "");
const CORRER_AXE = flag("axe");
const PUERTO_APP = Number(arg("puerto-app", 3100));
const PUERTO_DB = Number(arg("puerto-db", 54321));
const ORGS_A_CAPTURAR = arg("orgs", "nautica").split(",").map((s) => ORGS.find((o) => o.slug.startsWith(s)) ?? (() => { throw new Error(`org desconocida: ${s}`); })());
const SOLO = arg("solo", "");
const ARCHIVO_TEMA = arg("tema", "");
const TEMA_ORG = ARCHIVO_TEMA ? JSON.parse(readFileSync(ARCHIVO_TEMA, "utf8")) : null;
const BASE = `http://127.0.0.1:${PUERTO_APP}`;
const RAPIDO = flag("rapido"); // solo 1440 oscuro: para iterar
const ANCHO = Number(arg("ancho", 0));
const VIEWPORTS = [{ ancho: 1440, alto: 900 }, { ancho: 390, alto: 844 }]
  .filter((v) => (ANCHO ? v.ancho === ANCHO : !RAPIDO || v.ancho === 1440));
const TEMAS = [{ nombre: "oscuro", valor: "dark" }, { nombre: "claro", valor: "light" }]
  .filter((t) => (flag("tema-claro") ? t.valor === "light" : flag("tema-oscuro") || RAPIDO ? t.valor === "dark" : true));

// ---------- pantallas: salen de lib/navigation/catalogo.ts ----------
function pantallas(org) {
  const src = readFileSync(join(raiz, "lib/navigation/catalogo.ts"), "utf8");
  const rutas = new Set();
  for (const m of src.matchAll(/^\s+href: "(\/app\/[^"]*)",/gm)) rutas.add(m[1]);          // destinos
  for (const m of src.matchAll(/hub: \{ href: "(\/app\/[^"]*)"/g)) rutas.add(m[1]);        // hubs de grupo
  const lista = [...rutas].map((href) => ({ href, nombre: href.replace(/^\/app\//, "").replace(/\//g, "-") }));
  // Extras: el detalle detrás de cada destino (el catálogo solo lista las puertas, no lo que hay adentro).
  if (!flag("sin-extras")) {
    const i = idsDe(org);
    lista.push(
      { href: `/app/pipelines/${i.pipeline}`, nombre: "extra-embudo-tablero" }, { href: `/app/pipelines/${i.pipeline}?vista=espera`, nombre: "extra-embudo-espera" }, { href: "/app/inicio/resumen", nombre: "extra-resumen" }, { href: "/app/inbox?filter=all", nombre: "extra-inbox-turnos" },
      { href: `/app/inbox/${i.conversacion}`, nombre: "extra-inbox-conversacion" },
      { href: `/app/contacts/${i.contacto}`, nombre: "extra-contacto-ficha" },
      { href: `/app/leads/${i.lead}`, nombre: "extra-lead-ficha" },
      { href: `/app/ai/agents/${i.agente}`, nombre: "extra-agente-ficha" },
    );
  }
  // Pantallas sin sesión: acceso, registro, invitación y errores (ver VEREDICTOS para lo que no abre acá).
  if (!flag("sin-extras")) {
    for (const [href, nombre] of [
      ["/login", "acceso-entrar"], ["/login/forgot", "acceso-recuperar"], ["/login/reset", "acceso-clave-nueva"], ["/login/recovery", "acceso-codigo-recuperacion"],
      ["/login/mfa", "acceso-segundo-factor"], ["/signup", "acceso-registro"], ["/team/accept-invite/demo", "acceso-invitacion"],
      ["/403", "error-403"], ["/500", "error-500"], ["/503", "error-503"], ["/esta-pagina-no-existe", "error-404"],
    ]) lista.push({ href, nombre, sinSesion: nombre.startsWith("acceso-") && nombre !== "acceso-segundo-factor" });
  }
  const trozos = SOLO.split(",");
  return lista.filter((p) => trozos.some((x) => p.href.includes(x) || p.nombre.includes(x)));
}

// ---------- procesos ----------
function entornoLimpio() {
  // Parte del entorno del sistema SIN nada que parezca credencial/URL real, y pone solo valores ficticios.
  const e = {};
  for (const [k, v] of Object.entries(process.env)) if (!/SUPABASE|KEY|TOKEN|SECRET|PASS|DATABASE|_URL|DSN|SENTRY|AUTH/i.test(k)) e[k] = v;
  return {
    ...e,
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_APP_URL: BASE,
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${PUERTO_DB}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: claveAnon(),
    SUPABASE_SERVICE_ROLE_KEY: claveServicio(),
    INTERNAL_SECRET: "secreto-interno-ficticio-demo-local",
    CPF_ENCRYPTION_KEY: "0".repeat(64),
    WAHA_BYO_ENCRYPTION_KEY: "0".repeat(64),
    AI_CRED_AES_KEY: "0".repeat(64),
  };
}

function matarArbol(p) {
  if (!p?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
  else try { process.kill(-p.pid); } catch { /* ya muerto */ }
}

async function esperar(url, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url, { redirect: "manual" }); if (r.status > 0) return true; } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function rutaChromium() {
  const base = join(homedir(), "AppData/Local/ms-playwright");
  if (!existsSync(base)) return undefined;
  const cand = readdirSync(base).filter((d) => d.startsWith("chromium_headless_shell-")).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of cand) {
    const exe = join(base, d, "chrome-headless-shell-win64", "chrome-headless-shell.exe");
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

// ---------- main ----------
const dirTmp = join(process.env.TEMP ?? homedir(), "demo-conectado");
mkdirSync(dirTmp, { recursive: true });
mkdirSync(SALIDA, { recursive: true });
const logDb = join(dirTmp, "supabase-falso.log");
writeFileSync(logDb, "");

let db, app, navegador;
const apagar = async (conservarApp = false) => {
  try { await navegador?.close(); } catch { /* */ }
  if (!conservarApp) matarArbol(app);
  try { await db?.cerrar(); } catch { /* */ }
};
process.on("SIGINT", async () => { await apagar(); process.exit(130); });

const informe = [];
try {
  db = await iniciarServidor({ puerto: PUERTO_DB, raiz, log: logDb, tema: TEMA_ORG });
  console.log(`[demo] Supabase falso en 127.0.0.1:${PUERTO_DB}`);

  const logApp = join(dirTmp, "next-dev.log");
  const yaCorre = flag("reusar") && (await esperar(`${BASE}/login`, 3000));
  if (!yaCorre) {
    const salidaApp = openSync(logApp, "w");
    app = spawn(process.execPath, [join(raiz, "node_modules/next/dist/bin/next"), "dev", "-p", String(PUERTO_APP), "-H", "127.0.0.1"], {
      cwd: raiz, env: entornoLimpio(), stdio: ["ignore", salidaApp, salidaApp], windowsHide: true,
    });
    console.log(`[demo] next dev arrancando en ${BASE} (log: ${logApp})`);
    if (!(await esperar(`${BASE}/login`, 180000))) throw new Error(`next dev no respondió. Mirá ${logApp}`);
  } else console.log(`[demo] reusando next dev que ya corre en ${BASE}`);

  navegador = await chromium.launch({ executablePath: rutaChromium() });
  const AxeBuilder = CORRER_AXE ? (await import("@axe-core/playwright")).default : null;
  const sesion = sesionDemo();
  const valorCookie = "base64-" + Buffer.from(JSON.stringify(sesion)).toString("base64url");
  console.log(`[demo] ${pantallas(ORGS_A_CAPTURAR[0]).length} pantallas × ${ORGS_A_CAPTURAR.length} negocio(s) × ${VIEWPORTS.length} tamaños × ${TEMAS.length} temas`);

  for (const org of ORGS_A_CAPTURAR) {
    await fetch(`http://127.0.0.1:${PUERTO_DB}/__demo/org`, { method: "POST", body: JSON.stringify({ orgId: org.id }) });
    for (const vp of VIEWPORTS) for (const tema of TEMAS) {
      const ctx = await navegador.newContext({ viewport: { width: vp.ancho, height: vp.alto }, deviceScaleFactor: 1, locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires", colorScheme: tema.valor });
      await ctx.addCookies([
        { name: "sb-deskcomm-auth", value: valorCookie, url: BASE, httpOnly: true, sameSite: "Strict" },
        { name: "active_org", value: org.id, url: BASE },
      ]);
      await ctx.addInitScript((t) => { try { localStorage.setItem("deskcomm-theme", t); } catch { /* */ } }, tema.valor);
      const conSesion = await ctx.newPage();
      const anonimo = await navegador.newContext({ viewport: { width: vp.ancho, height: vp.alto }, locale: "es-AR", colorScheme: tema.valor });
      await anonimo.addInitScript((t) => { try { localStorage.setItem("deskcomm-theme", t); } catch { /* */ } }, tema.valor);
      const sinSesion = await anonimo.newPage();
      for (const p of pantallas(org)) {
        const pag = p.sinSesion ? sinSesion : conSesion;
        const sufijo = ORGS_A_CAPTURAR.length > 1 ? `${org.slug}-` : "";
        const archivo = `${sufijo}${p.nombre}-${tema.nombre}-${vp.ancho}.png`;
        const t0 = Date.now();
        const reg = { pantalla: p.href, org: org.slug, archivo, tema: tema.nombre, ancho: vp.ancho };
        const errores = [];
        const alError = (m) => { if (m.type() === "error") errores.push(m.text().slice(0, 160)); };
        pag.on("console", alError);
        try {
          const r = await pag.goto(BASE + p.href, { waitUntil: "domcontentloaded", timeout: 150000 });
          reg.http = r?.status();
          await pag.waitForLoadState("load", { timeout: 60000 }).catch(() => {});
          await pag.waitForTimeout(2500);
          await pag.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
          // esperar a que terminen los esqueletos de carga (en dev, la primera visita compila las rutas /api)
          await pag.waitForFunction(() => document.querySelectorAll(".animate-pulse").length === 0, null, { timeout: 20000 }).catch(() => {});
          await pag.waitForTimeout(700);
          reg.esqueletos = await pag.evaluate(() => document.querySelectorAll(".animate-pulse").length).catch(() => null);
          reg.urlFinal = new URL(pag.url()).pathname + new URL(pag.url()).search;
          reg.titulo = (await pag.locator("h1").first().textContent({ timeout: 1500 }).catch(() => null))?.trim().slice(0, 80) ?? null;
          // Aviso del overlay de desarrollo (hidratación, keys…): se anota pero no tapa la captura.
          reg.avisoDev = await pag.evaluate(() => {
            const portal = document.querySelector("nextjs-portal");
            const d = portal?.shadowRoot?.querySelector("[data-nextjs-dialog], [data-nextjs-dialog-body]");
            return d ? (d.textContent ?? "").slice(0, 200) : null;
          });
          // Falla real = la pantalla cayó al error boundary de la app.
          reg.errorDev = await pag.evaluate(() => (/Algo salió mal|Application error|Internal Server Error/.test(document.body.innerText) ? document.body.innerText.slice(0, 200) : null));
          // Desbordes: la página no puede scrollear de costado (una tabla con scroll propio es válida).
          reg.desborde = await pag.evaluate(() => {
            const d = document.documentElement;
            return d.scrollWidth > window.innerWidth ? `${d.scrollWidth}>${window.innerWidth}` : null;
          });
          // Texto visible con letras que el español no usa (ç ã õ): portugués que se coló sin traducir.
          reg.posiblePortugues = await pag.evaluate(() => {
            const vistos = new Set();
            const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = w.nextNode(); n; n = w.nextNode()) {
              const e = n.parentElement;
              if (!e || ["SCRIPT", "STYLE", "NEXTJS-PORTAL"].includes(e.tagName) || !e.getClientRects().length) continue;
              const tx = (n.textContent ?? "").trim();
              if (/[çãõ]/i.test(tx)) vistos.add(tx.slice(0, 80));
            }
            return [...vistos].slice(0, 15);
          });
          await pag.addStyleTag({ content: "nextjs-portal{display:none!important} .tsqd-parent-container,.tsqd-open-btn-container,[class*='tsqd-']{display:none!important}" });
          if (AxeBuilder && vp.ancho >= 1440) {
            const axeRes = await new AxeBuilder({ page: pag })
              .exclude("nextjs-portal")
              .exclude(".tsqd-parent-container")
              .exclude(".tsqd-open-btn-container")
              .analyze()
              .catch(() => null);
            if (axeRes) {
              const graves = axeRes.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
              reg.axeGraves = graves.map((v) => ({
                id: v.id,
                impact: v.impact,
                nodos: v.nodes.length,
                ejemplo: v.nodes[0]?.target?.join(" ")?.slice(0, 120) ?? "",
                resumen: v.nodes[0]?.failureSummary?.replace(/\s+/g, " ")?.slice(0, 180) ?? "",
              }));
            }
          }
          await pag.screenshot({ path: join(SALIDA, archivo) });
        } catch (e) {
          reg.fallo = String(e.message ?? e).split("\n")[0];
        }
        pag.off("console", alError);
        reg.erroresConsola = errores.length; reg.consola = [...new Set(errores.map((e) => String(e).slice(0, 200)))];
        reg.ms = Date.now() - t0;
        informe.push(reg);
        console.log(`[demo] ${reg.fallo ? "FALLO" : "ok   "} ${archivo} ${reg.http ?? ""} → ${reg.urlFinal ?? ""} ${reg.ms}ms${reg.errorDev ? " ERROR-DEV" : ""}${reg.desborde ? " DESBORDE-" + reg.desborde : ""}${reg.posiblePortugues?.length ? " PT:" + reg.posiblePortugues.length : ""}${reg.axeGraves?.length ? " AXE:" + reg.axeGraves.map((x) => `${x.id}(${x.nodos})`).join(",") : ""}${reg.fallo ? " " + reg.fallo : ""}`);
      }
      await anonimo.close();
      await ctx.close();
    }
  }
  const rutaInforme = ARCHIVO_INFORME || join(dirTmp, "informe.json");
  writeFileSync(rutaInforme, JSON.stringify(informe, null, 1));
  const resumen = await (await fetch(`http://127.0.0.1:${PUERTO_DB}/__demo/resumen`)).json();
  writeFileSync(join(dirTmp, "resumen-db.json"), JSON.stringify(resumen, null, 1));
  console.log(`[demo] listo. Informe: ${rutaInforme}  Sin datos/RPC desconocidos: ${resumen.desconocidas.length}`);
} catch (e) {
  console.error("[demo] ERROR:", e);
  process.exitCode = 1;
} finally {
  await apagar(flag("mantener"));
}
