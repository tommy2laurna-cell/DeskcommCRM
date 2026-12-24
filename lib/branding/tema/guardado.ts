/**
 * Cómo se arma lo que se manda a `fn_definir_marca_da_organizacion` (SQL 0157/0158).
 *
 * La función REEMPLAZA el objeto `settings.branding` entero y solo preserva `logo_path`. Entonces toda acción que guarda
 * nombre, color o tema tiene que leer lo que hay y mandar todo junto: si no, guardar el nombre borra el tema, y
 * guardar el tema borra el nombre. Esto es puro (sin red ni Next) justamente para poder probarlo.
 *
 * La función SQL no valida claves: acepta cualquier objeto (solo mira `accent_hex`), así que `tema` pasa sin tocarla.
 * Si dos admins guardan a la vez, el segundo recibe `branding_conflict`: ver `brandingLeido` y la migración 0303.
 */

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** El objeto `settings.branding` actual (sin `logo_path`, que la función SQL preserva sola), o `{}`. */
export function brandingActual(settings: unknown): Obj {
  if (!esObj(settings) || !esObj(settings.branding)) return {};
  const { logo_path: _logo, ...resto } = settings.branding;
  void _logo;
  return resto;
}

/** Lo que la pantalla leyó, como texto opaco: vuelve con el guardado y la función SQL 0303 lo compara con la fila. */
export const brandingLeido = (settings: unknown): string => JSON.stringify(brandingActual(settings));

/** Conflicto que levanta `fn_definir_marca_si_no_cambio`. */
export const esConflictoDeMarca = (error: { message: string }): boolean =>
  error.message.includes("marca_cambio_mientras_tanto");

/**
 * La llamada SQL que guarda. Con `leido` compara contra lo que vio la pantalla; sin él (una pestaña abierta desde antes
 * de actualizar) usa lo que se acaba de leer, que igual cubre dos guardados simultáneos.
 */
export function guardadoDeMarca(org: string, actor: string, settings: unknown, marca: Obj | null, leido?: string) {
  let previo: unknown = brandingActual(settings);
  if (leido !== undefined) {
    try {
      previo = JSON.parse(leido);
    } catch {
      // Un texto que no es JSON no es lo que mandó la pantalla: nunca coincide.
      previo = { ilegible: true };
    }
  }
  return ["fn_definir_marca_si_no_cambio", { p_org: org, p_actor: actor, p_marca: marca, p_leido: previo }] as const;
}

const vacio = (v: unknown) => v === undefined || v === null || v === "";

/**
 * `null` = "esta organización no habla de marca": la función borra la clave `branding` (conserva el logo si hay).
 * Es la forma de la 0157; un `{}` o `{app_name: null, accent_hex: null}` suelto dejaría un envelope vacío.
 */
function aNullSiVacio(marca: Obj): Obj | null {
  const hayAlgo = Object.entries(marca).some(([k, v]) => k !== "updated_by" && k !== "updated_at" && !vacio(v));
  return hayAlgo ? marca : null;
}

/** Guardar NOMBRE y COLOR: conserva el tema (y cualquier otra clave) que ya había. */
export function marcaConNombreYColor(
  settings: unknown,
  nuevo: { app_name: string | null; accent_hex: string | null },
  actor: { id: string; ahora: string },
): Obj | null {
  const { app_name: _a, accent_hex: _c, updated_by: _u, updated_at: _t, ...conservado } = brandingActual(settings);
  void [_a, _c, _u, _t];
  const marca: Obj = { ...conservado };
  if (nuevo.app_name !== null || nuevo.accent_hex !== null) {
    Object.assign(marca, { app_name: nuevo.app_name, accent_hex: nuevo.accent_hex, updated_by: actor.id, updated_at: actor.ahora });
  }
  return aNullSiVacio(marca);
}

/** Guardar el TEMA (o `null` = volver a lo de fábrica): conserva nombre, color y cualquier otra clave. */
export function marcaConTema(settings: unknown, tema: Obj | null): Obj | null {
  const { tema: _anterior, ...conservado } = brandingActual(settings);
  void _anterior;
  const marca: Obj = tema === null ? conservado : { ...conservado, tema };
  return aNullSiVacio(marca);
}
