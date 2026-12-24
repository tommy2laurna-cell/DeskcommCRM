// Ayuda de desarrollo: node scripts/lrn/demo/columnas.mjs <tabla> [<tabla>...]  → columnas y FK según el esquema.
import { cargarEsquema } from "./esquema.mjs";
const raiz = new URL("../../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const e = cargarEsquema(raiz);
for (const t of process.argv.slice(2)) {
  const x = e[t];
  console.log(`${t}: ${x ? [...x.cols.entries()].map(([c, ty]) => c + (ty === "text" ? "" : ":" + ty)).join(", ") : "NO EXISTE"}`);
  if (x?.fks.length) console.log(`   fk: ${[...new Set(x.fks.map((f) => f.cols + ">" + f.refTable))].join("  ")}`);
}
