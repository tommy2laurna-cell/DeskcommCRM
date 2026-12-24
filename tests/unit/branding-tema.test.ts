import { describe, expect, it } from "vitest";

import { cssDaMarca, ESCOPO_DA_ORGANIZACAO, type ExtrasDelTema } from "@/lib/branding/css";
import { salidaDeLaMarcaDeLaOrganizacion, resolverMarcaDaOrganizacao } from "@/lib/branding/organizacao";
import { derivarTema } from "@/lib/branding/tema/derivar";
import {
  aObjeto,
  defecto,
  esDefecto,
  exportar,
  importar,
  leerTema,
  temaDeSettings,
  validarTema,
  type Tema,
} from "@/lib/branding/tema/esquema";

/** El ejemplo del contrato (TEMAS.md): el mismo JSON que exporta el CRM Base. */
const EJEMPLO_DEL_CONTRATO = {
  formato: 1,
  nombre: "Astillero Demo",
  modo: "claro",
  colores: { acento: "#0F5C73", grises: { matiz: 220, tinte: "medio" } },
  tipografia: { titulos: "archivo", texto: "archivo", tamano: "normal", rotulos: "mayusculas" },
  forma: "recta",
  densidad: "compacta",
  superficie: "contorno",
  fondo: "liso",
  logo: null,
  vocabulario: null,
};

const temaCon = (cambios: Partial<Tema> & { colores?: Partial<Tema["colores"]> }): Tema => {
  const t = defecto();
  return { ...t, ...cambios, colores: { ...t.colores, ...cambios.colores } } as Tema;
};

