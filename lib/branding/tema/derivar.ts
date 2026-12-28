/**
 * Del tema (ELECCIONES) a los tokens (RESULTADOS) del Conectado. Puro: sin React, sin Next, sin red, nunca lanza.
 *
 * Qué calcula, y con qué reutiliza:
 *  - Grises: en OKLCH, con la luminosidad de los grises de hoy (`app/globals.css`) y el matiz y tinte elegidos,
 *    recortados a sRGB (`rampa.ts`). Con matiz 286 y tinte `leve` NO se emite nada: ganan los hex de hoy.
 *  - Textos: se mueve solo la luminosidad hasta cumplir 4,5:1 contra TODAS las superficies reales del tema (con vidrio,
 *    el peor punto compuesto, no el color plano).
 *  - Acento: lo hace `derivarMarca` (contraste.ts) sobre una régua cuyas superficies son las del tema, más un papel
 *    nuevo: el acento como TEXTO (4,5:1), que la régua de fábrica solo medía como componente (3:1).
 *  - Estados (ok, atención, error, info): se mueven solo si con los grises nuevos dejan de leerse.
 *
 * Lo que sale son `Declaracao[]` (nombre/valor) que `cssDaMarca` serializa por la allowlist, y la lista de lo que se
 * corrigió, para que el editor lo cuente. Si el tema es el de fábrica, no sale NADA (`esVacio`): el CSS no cambia.
 */

import { derivarMarca, melhorFrenteSobre, razaoDeContraste, type Papel, type Regua, type TemaDaRegua } from "../contraste";
import { declaracoesDoTema, type Declaracao, type ExtrasDelTema } from "../css";
import { compor, GRAUS, hexParaOklch, hexParaRgb, ehHexValido, normalizarHex, oklchParaHex, stop, type Rampa } from "../rampa";
import { REGUA_DO_PRODUTO } from "../regua-do-produto";
import type { CorResolvida } from "../resolve";
import { FORMAS, TAMANOS, TINTES, TIPOGRAFIAS, type Modo, type Tema } from "./esquema";

type Mode = "claro" | "escuro";
const MODOS_INTERNOS: readonly Mode[] = ["escuro", "claro"];

const MINIMO_TEXTO = 4.5;
const MINIMO_COMPONENTE = 3;
/** Semilla de marca cuando nadie eligió acento: acromática, así `derivarMarca` usa la rampa del producto tal cual. */
const SEMILLA_DEL_PRODUCTO = "#808080";

// ---------------------------------------------------------------------------------------------------------------------
// Los grises de hoy (app/globals.css y app/liquid.css), por modo. De acá salen las luminosidades.
// ---------------------------------------------------------------------------------------------------------------------

type Grises = {
  bg: string; surface: string; elevated: string; border: string; borderStrong: string;
  text: string; muted: string; subtle: string; n: string[];
  fondoA: string; fondoB: string; s1: string; s2: string; s3: string; filaHover: string;
};

const FABRICA: Record<Mode, Grises> = {
  escuro: {
    bg: "#0a0a0b", surface: "#121216", elevated: "#1a1a20", border: "#26262d", borderStrong: "#3a3a44",
    text: "#f5f5f7", muted: "#c9c9d1", subtle: "#8e8e99",
    n: ["#f5f5f7", "#e4e4e9", "#c9c9d1", "#8e8e99", "#5f5f6b", "#43434d", "#2e2e36", "#22222a", "#1a1a20", "#121216", "#0a0a0b"],
    fondoA: "#0c0c10", fondoB: "#08080a", s1: "#16161b", s2: "#18181d", s3: "#1b1b21", filaHover: "#22222a",
  },
  claro: {
    bg: "#eef0f4", surface: "#f7f8fa", elevated: "#ffffff", border: "#e1e3ea", borderStrong: "#cdd0da",
    text: "#0e0e12", muted: "#3a3a45", subtle: "#5c5c69",
    n: ["#f7f8fa", "#eef0f4", "#e1e3ea", "#cdd0da", "#9a9dab", "#70737f", "#52545f", "#3a3a45", "#22232b", "#0e0e12", "#07070a"],
    fondoA: "#f3f4f8", fondoB: "#e8ebf1", s1: "#f6f7fa", s2: "#f8f9fb", s3: "#fbfbfd", filaHover: "#ffffff",
  },
};

