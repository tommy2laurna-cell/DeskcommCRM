/**
 * El TEMA editable de la organización (contrato: TEMAS.md, `formato: 1`).
 *
 * Mismo esquema que el CRM Base (`src/apariencia.ts`): un tema exportado de allá se importa acá y al revés. Guarda
 * ELECCIONES, no resultados: un color, un matiz de grises, una forma. Las superficies, la rampa y los textos se
 * calculan en `derivar.ts` cada vez que se aplica.
 *
 * Las opciones son listas CERRADAS (salvo el acento, el nombre y las cinco palabras), así que nada de lo que escribe
 * la persona llega crudo al CSS: o es un valor de una lista, o un `#RRGGBB` validado, o un entero, o letras que React
 * imprime como texto. Este archivo es puro: sin React, sin Next, sin red. Leer NUNCA lanza; validar es estricto.
 *
 * Diferencias con el Base, a propósito:
 *  - `logo`: en el Conectado el logo vive en su bucket (`branding.logo_path`). Se acepta al importar (se valida) pero
 *    se descarta, y se exporta siempre `null`.
 *  - `vocabulario`: se conserva y se exporta, pero este producto no lo aplica.
 */

export const FORMATO = 1;
/** Tope de un archivo de tema importado o de un tema recibido por la action. */
export const MAX_ARCHIVO = 400 * 1024;
export const MAX_LOGO = 200 * 1024;

export const MODOS = ["oscuro", "claro"] as const;
export type Modo = (typeof MODOS)[number];

/** Croma (OKLCH) de los grises por tinte. */
export const TINTES = { nulo: 0, leve: 0.006, medio: 0.014, fuerte: 0.026 } as const;
export type Tinte = keyof typeof TINTES;

/** Las cinco tipografías. `variable` es la custom property que `next/font/local` define en `<html>`. */
export const TIPOGRAFIAS = {
  geist: { nombre: "Geist", variable: "--font-geist" },
  archivo: { nombre: "Archivo", variable: "--font-archivo" },
  literata: { nombre: "Literata", variable: "--font-literata" },
  nunito: { nombre: "Nunito Sans", variable: "--font-nunito" },
  atkinson: { nombre: "Atkinson Hyperlegible Next", variable: "--font-atkinson" },
} as const;
export type Fuente = keyof typeof TIPOGRAFIAS;
export const FUENTES = Object.keys(TIPOGRAFIAS) as Fuente[];

export const TAMANOS = { chico: 0.94, normal: 1, grande: 1.1 } as const;
export type Tamano = keyof typeof TAMANOS;

export const ROTULOS = ["mono", "mayusculas", "normal"] as const;
export type Rotulos = (typeof ROTULOS)[number];

/** control / tarjeta / panel, en px. */
export const FORMAS = { recta: [3, 4, 6], suave: [7, 9, 14], redonda: [12, 13, 24] } as const;
export type Forma = keyof typeof FORMAS;

export const DENSIDADES = ["compacta", "normal", "amplia"] as const;
export type Densidad = (typeof DENSIDADES)[number];
export const SUPERFICIES = ["vidrio", "solida", "contorno"] as const;
export type Superficie = (typeof SUPERFICIES)[number];
export const FONDOS = ["luces", "liso", "trama"] as const;
export type Fondo = (typeof FONDOS)[number];
/** Disposición de la app: dónde está el menú y cómo se dibujan Inicio, el tablero y la ficha. Fichas en lib/plantillas/fichas.ts, estilos en app/plantillas.css. */
export const PLANTILLAS = ["clasica", "tanque", "relieve", "caudal", "mesa", "reloj"] as const;
export type Plantilla = (typeof PLANTILLAS)[number];

export const PALABRAS = ["oportunidad", "contacto", "cuenta", "toque", "tarea"] as const;
export type Palabra = (typeof PALABRAS)[number];

