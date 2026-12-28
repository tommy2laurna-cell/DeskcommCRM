"use client";
import { createContext, useContext } from "react";

import type { Plantilla } from "@/lib/branding/tema/esquema";

/** La plantilla elegida, para las pantallas que además de colores cambian de figura (el tablero). La pone `AppShell`. */
const Contexto = createContext<Plantilla>("clasica");
export const PlantillaProvider = Contexto.Provider;
export const usePlantilla = (): Plantilla => useContext(Contexto);