describe("esquema — ida y vuelta, lectura tolerante y validación estricta", () => {
  it("exportar → importar devuelve el mismo tema, y el JSON del contrato se importa", () => {
    const base = validarTema(EJEMPLO_DEL_CONTRATO);
    expect(base.ok).toBe(true);
    if (!base.ok) return;
    expect(base.tema.colores.acento).toBe("#0f5c73"); // normalizado a minúsculas
    const texto = exportar(base.tema);
    const vuelta = importar(texto);
    expect(vuelta.ok).toBe(true);
    if (!vuelta.ok) return;
    expect(exportar(vuelta.tema)).toBe(texto);
    expect(aObjeto(vuelta.tema)).toEqual({ ...EJEMPLO_DEL_CONTRATO, colores: { acento: "#0f5c73", grises: { matiz: 220, tinte: "medio" } } });
  });

  it("el tema por defecto exporta el esquema completo y se importa sin problemas", () => {
    const r = importar(exportar(defecto()));
    expect(r.ok).toBe(true);
    expect(esDefecto(defecto())).toBe(true);
  });

  it("las claves que esta versión no conoce se ignoran al aplicar y se conservan al exportar", () => {
    const r = validarTema({ ...EJEMPLO_DEL_CONTRATO, futuro: { x: 1 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(JSON.parse(exportar(r.tema)).futuro).toEqual({ x: 1 });
    expect(JSON.parse(exportar(r.tema))).not.toHaveProperty("__proto__", 1);
  });

  it("el logo del Base se valida pero se descarta; el vocabulario se conserva", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const r = validarTema({ ...EJEMPLO_DEL_CONTRATO, logo: png, vocabulario: { oportunidad: "caso", contacto: "cliente", cuenta: "empresa", toque: "llamado", tarea: "pendiente" } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tema.logo).toBeNull();
    expect(aObjeto(r.tema).vocabulario).toMatchObject({ oportunidad: "caso" });
    const malo = validarTema({ ...EJEMPLO_DEL_CONTRATO, logo: "data:image/png;base64,AAAA" });
    expect(malo.ok).toBe(false);
  });

  it("lectura tolerante: un campo inválido cae a fábrica solo él, y nunca lanza", () => {
    const t = leerTema({ ...EJEMPLO_DEL_CONTRATO, forma: "cuadrada", colores: { acento: "rojo", grises: { matiz: 999, tinte: "medio" } } });
    expect(t.forma).toBe("redonda"); // cayó
    expect(t.colores.acento).toBeNull(); // cayó
    expect(t.colores.grises).toEqual({ matiz: 286, tinte: "medio" }); // matiz cayó, tinte quedó
    expect(t.densidad).toBe("compacta"); // lo demás se conserva
    expect(t.tipografia.titulos).toBe("archivo");
    for (const basura of [null, undefined, 7, "x", [], () => 1, { formato: 2 }, { formato: "1" }]) {
      expect(() => leerTema(basura)).not.toThrow();
    }
    expect(esDefecto(leerTema({ formato: 2, forma: "recta" }))).toBe(true); // formato mayor: se ignora entero
  });

  it("importación mala: lista TODOS los problemas y no devuelve tema", () => {
    const r = importar(JSON.stringify({ formato: 1, nombre: "", modo: "azul", colores: { acento: "#12", grises: { matiz: -1, tinte: "mucho" } }, tipografia: { titulos: "comic", tamano: "enorme" }, forma: "x", densidad: "y", superficie: "z", fondo: "w", vocabulario: { oportunidad: "dos palabras" } }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const dicho = r.problemas.join("\n");
    for (const campo of ["nombre", "modo", "colores.acento", "colores.grises.matiz", "colores.grises.tinte", "tipografia.titulos", "tipografia.tamano", "forma", "densidad", "superficie", "fondo", "vocabulario.oportunidad"]) {
      expect(dicho, campo).toContain(campo);
    }
    expect(r.problemas.length).toBeGreaterThanOrEqual(12);
    expect(importar("no es json").ok).toBe(false);
    expect(importar(JSON.stringify({ ...EJEMPLO_DEL_CONTRATO, formato: 2 })).ok).toBe(false);
    expect(importar("x".repeat(400 * 1024 + 1)).ok).toBe(false);
  });

  it("temaDeSettings: ausente, roto o de una versión futura = sin tema", () => {
    expect(temaDeSettings({})).toBeNull();
    expect(temaDeSettings({ branding: "x" })).toBeNull();
    expect(temaDeSettings({ branding: { tema: { formato: 2 } } })).toBeNull();
    expect(temaDeSettings({ branding: { tema: "texto" } })).toBeNull();
    expect(temaDeSettings({ branding: { tema: EJEMPLO_DEL_CONTRATO } })?.forma).toBe("recta");
  });
});

describe("sin tema, el CSS que sale es el de siempre", () => {
  const LINEA = null;
  const settingsDe = (branding: unknown) => ({ branding, visibility_mode: "all" });
  const casos: [string, unknown][] = [
    ["sin branding", {}],
    ["solo nombre", settingsDe({ app_name: "Acme" })],
    ["con color propio", settingsDe({ app_name: "Acme", accent_hex: "#2563eb" })],
    ["color acromático", settingsDe({ accent_hex: "#808080" })],
  ];
  it.each(casos)("%s: el bloque es byte a byte el de cssDaMarca sin tema", (_n, settings) => {
    const marca = resolverMarcaDaOrganizacao(settings, LINEA, {});
    const esperado = marca.origens.cor === "organizacao" ? cssDaMarca(marca.cor, ESCOPO_DA_ORGANIZACAO).css : null;
    expect(salidaDeLaMarcaDeLaOrganizacion(settings, marca)).toEqual({ css: esperado, attrs: {} });
  });

  it("un tema de fábrica (o con solo otro nombre) no cambia ni un byte", () => {
    for (const settings of [{}, settingsDe({ accent_hex: "#2563eb" })]) {
      const sin = salidaDeLaMarcaDeLaOrganizacion(settings, resolverMarcaDaOrganizacao(settings, LINEA, {}));
      const conTema = { ...settings, branding: { ...((settings as { branding?: object }).branding ?? {}), tema: aObjeto({ ...defecto(), nombre: "Otro nombre" }) } };
      const con = salidaDeLaMarcaDeLaOrganizacion(conTema, resolverMarcaDaOrganizacao(conTema, LINEA, {}));
      expect(con).toEqual(sin);
    }
    expect(derivarTema(defecto(), null).esVacio).toBe(true);
  });

  it("un tema que cambia algo sí emite, en el mismo bloque y con los atributos de la lista cerrada", () => {
    const settings = { branding: { tema: aObjeto({ ...defecto(), forma: "recta", superficie: "contorno", fondo: "liso" }) } };
    const s = salidaDeLaMarcaDeLaOrganizacion(settings, resolverMarcaDaOrganizacao(settings, LINEA, {}));
    expect(s.css).toContain("--radius-md: 3px;");
    expect(s.css).toContain("body:has([data-marca-org])");
    expect(s.attrs).toEqual({ "data-superficie": "contorno", "data-fondo": "liso" });
  });
});

describe("contraste AA — se corrige solo, en los dos modos, contra todas las superficies reales", () => {
  const ACENTOS = ["#0f172a", "#f5c518", "#ffffff", "#000000", "#808080", "#dc2626", "#22c55e", "#f59e0b", "#2563eb", "#14b8a6", "#4b0082", "#e11d48", "#7c3aed", "#1a1f36", "#fafafa", "#506d48", "#0f5c73", "#ff00ff", "#00ffff", "#ffff00"];
  const fallan = (t: Tema, semilla: string | null = null) =>
    derivarTema(t, semilla).pares.filter((p) => !p.ok).map((p) => `${p.modo}: ${p.par} = ${p.ratio.toFixed(2)} < ${p.minimo}`);

  it("el tema de fábrica con el acento de la pila cumple todos los pares", () => {
    expect(fallan(defecto())).toEqual([]);
  });

  it.each(ACENTOS)("acento %s, con vidrio y luces (el peor caso)", (hex) => {
    expect(fallan(temaCon({ colores: { acento: hex, grises: defecto().colores.grises } }))).toEqual([]);
  });

  it("todas las superficies × fondos con dos acentos", () => {
    for (const superficie of ["vidrio", "solida", "contorno"] as const) {
      for (const fondo of ["luces", "liso", "trama"] as const) {
        for (const hex of ["#f5c518", "#4b0082"]) {
          expect(fallan(temaCon({ superficie, fondo, colores: { acento: hex, grises: defecto().colores.grises } })), `${superficie}/${fondo}/${hex}`).toEqual([]);
        }
      }
    }
  });

  it("todos los tintes × una vuelta de matices de gris", () => {
    for (const tinte of ["nulo", "leve", "medio", "fuerte"] as const) {
      for (const matiz of [0, 60, 120, 200, 286, 340]) {
        expect(fallan(temaCon({ colores: { acento: "#2563eb", grises: { matiz, tinte } } })), `${tinte}/${matiz}`).toEqual([]);
      }
    }
  });

  it("la salida de las dos modalidades existe: oscuro y claro", () => {
    const modos = new Set(derivarTema(temaCon({ colores: { acento: "#2563eb", grises: { matiz: 10, tinte: "fuerte" } } }), null).pares.map((p) => p.modo));
    expect([...modos].sort()).toEqual(["claro", "oscuro"]);
  });
});

describe("un valor malicioso no llega a la salida", () => {
  const MALO = "red;}</style><script>alert(1)</script>";
  const limpio = (css: string | null) => {
    expect(css ?? "").not.toMatch(/<|<\/style|<script|alert|red;}/);
  };

  it("en cada campo del tema: la importación lo rechaza y la lectura lo descarta", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON suelto de prueba: se le meten formas inválidas a propósito
    const campos: [string, (t: Record<string, any>) => void][] = [
      ["modo", (t) => (t.modo = MALO)],
      ["acento", (t) => (t.colores.acento = MALO)],
      ["matiz", (t) => (t.colores.grises.matiz = MALO)],
      ["tinte", (t) => (t.colores.grises.tinte = MALO)],
      ["titulos", (t) => (t.tipografia.titulos = MALO)],
      ["texto", (t) => (t.tipografia.texto = MALO)],
      ["tamano", (t) => (t.tipografia.tamano = MALO)],
      ["rotulos", (t) => (t.tipografia.rotulos = MALO)],
      ["forma", (t) => (t.forma = MALO)],
      ["densidad", (t) => (t.densidad = MALO)],
      ["superficie", (t) => (t.superficie = MALO)],
      ["fondo", (t) => (t.fondo = MALO)],
      ["logo", (t) => (t.logo = MALO)],
      ["vocabulario", (t) => (t.vocabulario = { oportunidad: MALO, contacto: "a", cuenta: "b", toque: "c", tarea: "d" })],
    ];
    for (const [nombre, poner] of campos) {
      const crudo = JSON.parse(JSON.stringify(EJEMPLO_DEL_CONTRATO));
      poner(crudo);
      expect(validarTema(crudo).ok, `estricto: ${nombre}`).toBe(false);
      const leido = leerTema(crudo);
      const salida = derivarTema(leido, null);
      const css = cssDaMarca(salida.cor, ESCOPO_DA_ORGANIZACAO, salida.extras).css;
      limpio(css);
      expect(Object.values(salida.attrs).every((v) => /^[a-z]+$/.test(v))).toBe(true);
    }
  });

  it("el nombre (texto libre) se acepta pero nunca llega al CSS ni a los atributos", () => {
    const t = { ...EJEMPLO_DEL_CONTRATO, nombre: MALO.slice(0, 60) };
    const r = validarTema(t);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const salida = derivarTema(r.tema, null);
    const css = cssDaMarca(salida.cor, ESCOPO_DA_ORGANIZACAO, salida.extras).css;
    limpio(css);
    expect(JSON.stringify(salida.attrs)).not.toContain("script");
  });

  it("claves extra con basura: se conservan en el JSON pero no llegan a la salida", () => {
    const r = validarTema({ ...EJEMPLO_DEL_CONTRATO, extra1: MALO, __proto__: { x: MALO } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const salida = derivarTema(r.tema, null);
    limpio(cssDaMarca(salida.cor, ESCOPO_DA_ORGANIZACAO, salida.extras).css);
  });

  it("la allowlist de cssDaMarca recusa un valor suelto aunque alguien lo cuele por las extras", () => {
    const peligrosos: [string, string][] = [
      ["--radius-md", MALO],
      ["--color-bg", "red;}</style><script>"],
      ["--text-sm", "1rem;} body{display:none"],
      ["--lq-font-texto", "url(https://x.test/a.woff2)"],
      ["--spacing", "calc(1px + 2px)"],
      ["--x; } body { y", "1px"],
      ["--shadow-md", "0 0 #0000; color: red"],
    ];
    for (const [nombre, valor] of peligrosos) {
      const extras: ExtrasDelTema = { claro: [[nombre, valor]], escuro: [[nombre, valor]], comun: [], compacto: [] };
      const r = cssDaMarca(null, ESCOPO_DA_ORGANIZACAO, extras);
      expect(r.css, `${nombre}: ${valor}`).toBeNull();
      expect(r.motivos.length).toBeGreaterThan(0);
    }
    // y también en el bloque `compacto` y en `comun`
    expect(cssDaMarca(null, ESCOPO_DA_ORGANIZACAO, { claro: [], escuro: [], comun: [], compacto: [["--spacing", MALO]] }).css).toBeNull();
    expect(cssDaMarca(null, ESCOPO_DA_ORGANIZACAO, { claro: [], escuro: [], comun: [["--radius", MALO]], compacto: [] }).css).toBeNull();
  });

  it("las formas nuevas que SÍ pasan son las medidas, las palabras de la lista y la sombra vacía", () => {
    const ok: ExtrasDelTema = {
      claro: [["--radius-md", "12px"], ["--text-sm", "0.82250rem"], ["--shadow-md", "0 0 #0000"], ["--lq-rotulo", "none"], ["--lq-font-texto", "var(--font-archivo)"]],
      escuro: [["--radius-md", "12px"], ["--text-sm", "0.82250rem"], ["--shadow-md", "0 0 #0000"], ["--lq-rotulo", "none"], ["--lq-font-texto", "var(--font-archivo)"]],
      comun: [],
      compacto: [["--spacing", "0.22222rem"]],
    };
    const r = cssDaMarca(null, ESCOPO_DA_ORGANIZACAO, ok);
    expect(r.css).toContain("@media (min-width: 960px) {");
    expect(r.motivos).toEqual([]);
  });
});

describe("tope de tamaño", () => {
  it("mide bytes reales, no letras: 110.000 emojis pesan 440 KB aunque sean 220.000 unidades", () => {
    const r = validarTema(JSON.stringify({ formato: 1, extra: "😀".repeat(110_000) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problemas.join()).toMatch(/400 KB/);
  });
});
