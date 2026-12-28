/**
 * Las plantillas del CRM: cada una cambia la disposición (menú, Inicio, tablero, ficha), no solo el color. Mismas seis que el CRM Base
 * (`src/lib/plantillas.ts`): un tema exportado de allá abre igual acá. Elegir una propone además letra, grises, forma y fondo; el color
 * de destaque, el logo y el nombre de la empresa no se tocan.
 */
import { defecto, type Plantilla, type Tema } from "@/lib/branding/tema/esquema";

type Propuesta = Pick<Tema, "forma" | "densidad" | "superficie" | "fondo"> & {
  grises: Tema["colores"]["grises"];
  letra: Tema["tipografia"]["texto"];
};

export interface FichaPlantilla {
  id: Plantilla;
  nombre: string;
  idea: string;
  tema: Propuesta;
}

const f = defecto();

export const FICHAS: readonly FichaPlantilla[] = [
  { id: "clasica", nombre: "Clásica", idea: "Menú al costado y tarjetas.", tema: { forma: f.forma, densidad: f.densidad, superficie: f.superficie, fondo: f.fondo, grises: f.colores.grises, letra: "geist" } },
  { id: "tanque", nombre: "Tanque", idea: "El mes es un tanque que se llena con cada venta.", tema: { forma: "redonda", densidad: "normal", superficie: "solida", fondo: "liso", grises: { matiz: 260, tinte: "nulo" }, letra: "geist" } },
  { id: "relieve", nombre: "Relieve", idea: "Las ventas dibujan montañas; cada etapa es un pico.", tema: { forma: "redonda", densidad: "normal", superficie: "solida", fondo: "liso", grises: { matiz: 210, tinte: "medio" }, letra: "geist" } },
  { id: "caudal", nombre: "Caudal", idea: "La venta es un río: el ancho es plata.", tema: { forma: "recta", densidad: "normal", superficie: "contorno", fondo: "liso", grises: { matiz: 330, tinte: "leve" }, letra: "archivo" } },
  { id: "mesa", nombre: "Mesa", idea: "Papeles, bandejas y un ticket que crece con cada venta.", tema: { forma: "suave", densidad: "normal", superficie: "solida", fondo: "liso", grises: { matiz: 150, tinte: "leve" }, letra: "nunito" } },
  { id: "reloj", nombre: "Reloj", idea: "Todo ordenado por tiempo: el día en una esfera y cuánto espera cada uno.", tema: { forma: "suave", densidad: "normal", superficie: "solida", fondo: "liso", grises: { matiz: 260, tinte: "leve" }, letra: "geist" } },
];

/** El tema con esa plantilla puesta. Devuelve uno nuevo: no toca el que recibe. */
export function conPlantilla(t: Tema, id: Plantilla): Tema {
  const p = FICHAS.find((x) => x.id === id);
  if (!p) return t;
  const { grises, letra, ...resto } = p.tema;
  return {
    ...t,
    ...resto,
    plantilla: id,
    colores: { ...t.colores, grises: { ...grises } },
    tipografia: { ...t.tipografia, titulos: letra, texto: letra },
  };
}