/** Opacidad del vidrio por nivel (v1 tarjeta, v2 barra, v3 modal), de liquid.css. */
const VIDRIO_A: Record<Mode, readonly [number, number, number]> = { escuro: [0.55, 0.64, 0.74], claro: [0.6, 0.68, 0.78] };
const FILA_A: Record<Mode, number> = { escuro: 0.92, claro: 0.94 };
/** Cuántos tonos del acento usan las plantillas para las etapas (el mismo número que en el CRM Base). */
export const TONOS_RIO = 6;
/** Las luces del fondo (liquid.css): la del acento y las dos fijas, con su opacidad. */
const LUCES: Record<Mode, { acento: number; otras: readonly [readonly [string, number], readonly [string, number]] }> = {
  escuro: { acento: 0.3, otras: [["#46508c", 0.26], ["#283c6e", 0.32]] },
  claro: { acento: 0.14, otras: [["#788cdc", 0.22], ["#96afe6", 0.3]] },
};
const VELO: Record<Mode, readonly [string, number]> = { escuro: ["#000000", 0.58], claro: ["#141620", 0.38] };

/** Estados de fábrica: color de punto, color de texto y opacidad de su fondo suave. */
const ESTADOS = [
  { id: "success", lq: "ok", nombre: "ok" },
  { id: "warning", lq: "aten", nombre: "atención" },
  { id: "error", lq: "err", nombre: "error" },
  { id: "info", lq: "info", nombre: "info" },
] as const;
const ESTADO_FABRICA: Record<Mode, Record<(typeof ESTADOS)[number]["id"], { base: string; fg: string; a: number }>> = {
  escuro: {
    success: { base: "#4ade80", fg: "#86efac", a: 0.14 }, warning: { base: "#fbbf24", fg: "#fcd34d", a: 0.14 },
    error: { base: "#f87171", fg: "#fca5a5", a: 0.14 }, info: { base: "#8aa4d6", fg: "#b0c3e8", a: 0.14 },
  },
  claro: {
    success: { base: "#146c34", fg: "#0f5a2a", a: 0.1 }, warning: { base: "#92600a", fg: "#7a4e06", a: 0.12 },
    error: { base: "#b42318", fg: "#912018", a: 0.1 }, info: { base: "#3f5f9e", fg: "#2f4a7d", a: 0.1 },
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Tipos de salida
// ---------------------------------------------------------------------------------------------------------------------

export type Correccion =
  | { codigo: "acento"; modo: Modo; hex: string }
  | { codigo: "texto"; modo: Modo; nombre: string; hex: string }
  | { codigo: "estado"; modo: Modo; nombre: string; hex: string }
  | { codigo: "sin_salida"; modo: Modo };

export interface Par {
  modo: Modo;
  par: string;
  ratio: number;
  minimo: number;
  ok: boolean;
}

export interface SalidaDelTema {
  /** El acento re-derivado contra las superficies del tema, o `null` si el tema no lo toca (rige la pila de siempre). */
  cor: CorResolvida | null;
  /** Siempre el acento derivado contra las superficies del tema: es el que muestra la vista previa del editor. */
  corCompleta: CorResolvida;
  extras: ExtrasDelTema;
  /** `data-*` para el contenedor de la organización. Solo los que tienen alguna regla en liquid.css. */
  attrs: Record<string, string>;
  /** Nada que emitir: el tema es de fábrica. */
  esVacio: boolean;
  correcciones: Correccion[];
  pares: Par[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------------------------------------------------

const rgba = (hex: string, a: number) => {
  const { r, g, b } = hexParaRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
const peor = (color: string, contra: readonly string[]) => Math.min(...contra.map((r) => razaoDeContraste(color, r)));
const unicos = (xs: readonly string[]) => [...new Set(xs)];

/** Grises del tema: la luminosidad de cada paso es la de hoy; matiz y croma son los elegidos. */
function grisesDe(matiz: number, tinte: keyof typeof TINTES, modo: Mode): Grises {
  const f = FABRICA[modo];
  if (matiz === 286 && tinte === "leve") return { ...f, n: [...f.n] };
  const rc = (hex: string) => oklchParaHex({ L: hexParaOklch(hex).L, C: TINTES[tinte], h: matiz });
  return {
    bg: rc(f.bg), surface: rc(f.surface), elevated: rc(f.elevated), border: rc(f.border), borderStrong: rc(f.borderStrong),
    text: rc(f.text), muted: rc(f.muted), subtle: rc(f.subtle), n: f.n.map(rc),
    fondoA: rc(f.fondoA), fondoB: rc(f.fondoB), s1: rc(f.s1), s2: rc(f.s2), s3: rc(f.s3), filaHover: rc(f.filaHover),
  };
}

type Superficies = { fondo: string[]; superficie: string[]; elevada: string[]; campo: string };

/**
 * Lo que de verdad hay detrás de cada texto: el fondo (con sus luces, si las tiene), la superficie opaca y las
 * elevadas (filas, vidrio compuesto sobre cada punto del fondo y el modal con su velo, y el vidrio sólido).
 * `efectos-reducidos` pinta el sólido y el sistema puede apagar el vidrio, así que el sólido entra siempre.
 */
function superficiesReales(g: Grises, m: Mode, t: Tema, semilla: string): Superficies {
  const detras = new Set<string>([g.bg]);
  if (t.fondo === "luces") {
    detras.add(g.fondoA).add(g.fondoB);
    const l = LUCES[m];
    detras.add(compor(semilla, l.acento, g.fondoA));
    detras.add(compor(l.otras[0][0], l.otras[0][1], g.bg));
    detras.add(compor(l.otras[1][0], l.otras[1][1], g.fondoB));
  }
  const elevada = new Set<string>([g.elevated, g.s1, g.s2, g.s3]);
  for (const b of detras) elevada.add(compor(g.elevated, FILA_A[m], b));
  if (t.superficie === "vidrio") {
    const base = m === "escuro" ? g.surface : g.elevated;
    for (const b of detras) {
      for (const a of VIDRIO_A[m]) elevada.add(compor(base, a, b));
      elevada.add(compor(base, VIDRIO_A[m][2], compor(VELO[m][0], VELO[m][1], b)));
    }
  }
  const campo = compor("#ffffff", m === "escuro" ? 0.04 : 0.72, g.surface);
  return { fondo: [...detras], superficie: [g.surface], elevada: [...elevada], campo };
}

/** Mueve solo la luminosidad hasta que `ok(color)` se cumpla. `dir` +1 aclara, -1 oscurece. */
function mover(hex: string, dir: 1 | -1, ok: (x: string) => boolean): { hex: string; n: number } {
  const c = hexParaOklch(hex);
  let L = c.L;
  let n = 0;
  while (!ok(hex) && n++ < 400) {
    L += dir * 0.005;
    hex = oklchParaHex({ ...c, L });
  }
  return { hex, n };
}

/** La régua del producto con las superficies y los neutros del TEMA, y el acento medido también como texto. */
function reguaDelTema(porModo: Record<Mode, { s: Superficies; g: Grises }>): Regua {
  const armar = (m: Mode): TemaDaRegua => {
    const base = REGUA_DO_PRODUTO[m];
    const { s, g } = porModo[m];
    const refs = unicos([g.bg, g.surface, g.elevated, ...s.fondo, ...s.elevada, s.campo]);
    const papelDeTexto: Papel = {
      token: "--color-accent (como texto)",
      tipo: "texto",
      fonte: { tipo: "grau", indice: base.indices.accent, alfa: 1 },
      contra: null,
    };
    return {
      ...base,
      base: refs.map((hex, i) => ({ chave: i === 0 ? "--color-bg" : i === 1 ? "--color-surface" : i === 2 ? "--color-surface-elevated" : `--ref-${i}`, hex })),
      neutros: g.n as unknown as Rampa,
      // `::selection/color` sale de la caminata: pide que el acento más claro y el más oscuro de la rampa se lean entre sí, y
      // eso pelea con leer el acento COMO TEXTO contra las luces del fondo (amarillo en oscuro: sin salida). Con tema, la
      // selección se pinta con una mezcla fija que se lee con cualquier acento (liquid.css, `data-fondo`).
      papeis: [...base.papeis.filter((p) => !p.token.includes("::selection")), papelDeTexto],
    };
  };
  return { rampaDoProduto: REGUA_DO_PRODUTO.rampaDoProduto, claro: armar("claro"), escuro: armar("escuro") };
}

interface Colores {
  grises: Record<Mode, Grises>;
  /** Declaraciones por modo (grises + estados corregidos). Vacío si todo es de fábrica. */
  decls: Record<Mode, Declaracao[]>;
  cor: CorResolvida;
  /** `false` si la semilla es la del producto (no hay marca que emitir). */
  conMarca: boolean;
  correcciones: Correccion[];
  pares: Par[];
  /** Hex de los tokens finales por modo, para la vista previa y los tests. */
  fondoA: Record<Mode, string>;
}

const memoria = new Map<string, Colores>();
const TOPE = 48;

function declaracionesDeGrises(g: Grises, m: Mode): Declaracao[] {
  const d: Declaracao[] = [
    ["--color-bg", g.bg], ["--color-surface", g.surface], ["--color-surface-elevated", g.elevated],
    ["--color-border", g.border], ["--color-border-strong", g.borderStrong],
    ["--color-text", g.text], ["--color-text-muted", g.muted], ["--color-text-subtle", g.subtle],
  ];
  g.n.forEach((hex, i) => d.push([`--color-neutral-${GRAUS[i]}`, hex]));
  const base = m === "escuro" ? g.surface : g.elevated;
  d.push(
    ["--lq-fondo", g.bg], ["--lq-texto", g.text], ["--lq-cuerpo", g.muted], ["--lq-sec", g.subtle],
    ["--lq-superficie", g.surface], ["--lq-superficie-2", g.elevated],
    ["--lq-fondo-a", g.fondoA], ["--lq-fondo-b", g.fondoB],
    ["--lq-v1-bg", rgba(base, VIDRIO_A[m][0])], ["--lq-v2-bg", rgba(base, VIDRIO_A[m][1])], ["--lq-v3-bg", rgba(base, VIDRIO_A[m][2])],
    ["--lq-v1-solido", g.s1], ["--lq-v2-solido", g.s2], ["--lq-v3-solido", g.s3],
    ["--lq-fila", rgba(g.elevated, FILA_A[m])],
    ["--lq-fila-hover", m === "escuro" ? rgba(g.filaHover, 0.96) : g.filaHover],
  );
  return d;
}

function derivarColores(semillaElegida: string | null, matiz: number, tinte: keyof typeof TINTES, t: Tema, tocaElColor: boolean): Colores {
  const clave = JSON.stringify([semillaElegida, matiz, tinte, t.fondo, t.superficie, tocaElColor]);
  const guardado = memoria.get(clave);
  if (guardado) return guardado;

  const semilla = semillaElegida ?? SEMILLA_DEL_PRODUCTO;
  const correcciones: Correccion[] = [];
  const porModo = {} as Record<Mode, { s: Superficies; g: Grises }>;
  const grises = {} as Record<Mode, Grises>;
  const estados = {} as Record<Mode, Record<string, { base: string; fg: string; a: number }>>;
  const fabricaIgual = matiz === 286 && tinte === "leve";
  let hayCorreccion = false;

  for (const m of MODOS_INTERNOS) {
    const g = grisesDe(matiz, tinte, m);
    // El brillo de la luz del acento: con semilla acromática, el que ya tiene el producto (acento de la rampa).
    const s = superficiesReales(g, m, t, semilla);
    const refs = unicos([...s.fondo, ...s.superficie, ...s.elevada]);
    const dir = m === "escuro" ? 1 : -1;
    for (const [k, nombre] of [["text", "título"], ["muted", "cuerpo"], ["subtle", "secundario"]] as const) {
      const r = mover(g[k], dir, (x) => peor(x, refs) >= MINIMO_TEXTO);
      if (r.n > 0) {
        correcciones.push({ codigo: "texto", modo: m === "escuro" ? "oscuro" : "claro", nombre, hex: r.hex });
        hayCorreccion = true;
      }
      g[k] = r.hex;
      // Las neutras que son el mismo token (50 y 300 en oscuro = text y subtle) siguen a su gemelo.
      const i = FABRICA[m].n.indexOf(FABRICA[m][k]);
      if (i >= 0) g.n[i] = r.hex;
    }
    grises[m] = g;
    porModo[m] = { s, g };
    const est: Record<string, { base: string; fg: string; a: number }> = {};
    for (const e of ESTADOS) {
      const f = ESTADO_FABRICA[m][e.id];
      const base = mover(f.base, dir, (x) => peor(x, refs) >= MINIMO_COMPONENTE);
      // El fondo suave del estado se pinta con el punto YA corregido: el texto se mide contra ese.
      const fondoDe = (r: string) => compor(base.hex, f.a, r);
      const fg = mover(f.fg, dir, (x) => peor(x, [...refs, ...refs.map(fondoDe)]) >= MINIMO_TEXTO);
      if (fg.n > 0) correcciones.push({ codigo: "estado", modo: m === "escuro" ? "oscuro" : "claro", nombre: e.nombre, hex: fg.hex });
      if (base.n > 0) correcciones.push({ codigo: "estado", modo: m === "escuro" ? "oscuro" : "claro", nombre: e.nombre, hex: base.hex });
      est[e.id] = { base: base.hex, fg: fg.hex, a: f.a };
    }
    estados[m] = est;
  }

  const marca = derivarMarca(semilla, reguaDelTema(porModo));
  for (const m of MODOS_INTERNOS) {
    const tk = marca[m];
    const modo: Modo = m === "escuro" ? "oscuro" : "claro";
    if (tk.deslocamento !== 0) correcciones.push({ codigo: "acento", modo, hex: tk.accent });
  }
  for (const mo of marca.motivos) {
    if (mo.codigo === "accent_sem_contraste_possivel" && mo.tema) correcciones.push({ codigo: "sin_salida", modo: mo.tema === "escuro" ? "oscuro" : "claro" });
  }

  // Declaraciones por modo: o nada (todo de fábrica) o el juego completo de los dos modos, para que no se filtre uno al otro.
  const estadoCambio = ESTADOS.map((e) => tocaElColor && MODOS_INTERNOS.some((m) => {
    const a = estados[m][e.id]!;
    const f = ESTADO_FABRICA[m][e.id];
    return a.base !== f.base || a.fg !== f.fg;
  }));
  // Las correcciones solo se emiten si el tema toca el color: un tema de forma o tipografía no mueve ni un gris.
  const emitirGrises = !fabricaIgual || (hayCorreccion && tocaElColor);
  const decls = { claro: [] as Declaracao[], escuro: [] as Declaracao[] };
  for (const m of MODOS_INTERNOS) {
    if (emitirGrises) decls[m].push(...declaracionesDeGrises(grises[m], m));
    ESTADOS.forEach((e, i) => {
      if (!estadoCambio[i]) return;
      const x = estados[m][e.id]!;
      decls[m].push(
        [`--color-${e.id}`, x.base], [`--color-${e.id}-fg`, x.fg], [`--color-${e.id}-bg`, rgba(x.base, x.a)],
        [`--lq-${e.lq}`, x.base], [`--lq-${e.lq}-fg`, x.fg], [`--lq-${e.lq}-bg`, rgba(x.base, x.a)],
      );
    });
  }

  // Pares medidos con todo ya puesto (lo que se pinta de verdad).
  const pares: Par[] = [];
  for (const m of MODOS_INTERNOS) {
    const modo: Modo = m === "escuro" ? "oscuro" : "claro";
    const { s } = porModo[m];
    const g = grises[m];
    const tk = marca[m];
    const grupos: [string, string[]][] = [["el fondo", s.fondo], ["la superficie", s.superficie], ["la superficie elevada", s.elevada]];
    const add = (par: string, ratio: number, minimo: number) => pares.push({ modo, par, ratio, minimo, ok: ratio >= minimo });
    for (const [k, nombre] of [["text", "título"], ["muted", "cuerpo"], ["subtle", "secundario y tenue"]] as const) {
      for (const [gn, set] of grupos) add(`${nombre} sobre ${gn}`, peor(g[k], set), MINIMO_TEXTO);
    }
    const idxSoft = (REGUA_DO_PRODUTO[m].indices.soft ?? REGUA_DO_PRODUTO[m].indices.accent) + tk.deslocamento;
    const tintaSoft = stop(marca.rampa, idxSoft);
    const alfaSoft = REGUA_DO_PRODUTO[m].alfaDoSoft;
    const suave = (r: string) => (alfaSoft >= 1 ? tintaSoft : compor(stop(marca.rampa, REGUA_DO_PRODUTO[m].indices.accent + tk.deslocamento), alfaSoft, r));
    const anillo = stop(marca.rampa, (m === "escuro" ? 4 : 5) + tk.deslocamento);
    for (const [gn, set] of grupos) {
      add(`acento (texto) sobre ${gn}`, peor(tk.accent, set), MINIMO_TEXTO);
      add(`acento (texto) sobre acento suave en ${gn}`, peor(tk.accent, set.map(suave)), MINIMO_TEXTO);
      add(`anillo de foco contra ${gn}`, peor(anillo, set), MINIMO_COMPONENTE);
      for (const e of ESTADOS) {
        const x = estados[m][e.id]!;
        add(`${e.nombre} (texto) sobre ${gn}`, peor(x.fg, set), MINIMO_TEXTO);
        add(`${e.nombre} (texto) sobre su fondo en ${gn}`, peor(x.fg, set.map((r) => compor(x.base, x.a, r))), MINIMO_TEXTO);
        add(`${e.nombre} (punto) sobre ${gn}`, peor(x.base, set), MINIMO_COMPONENTE);
      }
    }
    add("texto sobre relleno de acento", razaoDeContraste(tk.accentFg, tk.accent), MINIMO_TEXTO);
    add("borde de campo activo contra el campo", razaoDeContraste(anillo, s.campo), MINIMO_COMPONENTE);
  }

  const papel = ehHexValido(semilla) ? "accent" : "marca";
  const cor: CorResolvida = { semente: normalizarHex(semilla), papel, derivada: marca };
  const salida: Colores = {
    grises, decls, cor, conMarca: semillaElegida !== null, correcciones, pares,
    fondoA: { claro: grises.claro.fondoA, escuro: grises.escuro.fondoA },
  };
  if (memoria.size >= TOPE) memoria.delete(memoria.keys().next().value as string);
  memoria.set(clave, salida);
  return salida;
}

// ---------------------------------------------------------------------------------------------------------------------
// Forma, densidad, tipografía
// ---------------------------------------------------------------------------------------------------------------------

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const rem = (n: number) => `${Math.round(n * 100000) / 100000}rem`;
/** La escala de espaciado de globals.css (--space-N), en px. */
const ESCALA_ESPACIO = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32] as const;
/** Control de 36 px = hoy. Compacta 32, amplia 42 (TEMAS.md). */
const FACTOR_DENSIDAD = { compacta: 32 / 36, normal: 1, amplia: 42 / 36 } as const;
const MEDIDAS_DENSIDAD = { compacta: ["40px", "16px"], amplia: ["56px", "32px"] } as const;
/** Los tamaños de texto de Tailwind que el tema escala. */
const TEXTOS_REM: readonly (readonly [string, number])[] = [
  ["xs", 0.75], ["sm", 0.875], ["base", 1], ["lg", 1.125], ["xl", 1.25], ["2xl", 1.5], ["3xl", 1.875], ["4xl", 2.25],
];

function declaracionesDeDensidad(d: "compacta" | "amplia"): Declaracao[] {
  const f = FACTOR_DENSIDAD[d];
  return [
    ["--spacing", rem(0.25 * f)],
    ...ESCALA_ESPACIO.map((n): Declaracao => [`--space-${n}`, px(n * 4 * f)]),
    ["--density-row", MEDIDAS_DENSIDAD[d][0]],
    ["--density-gap", MEDIDAS_DENSIDAD[d][1]],
  ];
}

function declaracionesComunes(t: Tema): Declaracao[] {
  const d: Declaracao[] = [];
  if (t.forma !== "redonda") {
    const [ctrl, card, panel] = FORMAS[t.forma];
    d.push(
      ["--radius-sm", t.forma === "recta" ? "2px" : "4px"],
      ["--radius-md", px(ctrl)], ["--radius-lg", px(card)], ["--radius-xl", px(panel)], ["--radius", px(ctrl)],
      ["--lq-r-ctrl", px(ctrl)], ["--lq-r-card", px(card)], ["--lq-r-panel", px(panel)],
    );
  }
  if (t.tipografia.texto !== "geist" || t.tipografia.titulos !== "geist") {
    d.push(
      ["--lq-font-texto", `var(${TIPOGRAFIAS[t.tipografia.texto].variable})`],
      ["--lq-font-titulos", `var(${TIPOGRAFIAS[t.tipografia.titulos].variable})`],
    );
  }
  if (t.tipografia.tamano !== "normal") {
    const f = TAMANOS[t.tipografia.tamano];
    for (const [k, v] of TEXTOS_REM) d.push([`--text-${k}`, rem(v * f)]);
  }
  if (t.densidad === "amplia") d.push(...declaracionesDeDensidad("amplia"));
  // `solida` y `contorno` bajan la sombra con los tokens de sombra (la clase de vidrio la maneja liquid.css).
  if (t.superficie === "solida") {
    d.push(["--shadow-md", "var(--shadow-sm)"], ["--shadow-lg", "var(--shadow-sm)"], ["--shadow-xl", "var(--shadow-sm)"]);
  } else if (t.superficie === "contorno") {
    for (const k of ["xs", "sm", "md", "lg", "xl"]) d.push([`--shadow-${k}`, "0 0 #0000"]);
  }
  return d;
}

// ---------------------------------------------------------------------------------------------------------------------
// Entrada pública
// ---------------------------------------------------------------------------------------------------------------------

/**
 * @param semillaDeLaPila el acento que ya resuelve la pila de marca (organización, instalación o `.env`), o `null`.
 *   El tema manda: si trae `colores.acento`, ese gana.
 */
export function derivarTema(t: Tema, semillaDeLaPila: string | null): SalidaDelTema {
  const elegida = t.colores.acento ?? (semillaDeLaPila && ehHexValido(semillaDeLaPila) ? normalizarHex(semillaDeLaPila) : null);
  const { matiz, tinte } = t.colores.grises;
  const fabricaIgual = matiz === 286 && tinte === "leve";
  // El acento se re-deriva contra las superficies del tema solo cuando el tema las cambia (o trae acento propio).
  const tocaElColor = t.colores.acento !== null || !fabricaIgual || t.fondo !== "luces" || t.superficie !== "vidrio";
  const col = derivarColores(elegida, matiz, tinte, t, tocaElColor);
  const comun = declaracionesComunes(t);
  const compacto = t.densidad === "compacta" ? declaracionesDeDensidad("compacta") : [];
  const hayColor = col.decls.claro.length > 0 || col.decls.escuro.length > 0;

  // Seis tonos del acento, del más suave al pleno, cada uno con el texto que se lee encima. La clásica no los usa: su CSS no cambia.
  const rio: Record<Mode, Declaracao[]> = { claro: [], escuro: [] };
  const derivada = col.cor.derivada;
  if (t.plantilla !== "clasica" && derivada) {
    for (const m of MODOS_INTERNOS) {
      for (let i = 0; i < TONOS_RIO; i++) {
        const tono = compor(derivada[m].accent, 0.16 + (0.84 * i) / (TONOS_RIO - 1), col.grises[m].elevated);
        rio[m].push([`--rio-${i}`, tono], [`--rio-${i}t`, melhorFrenteSobre(tono)]);
      }
    }
  }

  const attrs: Record<string, string> = {};
  if (t.plantilla !== "clasica") attrs["data-plantilla"] = t.plantilla;
  if (t.superficie !== "vidrio") attrs["data-superficie"] = t.superficie;
  // `data-fondo` va siempre que haya algo del tema: las `luces` se vuelven a pintar con el acento del tema.
  if (t.fondo !== "luces" || tocaElColor) attrs["data-fondo"] = t.fondo;
  if (t.tipografia.rotulos === "normal") attrs["data-rotulos"] = "normal";

  const esVacio = !tocaElColor && !hayColor && comun.length === 0 && compacto.length === 0 && Object.keys(attrs).length === 0;
  return {
    cor: tocaElColor ? col.cor : null,
    corCompleta: col.cor,
    extras: { claro: [...col.decls.claro, ...rio.claro], escuro: [...col.decls.escuro, ...rio.escuro], comun, compacto, sinMarca: !col.conMarca },
    attrs,
    esVacio,
    correcciones: col.correcciones,
    pares: col.pares,
  };
}

/**
 * Todas las variables de un modo, planas, para la VISTA PREVIA del editor: se ponen como `style` de un contenedor propio,
 * así el tema sin guardar nunca toca la app (ni `<html>`, ni el `<style>` de la organización).
 */
export function variablesDeVista(salida: SalidaDelTema, modo: Modo): Record<string, string> {
  const m: Mode = modo === "claro" ? "claro" : "escuro";
  const decls = [
    ...declaracoesDoTema(salida.corCompleta, m, false),
    ...salida.extras[m],
    ...salida.extras.comun,
    ...salida.extras.compacto,
  ];
  return Object.fromEntries(decls);
}

/** `melhorFrenteSobre` se reexporta solo para que la vista previa pinte el texto de los botones igual que el producto. */
export { melhorFrenteSobre };
