/** Cuentas de los dibujos de las plantillas. Puro: sin React ni datos. */

/** Tono del río (0 a 5) para la etapa `i` de `n`: de la más suave a la plena. */
export const tonoDeEtapa = (i: number, n: number): number => (n < 2 ? 5 : Math.round((i / (n - 1)) * 5));

/** Las variables CSS de fondo y texto de una etapa (`--f`, `--t`), con los tonos que calcula `tema/derivar.ts`. */
export const tintaDeEtapa = (i: number, n: number): Record<string, string> => {
  const t = tonoDeEtapa(i, n);
  return { "--f": `var(--rio-${t})`, "--t": `var(--rio-${t}t)` };
};

/** Curva suave por una lista de puntos. */
export function curva(p: readonly (readonly [number, number])[]): string {
  const [primero, ...resto] = p;
  if (!primero) return "";
  let d = `M${primero[0]} ${primero[1]}`;
  let previo = primero;
  for (const q of resto) {
    const m = (previo[0] + q[0]) / 2;
    d += `C${m} ${previo[1]} ${m} ${q[1]} ${q[0]} ${q[1]}`;
    previo = q;
  }
  return d;
}

/** El perfil de montañas del tablero: un pico por columna. `v` va de 0 a 1; cada columna mide 200 de ancho y la base está en 176. */
export function perfil(v: readonly number[]): string {
  const p: [number, number][] = [[0, 176]];
  v.forEach((h, i) => {
    p.push([i * 200 + 100, 176 - h * 138]);
    const sigue = v[i + 1];
    if (sigue !== undefined) p.push([(i + 1) * 200, 176 - Math.min(h, sigue) * 34]);
  });
  p.push([v.length * 200, 176]);
  return curva(p);
}
