import type { DatosDeInicio } from "@/lib/inicio/cargar.server";

/** Lo que recibe cada figura de Inicio: los datos ya leídos y lo que se puede hacer desde ella. */
export interface PropsFigura {
  d: DatosDeInicio;
  /** Abre la ventana de la meta; ausente si la persona no puede cambiarla. */
  onMeta?: () => void;
}
