import path from "node:path";
import { defineConfig } from "vitest/config";

// Prueba del importador contra un Supabase local de verdad (workflow importar-base).
// El sufijo .pgtest.ts la deja fuera de `pnpm test:unit`, que no tiene base de datos.
const raiz = path.resolve(__dirname, "../..");

export default defineConfig({
  root: raiz,
  test: { environment: "node", include: ["lrn/importar-base/**/*.pgtest.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
  resolve: { alias: { "@": raiz } },
});
