/** El camino de un negocio por su embudo: a qué etapas llegó, cuándo y cuántos días estuvo en cada una. Puro. */

const DIA = 86_400_000;

export interface EtapaDelEmbudo {
  id: string;
  name: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
  is_archived: boolean;
}
export interface CambioDeEtapa {
  performed_at: string;
  payload: unknown;
}
export interface PasoDelRecorrido {
  id: string;
  nombre: string;
  paso: "hecho" | "actual" | "falta";
  /** Última vez que entró. `null` si no quedó registro: no se inventa una fecha. */
  llegada: string | null;
  /** Días enteros que pasó ahí, sumando todas sus entradas. `null` en una etapa de cierre o sin registro. */
  dias: number | null;
}

export function recorridoDelNegocio(
  lead: { stage_id: string; created_at: string; stage_changed_at: string | null },
  etapas: readonly EtapaDelEmbudo[],
  cambios: readonly CambioDeEtapa[],
  ahora: Date,
): PasoDelRecorrido[] {
  const entradas: { etapa: string; desde: string }[] = [];
  for (const c of cambios) {
    const p = (c.payload ?? {}) as { from_stage_id?: unknown; to_stage_id?: unknown };
    if (entradas.length === 0 && typeof p.from_stage_id === "string") entradas.push({ etapa: p.from_stage_id, desde: lead.created_at });
    if (typeof p.to_stage_id === "string") entradas.push({ etapa: p.to_stage_id, desde: c.performed_at });
  }
  // Sin registro del último cambio (negocios anteriores al historial o importados), vale lo que dice el negocio.
  if (entradas.at(-1)?.etapa !== lead.stage_id) entradas.push({ etapa: lead.stage_id, desde: lead.stage_changed_at ?? lead.created_at });

  const cierra = (e: EtapaDelEmbudo) => e.is_won || e.is_lost;
  const lista = etapas
    .filter((e) => e.id === lead.stage_id || (!cierra(e) && !e.is_archived))
    .sort((a, b) => Number(cierra(a)) - Number(cierra(b)) || a.position - b.position);
  const actual = lista.findIndex((e) => e.id === lead.stage_id);
  return lista.map((e, i) => {
    const mias = entradas.flatMap((x, k) => (x.etapa === e.id ? [{ desde: x.desde, hasta: entradas[k + 1]?.desde ?? ahora.toISOString() }] : []));
    return {
      id: e.id,
      nombre: e.name,
      paso: i < actual ? "hecho" : i === actual ? "actual" : "falta",
      llegada: mias.at(-1)?.desde ?? null,
      dias: cierra(e) || mias.length === 0 ? null : Math.floor(mias.reduce((n, x) => n + Math.max(0, Date.parse(x.hasta) - Date.parse(x.desde)), 0) / DIA),
    };
  });
}