export interface Tema {
  formato: 1;
  nombre: string;
  /** Con cuál se empieza; oscuro/claro sigue siendo preferencia de cada persona. */
  modo: Modo;
  colores: { acento: string | null; grises: { matiz: number; tinte: Tinte } };
  tipografia: { titulos: Fuente; texto: Fuente; tamano: Tamano; rotulos: Rotulos };
  forma: Forma;
  densidad: Densidad;
  superficie: Superficie;
  fondo: Fondo;
  plantilla: Plantilla;
  /** Siempre `null` en el Conectado: el logo está en su bucket. */
  logo: null;
  vocabulario: Partial<Record<Palabra, string>> | null;
  /** Campos de primer nivel que esta versión no conoce: se ignoran al aplicar y se conservan al guardar y exportar. */
  extra?: Record<string, unknown>;
}

/** El tema por defecto (`{}` completado): tiene que verse igual que la app sin tema. */
export function defecto(): Tema {
  return {
    formato: 1,
    nombre: "Sin nombre",
    modo: "oscuro",
    colores: { acento: null, grises: { matiz: 286, tinte: "leve" } },
    tipografia: { titulos: "geist", texto: "geist", tamano: "normal", rotulos: "mono" },
    forma: "redonda",
    densidad: "normal",
    superficie: "vidrio",
    fondo: "luces",
    plantilla: "clasica",
    logo: null,
    vocabulario: null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Leer (tolerante) y validar (estricto): un solo recorrido; la diferencia es qué se hace con los problemas.
// ---------------------------------------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const HEX = /^#[0-9a-fA-F]{6}$/;
const UNA_PALABRA = /^\p{L}{2,30}$/u;
const LOGO = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const CONOCIDAS = new Set(["formato", "nombre", "modo", "colores", "tipografia", "forma", "densidad", "superficie", "fondo", "plantilla", "logo", "vocabulario"]);
const PELIGROSAS = new Set(["__proto__", "constructor", "prototype"]);

const bytesDeLogo = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/** Por qué un logo (data URL) no sirve, o `null` si sirve. Solo se usa para validar lo que viene del Base. */
export function problemaDeLogo(v: unknown): string | null {
  if (typeof v !== "string") return "tiene que ser una imagen PNG o WebP (o null)";
  const m = LOGO.exec(v);
  if (!m) return "tiene que ser una imagen PNG o WebP";
  if (bytesDeLogo(m[2]!) > MAX_LOGO) return `pesa más de ${MAX_LOGO / 1024} KB`;
  try {
    const cabeza = atob(m[2]!.slice(0, 16));
    const png = cabeza.startsWith("\x89PNG");
    const webp = cabeza.startsWith("RIFF") && cabeza.slice(8, 12) === "WEBP";
    if (m[1] === "png" ? !png : !webp) return "el contenido no es una imagen del tipo que dice";
  } catch {
    return "no es una imagen válida";
  }
  return null;
}

function analizar(entrada: unknown): { tema: Tema; problemas: string[] } {
  const p: string[] = [];
  let raw = entrada;
  if (typeof raw === "string") {
    if (new TextEncoder().encode(raw).length > MAX_ARCHIVO) return { tema: defecto(), problemas: [`el archivo pesa más de ${MAX_ARCHIVO / 1024} KB`] };
    try {
      raw = JSON.parse(raw);
    } catch {
      return { tema: defecto(), problemas: ["no es un JSON válido"] };
    }
  }
  const t = defecto();
  if (!esObj(raw)) return { tema: t, problemas: ["tiene que ser un objeto JSON"] };

  if (raw.formato === undefined) p.push("formato: falta (tiene que ser 1)");
  else if (typeof raw.formato === "number" && Number.isInteger(raw.formato) && raw.formato > FORMATO) {
    return { tema: t, problemas: [`formato ${raw.formato}: es de una versión más nueva de la app; actualizala para usarlo`] };
  } else if (raw.formato !== FORMATO) p.push("formato: tiene que ser 1");

  const tomar = <T,>(v: unknown, ok: (x: unknown) => x is T, def: T, ruta: string, esperado: string): T => {
    if (v === undefined) return def;
    if (ok(v)) return v;
    p.push(`${ruta}: ${esperado}`);
    return def;
  };
  const de = <K extends string>(lista: readonly K[]) => (x: unknown): x is K => typeof x === "string" && (lista as readonly string[]).includes(x);
  const sub = (v: unknown, ruta: string): Obj => {
    if (v === undefined) return {};
    if (esObj(v)) return v;
    p.push(`${ruta}: tiene que ser un objeto`);
    return {};
  };

  const nombre = typeof raw.nombre === "string" ? raw.nombre.trim() : raw.nombre;
  t.nombre = tomar(nombre, (x): x is string => typeof x === "string" && x.length >= 1 && x.length <= 60, t.nombre, "nombre", "texto de 1 a 60 caracteres");
  t.modo = tomar(raw.modo, de(MODOS), t.modo, "modo", "oscuro o claro");

  const col = sub(raw.colores, "colores");
  if (col.acento !== undefined && col.acento !== null) {
    if (typeof col.acento === "string" && HEX.test(col.acento)) t.colores.acento = col.acento.toLowerCase();
    else p.push("colores.acento: color #RRGGBB");
  }
  const gri = sub(col.grises, "colores.grises");
  t.colores.grises.matiz = tomar(gri.matiz, (x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 359, t.colores.grises.matiz, "colores.grises.matiz", "entero de 0 a 359");
  t.colores.grises.tinte = tomar(gri.tinte, de(Object.keys(TINTES) as Tinte[]), t.colores.grises.tinte, "colores.grises.tinte", "nulo, leve, medio o fuerte");

  const tip = sub(raw.tipografia, "tipografia");
  t.tipografia.titulos = tomar(tip.titulos, de(FUENTES), t.tipografia.titulos, "tipografia.titulos", FUENTES.join(", "));
  t.tipografia.texto = tomar(tip.texto, de(FUENTES), t.tipografia.texto, "tipografia.texto", FUENTES.join(", "));
  t.tipografia.tamano = tomar(tip.tamano, de(Object.keys(TAMANOS) as Tamano[]), t.tipografia.tamano, "tipografia.tamano", "chico, normal o grande");
  t.tipografia.rotulos = tomar(tip.rotulos, de(ROTULOS), t.tipografia.rotulos, "tipografia.rotulos", "mono, mayusculas o normal");

  t.forma = tomar(raw.forma, de(Object.keys(FORMAS) as Forma[]), t.forma, "forma", "recta, suave o redonda");
  t.densidad = tomar(raw.densidad, de(DENSIDADES), t.densidad, "densidad", "compacta, normal o amplia");
  t.superficie = tomar(raw.superficie, de(SUPERFICIES), t.superficie, "superficie", "vidrio, solida o contorno");
  t.fondo = tomar(raw.fondo, de(FONDOS), t.fondo, "fondo", "luces, liso o trama");
  t.plantilla = tomar(raw.plantilla, de(PLANTILLAS), t.plantilla, "plantilla", PLANTILLAS.join(", "));

  // El logo del Base se valida (un archivo roto se avisa igual) y se descarta: acá el logo tiene su propio escritor.
  if (raw.logo !== undefined && raw.logo !== null) {
    const m = problemaDeLogo(raw.logo);
    if (m) p.push(`logo: ${m}`);
  }

  if (raw.vocabulario !== undefined && raw.vocabulario !== null) {
    if (!esObj(raw.vocabulario)) p.push("vocabulario: tiene que ser un objeto con las cinco palabras (o null)");
    else {
      const voc: Partial<Record<Palabra, string>> = {};
      for (const k of PALABRAS) {
        const w = raw.vocabulario[k];
        if (typeof w === "string" && UNA_PALABRA.test(w)) voc[k] = w;
        else p.push(`vocabulario.${k}: una sola palabra, solo letras (2 a 30)`);
      }
      if (Object.keys(voc).length) t.vocabulario = voc;
    }
  }

  const extra: Obj = {};
  for (const [k, v] of Object.entries(raw)) if (!CONOCIDAS.has(k) && !PELIGROSAS.has(k)) extra[k] = v;
  if (Object.keys(extra).length) t.extra = extra;

  return { tema: t, problemas: p };
}

/** Lectura tolerante (render): nunca lanza. Un campo inválido cae a fábrica solo él; formato mayor que 1 se ignora entero. */
export function leerTema(raw: unknown): Tema {
  try {
    return analizar(raw).tema;
  } catch {
    return defecto();
  }
}

export type Validacion = { ok: true; tema: Tema } | { ok: false; problemas: string[] };

/** Lectura estricta (importar, guardar): junta TODOS los problemas y, si hay alguno, no devuelve tema. */
export function validarTema(raw: unknown): Validacion {
  try {
    const { tema, problemas } = analizar(raw);
    return problemas.length ? { ok: false, problemas } : { ok: true, tema };
  } catch {
    return { ok: false, problemas: ["no se pudo leer el tema"] };
  }
}

/** El objeto del tema tal como se exporta y se guarda (jsonb). Lo que viene de fábrica va como `null`. */
export function aObjeto(t: Tema): Record<string, unknown> {
  const salida: Obj = {
    formato: FORMATO,
    nombre: t.nombre,
    modo: t.modo,
    colores: { acento: t.colores.acento, grises: { matiz: t.colores.grises.matiz, tinte: t.colores.grises.tinte } },
    tipografia: { ...t.tipografia },
    forma: t.forma,
    densidad: t.densidad,
    superficie: t.superficie,
    fondo: t.fondo,
    ...(t.plantilla === "clasica" ? {} : { plantilla: t.plantilla }), // sin plantilla, el archivo queda igual que antes
    logo: null,
    vocabulario: t.vocabulario ? { ...t.vocabulario } : null,
  };
  for (const [k, v] of Object.entries(t.extra ?? {})) if (!CONOCIDAS.has(k) && !PELIGROSAS.has(k)) salida[k] = v;
  return salida;
}

/** El JSON del tema (el mismo que sirve en el CRM Base). */
export const exportar = (t: Tema): string => JSON.stringify(aObjeto(t), null, 2);

/** Importar un archivo: estricto y con tope de tamaño. No guarda nada: devuelve el tema o la lista de problemas. */
export function importar(texto: string): Validacion {
  if (new TextEncoder().encode(texto).length > MAX_ARCHIVO) return { ok: false, problemas: [`el archivo pesa más de ${MAX_ARCHIVO / 1024} KB`] };
  return validarTema(texto);
}

/** ¿Es igual al de fábrica? (el nombre no cuenta: no cambia nada en pantalla). */
export function esDefecto(t: Tema): boolean {
  const a = aObjeto(t);
  const b = aObjeto(defecto());
  a.nombre = b.nombre;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * El tema guardado en `settings.branding.tema`, leído sin confiar en nada. `null` = la organización no tiene tema
 * (o el que hay es de una versión más nueva y se ignora): es el caso de fábrica y no emite nada.
 */
export function temaDeSettings(settings: unknown): Tema | null {
  if (!esObj(settings)) return null;
  const branding = settings.branding;
  if (!esObj(branding)) return null;
  const bruto = branding.tema;
  if (!esObj(bruto)) return null;
  const { tema, problemas } = analizar(bruto);
  // Formato futuro: se ignora entero. Con problemas de campo, lo bueno se conserva.
  if (problemas.some((x) => x.startsWith("formato "))) return null;
  return tema;
}
