import type { Role } from "./types";

/** Nome do papel como a pessoa lê; o valor em inglês é o de banco e não muda. */
export const ROTULO_DE_PAPEL: Record<Role, string> = {
  viewer: "Somente leitura",
  agent: "Atendente",
  ai_operator: "Operador de IA",
  manager: "Gestor",
  admin: "Administrador",
};
