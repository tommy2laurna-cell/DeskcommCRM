import type { Lead } from "@/lib/types/leads";

/** La vista «Espera»: las abiertas cruzadas por etapa y tiempo sin cambiar de etapa. El último tramo empieza donde Inicio cuenta «una semana o más». */
export const TRAMOS = [
  { id: "0", nombre: "Menos de un día", desde: 0 },
  { id: "1", nombre: "1 a 3 días", desde: 1 },
  { id: "4", nombre: "4 a 6 días", desde: 4 },
  { id: "7", nombre: "Una semana o más", desde: 7 },
] as const;

const DIA = 86_400_000;

/** El tramo en que está un negocio, por los días enteros que lleva en su etapa. */
export function tramoDe(lead: Pick<Lead, "stage_changed_at" | "created_at">, ahora: number): string {
  const dias = Math.floor(Math.max(0, ahora - Date.parse(lead.stage_changed_at ?? lead.created_at)) / DIA);
  return [...TRAMOS].reverse().find((x) => dias >= x.desde)?.id ?? "0";
}

/** Cada celda es una zona donde soltar: la etapa y el tramo van en su id. */
export const idDeCelda = (etapaId: string, tramo: string): string => `${etapaId}|${tramo}`;
export const etapaDeCelda = (id: string): string => id.split("|")[0] ?? id;
