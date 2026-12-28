/**
 * Datos de ejemplo para una organización vacía: contactos, negocios y tareas inventados, para ver el sistema andando antes de cargar los
 * propios. Van SIN teléfono ni mail a propósito: ninguna automatización tiene a dónde escribirles. Se reconocen por `source` y por
 * `source_metadata.ejemplo`, y se borran por los dos (un contacto real con ese origen, cargado a mano, no se toca). Uno al que se le
 * cambió el nombre o se le puso teléfono o mail ya es propio: queda, con sus negocios.
 */
export const ORIGEN_EJEMPLO = "ejemplo";
export const MARCA_EJEMPLO = { ejemplo: true } as const;

const DIA = 86_400_000;
export const CONTACTOS_EJEMPLO = ["Martina Quiroga", "Joaquín Sosa", "Lucía Benítez", "Facundo Ledesma", "Camila Arévalo", "Nicolás Paredes", "Agustina Molina", "Bruno Giménez"] as const;

/** [contacto, título, importe, lugar (0 a 1 entre las etapas abiertas, o cierre), entró hace, última novedad hace (días)] */
const NEGOCIOS: readonly (readonly [number, string, number, number | "won" | "lost", number, number])[] = [
  [0, "Pedido mensual", 184_000, 0, 2, 1],
  [1, "Presupuesto para el local", 960_000, 0, 6, 5],
  [2, "Renovación anual", 720_000, 0.34, 14, 3],
  [3, "Compra por mayor", 1_450_000, 0.34, 21, 12],
  [4, "Primera compra", 98_000, 0.67, 11, 2],
  [5, "Equipamiento completo", 2_300_000, 0.67, 30, 9],
  [6, "Servicio de mantenimiento", 310_000, 1, 25, 4],
  [0, "Pedido de temporada", 540_000, "won", 34, 3],
  [2, "Ampliación del servicio", 890_000, "won", 48, 12],
  [7, "Pedido chico", 126_000, "won", 40, 19],
  [4, "Reposición", 275_000, "won", 60, 33],
  [6, "Contrato semestral", 1_120_000, "won", 85, 54],
  [3, "Pedido especial", 430_000, "lost", 44, 20],
  [7, "Consulta por precio", 88_000, "lost", 20, 8],
];
/** [título, negocio, vence en (días)] */
const TAREAS: readonly (readonly [string, number, number])[] = [
  ["Llamar para confirmar el presupuesto", 1, 0],
  ["Mandar la propuesta corregida", 3, -1],
  ["Coordinar la entrega", 6, 2],
];

export interface EtapaDestino {
  id: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
}

export function armarEjemplo(p: { orgId: string; userId: string; moneda: string; embudoId: string; etapas: readonly EtapaDestino[]; ahora: Date; nuevoId: () => string }) {
  const { orgId, userId, moneda, embudoId, ahora, nuevoId } = p;
  const hace = (dias: number) => new Date(ahora.getTime() - dias * DIA).toISOString();
  const etapas = [...p.etapas].sort((a, b) => a.position - b.position);
  const abiertas = etapas.filter((e) => !e.is_won && !e.is_lost);
  const ganada = etapas.find((e) => e.is_won);
  const perdida = etapas.find((e) => e.is_lost);
  if (abiertas.length === 0) return null;
  const comun = { organization_id: orgId, source: ORIGEN_EJEMPLO, source_metadata: { ...MARCA_EJEMPLO }, created_by_user_id: userId };
  const contactos = CONTACTOS_EJEMPLO.map((name, i) => ({ ...comun, id: nuevoId(), name, tags: ["ejemplo"], created_at: hace(90 - i * 4) }));
  const negocios = NEGOCIOS.flatMap(([contacto, title, importe, lugar, entro, novedad], i) => {
    const etapa = lugar === "won" ? ganada : lugar === "lost" ? perdida : abiertas[Math.round(lugar * (abiertas.length - 1))];
    if (!etapa) return []; // el embudo no tiene etapa de cierre: ese negocio no se inventa en otra
    return [{
      ...comun,
      id: nuevoId(),
      pipeline_id: embudoId,
      stage_id: etapa.id,
      contact_id: contactos[contacto]?.id ?? null,
      title,
      value_cents: importe * 100,
      currency: moneda,
      owner_user_id: userId,
      owner_kind: "user",
      assigned_at: hace(entro),
      status: lugar === "won" || lugar === "lost" ? lugar : "open",
      lost_reason: lugar === "lost" ? "price" : null,
      closed_at: lugar === "won" || lugar === "lost" ? hace(novedad) : null,
      stage_changed_at: hace(novedad),
      last_activity_at: hace(novedad),
      created_at: hace(entro),
      tags: ["ejemplo"],
      position_in_stage: (i + 1) * 1000,
      indice: i,
    }];
  });
  const porIndice = new Map(negocios.map((n) => [n.indice, n]));
  const tareas = TAREAS.flatMap(([title, negocio, enDias]) => {
    const n = porIndice.get(negocio);
    return n ? [{ organization_id: orgId, title, due_date: hace(-enDias), lead_id: n.id, contact_id: n.contact_id, assigned_to: userId, created_by: userId }] : [];
  });
  return { contactos, negocios: negocios.map(({ indice: _i, ...n }) => n), tareas };
}
