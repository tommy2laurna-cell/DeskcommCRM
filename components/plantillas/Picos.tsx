import { vars } from "@/components/inicio/piezas";
import { perfil } from "@/lib/plantillas/geometria";

/** El perfil de montañas del tablero de Relieve: un pico por etapa, tan alto como la plata que hay en ella. */
export function Picos({ alturas, rotulos }: { alturas: readonly number[]; rotulos: readonly string[] }) {
  const d = perfil(alturas);
  return (
    <div className="pl-picos" aria-hidden="true">
      <svg viewBox={`0 0 ${alturas.length * 200} 178`} preserveAspectRatio="none">
        <defs>
          <linearGradient id="pl-picos-g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--p-ac)" stopOpacity=".62" />
            <stop offset="1" stopColor="var(--p-ac)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="masa" style={{ d: `path("${d}V178H0Z")` }} d={`${d}V178H0Z`} />
        <path className="filo" style={{ d: `path("${d}")` }} d={d} vectorEffect="non-scaling-stroke" />
      </svg>
      {rotulos.map((x, i) => (
        <b key={i} className="tabular-nums" style={{ left: `${((i + 0.5) / rotulos.length) * 100}%`, ...vars({ "--h": alturas[i] ?? 0 }) }}>
          {x}
        </b>
      ))}
    </div>
  );
}
