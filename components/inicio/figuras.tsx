"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { partesNoFuso } from "@/lib/agenda/fuso";
import { separarMoneda, type Recorrido } from "@/lib/inicio/calculo";
import { formatCentsCorto } from "@/lib/money";
import { tonoDeEtapa } from "@/lib/plantillas/geometria";

import { avance, EnJuego, LineaMeta, Otras, useMes, vars } from "./piezas";
import { Relieve } from "./Relieve";
import type { PropsFigura } from "./tipos";

/**
 * La figura de Inicio de cada plantilla. Todas dibujan los mismos datos: lo ganado en el mes contra la meta, las ventas por semana, el
 * recorrido por etapas y los turnos del día. Lo que se dibuja usa una sola moneda; lo demás va escrito al lado, nunca sumado.
 */

/** Lo ganado en el mes, en la moneda de la figura, con las otras al lado. */
function Ganado({ d }: Pick<PropsFigura, "d">) {
  const { cents, otras } = separarMoneda(d.ganadoMes, d.moneda);
  return (
    <>
      <span className="tabular-nums">{formatCentsCorto(cents, d.moneda)}</span>
      <Otras lista={otras} />
    </>
  );
}

function useGanadoEn(d: PropsFigura["d"]) {
  const t = useT();
  const mes = useMes(d.hoy);
  return `${d.verTodo ? t("Ganado en") : t("Ganaste en")} ${mes}`;
}

/** El agua: sube desde donde estaba hasta el nivel nuevo (0 a 1). */
export function Agua({ nivel }: { nivel: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setN(Math.max(0, Math.min(1, nivel))));
    return () => cancelAnimationFrame(id);
  }, [nivel]);
  return (
    <span className="pl-agua" aria-hidden="true" style={vars({ "--nivel": n })}>
      <svg viewBox="0 0 1440 400" preserveAspectRatio="none">
        <path d="M0 14C60 0 120 0 180 14S300 28 360 14 480 0 540 14 660 28 720 14 840 0 900 14 1020 28 1080 14 1200 0 1260 14 1380 28 1440 14V400H0Z" />
      </svg>
    </span>
  );
}

const abiertos = (n: number, t: (s: string) => string) => `${n} ${n === 1 ? t("negocio abierto") : t("negocios abiertos")}`;

export function Clasica(p: PropsFigura) {
  const t = useT();
  const titulo = useGanadoEn(p.d);
  return (
    <section className="pl-caja pl-mes" aria-label={titulo}>
      <h2>{titulo}</h2>
      <p className="pl-grande">
        <Ganado d={p.d} />
      </p>
      {p.d.meta && <i aria-hidden="true" style={vars({ "--a": avance(p.d) })} />}
      <LineaMeta {...p} />
      <p className="pl-meta mt-3">
        <EnJuego d={p.d} /> {t("en juego")}, {t("en")} {abiertos(p.d.abiertas, t)}.
      </p>
    </section>
  );
}

export function Tanque(p: PropsFigura) {
  const t = useT();
  const titulo = useGanadoEn(p.d);
  const { cents } = separarMoneda(p.d.ganadoMes, p.d.moneda);
  return (
    <section className="pl-tanque" aria-label={titulo}>
      {/* Sin meta no hay con qué comparar: el agua queda abajo, sin inventar un nivel */}
      <Agua nivel={p.d.meta ? avance(p.d) : cents > 0 ? 0.12 : 0} />
      <div className="pl-tanque-cifra">
        <p>{titulo}</p>
        <p className="pl-gigante">
          <Ganado d={p.d} />
        </p>
        <LineaMeta {...p} />
      </div>
      <Link href="/app/kanban" className="pl-pildora">
        <EnJuego d={p.d} /> {t("en juego")}
      </Link>
    </section>
  );
}

export function Montanas(p: PropsFigura) {
  const t = useT();
  const mes = useMes(p.d.hoy);
  const titulo = useGanadoEn(p.d);
  const { cents } = separarMoneda(p.d.ganadoMes, p.d.moneda);
  const mejor = Math.max(...p.d.semanas);
  const frase =
    mejor === 0
      ? t("La primera venta ganada va a aparecer acá como una montaña.")
      : p.d.semanas.at(-1) === mejor
        ? t("Esta semana es la más alta en seis meses.")
        : `${t("La semana más alta de los últimos seis meses fue de")} ${formatCentsCorto(mejor, p.d.moneda)}.`;
  const falta = p.d.meta ? p.d.meta.cents - cents : 0;
  return (
    <section className="pl-escena" aria-label={titulo}>
      <Relieve semanas={p.d.semanas} moneda={p.d.moneda} />
      <div className="pl-cumbre">
        <p className="pl-gigante">
          {mes.charAt(0).toUpperCase() + mes.slice(1)} {t("va por")} <Ganado d={p.d} />
        </p>
        <p className="pl-bajada">
          {frase} <LineaMeta {...p} />
          {p.d.meta && falta > 0 && `. ${t("Faltan")} ${formatCentsCorto(falta, p.d.meta.currency)}.`}
        </p>
      </div>
    </section>
  );
}

const ALTO = 300;
const ANCHO = 1000;
/** El río: cada tramo es una etapa; su alto es cuánto llegó, y lo que cae al costado, lo que no siguió. */
function Rio({ r }: { r: Recorrido }) {
  const t = useT();
  const pasos = [...r.tramos.map((x) => ({ id: x.id, nombre: x.nombre, n: x.llegaron })), { id: "ganados", nombre: t("Ganados"), n: r.ganados }];
  const w = pasos.length > 5 ? 64 : 110;
  const paso = (ANCHO - w) / (pasos.length - 1);
  const k = ALTO / Math.max(1, pasos[0]?.n ?? 1);
  const alto = (i: number) => (pasos[i]?.n ?? 0) * k;
  const tono = (i: number) => tonoDeEtapa(i, pasos.length);
  return (
    <div className="pl-rio">
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" aria-hidden="true">
        {pasos.slice(0, -1).map((e, i) => {
          const x = i * paso;
          const a = x + w;
          const h = alto(i);
          const h2 = alto(i + 1);
          const cae = Math.min(h - h2, paso - w - 30, 62); // más ancho que eso, la caída se cruza con la etapa
          return (
            <g key={e.id} fill={`var(--rio-${tono(i)})`}>
              {h > h2 && (
                <path
                  className="pl-rio-fuga"
                  d={`M${a} ${h2}C${a + 50} ${h2} ${a + 64} ${h2 + 30} ${a + 70} ${ALTO + 20}H${a + 70 - Math.max(cae, 8)}C${a + 26} ${h + 24} ${a + 16} ${h} ${a} ${h}Z`}
                />
              )}
              <path d={`M${x} 0H${x + paso + 1}V${h2}H${a}V${h}H${x}Z`} />
            </g>
          );
        })}
        <rect x={ANCHO - w} width={w} height={alto(pasos.length - 1)} fill="var(--rio-5)" />
      </svg>
      <ol>
        {pasos.map((e, i) => {
          const fino = alto(i) < 60; // donde el río es muy fino el texto no entra encima: va debajo, sobre el fondo
          const ancho = i + 1 < pasos.length && alto(i + 1) < 72 && alto(i) >= 72 ? w : paso;
          return (
            <li
              key={e.id}
              title={e.nombre}
              style={{ left: `${(i * paso) / 10}%`, maxWidth: `${ancho / 10}%`, ...vars({ "--t": `var(--rio-${tono(i)}t)` }), ...(fino ? { top: `${(alto(i) * 100) / ALTO}%` } : {}) }}
              data-fin={i === pasos.length - 1 ? "" : undefined}
              data-seco={fino ? "" : undefined}
            >
              <b className="tabular-nums">{e.n}</b> <span>{e.nombre}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function Caudal(p: PropsFigura) {
  const t = useT();
  const titulo = useGanadoEn(p.d);
  const { d } = p;
  const pendientes = d.tareas.length + d.citas.length;
  return (
    <>
      <p className="pl-frase">
        {d.esperanTotal > 0 ? (
          <>
            <Link href="/app/inbox" className="pl-dato">
              {d.esperanTotal} {d.esperanTotal === 1 ? t("persona espera") : t("personas esperan")}
            </Link>{" "}
            {t("respuesta")}
          </>
        ) : pendientes > 0 ? (
          <>
            {t("Tenés")} {pendientes} {pendientes === 1 ? t("cosa para hoy") : t("cosas para hoy")}
          </>
        ) : (
          t("No queda nada para hoy")
        )}{" "}
        {t("y hay")}{" "}
        <Link href="/app/kanban" className="pl-dato">
          <EnJuego d={d} />
        </Link>{" "}
        {t("en juego")}.
      </p>
      <section aria-label={t("Recorrido de las ventas")} className="pl-cauce">
        <h2>{d.recorrido ? `${t("Hasta dónde llegó lo que entró en los últimos")} ${d.recorrido.dias} ${t("días")}` : t("Recorrido de las ventas")}</h2>
        {d.recorrido ? <Rio r={d.recorrido} /> : <p className="pl-meta">{t("No entró nada en los últimos 90 días. Cuando entre, acá se ve hasta dónde llega.")}</p>}
      </section>
      <section aria-label={titulo} className="pl-mes">
        <h2>{titulo}</h2>
        <p className="pl-grande">
          <Ganado d={d} />
        </p>
        <i aria-hidden="true" style={vars({ "--a": avance(d) })} />
        <LineaMeta {...p} />
      </section>
    </>
  );
}

const MAX_TICKET = 7;
/** El ticket de la Mesa: una línea por venta ganada en el mes y el total por moneda. */
export function Ticket(p: PropsFigura) {
  const t = useT();
  const titulo = useGanadoEn(p.d);
  const { d } = p;
  return (
    <section aria-label={titulo} className="pl-ticket-caja">
      <div className="pl-boca" aria-hidden="true" />
      <div className="pl-ticket">
        <h2>{titulo}</h2>
        {d.ventasMes.length > 0 && (
          <ul>
            {d.ventasMes.slice(0, MAX_TICKET).map((v) => (
              <li key={v.id}>
                <Link href={`/app/leads/${v.id}`} className="min-w-0 truncate hover:underline">
                  {v.title}
                </Link>
                <b className="tabular-nums">{v.value_cents === null ? "—" : formatCentsCorto(v.value_cents, v.currency ?? d.monedaBase)}</b>
              </li>
            ))}
            {d.ventasMes.length > MAX_TICKET && (
              <li>
                {t("y")} {d.ventasMes.length - MAX_TICKET} {t("más")}
              </li>
            )}
          </ul>
        )}
        <p>{t("Total")}</p>
        <p className="pl-grande">
          <Ganado d={d} />
        </p>
        <LineaMeta {...p} />
      </div>
      <Link href="/app/kanban" className="pl-nota pl-nota-chica">
        <b>
          <EnJuego d={d} />
        </b>{" "}
        {t("en juego")}
      </Link>
    </section>
  );
}

/** El taco del calendario de la Mesa. */
export function Taco({ hoy, children }: { hoy: string; children: ReactNode }) {
  const mes = useMes(hoy);
  return (
    <div className="pl-taco">
      <p className="pl-taco-hoja">
        <b>{Number(hoy.slice(8, 10))}</b>
        <span>{mes}</span>
      </p>
      {children}
    </div>
  );
}

const pol = (g: number, r: number): [number, number] => [200 + r * Math.sin((g * Math.PI) / 180), 200 - r * Math.cos((g * Math.PI) / 180)];
const punto = (g: number, r: number) =>
  pol(g, r)
    .map((x) => x.toFixed(1))
    .join(" ");
const arco = (a: number, b: number) => `M${punto(a, 170)}A170 170 0 ${b - a > 180 ? 1 : 0} 1 ${punto(b, 170)}`;

/** El día en una esfera: de 8 a 20, o más si hay turnos afuera de ese horario. */
export function Reloj({ d, ahora: alCargar, pendientes, onMeta }: PropsFigura & { ahora: number; pendientes: ReactNode }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const titulo = useGanadoEn(d);
  const [ahoraMs, setAhora] = useState(alCargar);
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const enHoras = (ms: number) => {
    const p = partesNoFuso(new Date(ms), d.zona);
    return p.hora + p.minuto / 60;
  };
  const turnos = d.citas.map((c) => {
    const h = enHoras(Date.parse(c.empieza));
    return { c, h, fin: h + Math.max(0.25, (Date.parse(c.termina) - Date.parse(c.empieza)) / 3_600_000) };
  });
  const ahora = enHoras(ahoraMs);
  const de = Math.min(8, ...turnos.map((x) => Math.floor(x.h)));
  const hasta = Math.min(24, Math.max(20, ...turnos.map((x) => Math.ceil(x.fin))));
  const horas = hasta - de;
  const ang = (h: number) => ((Math.max(de, Math.min(hasta, h)) - de) / horas) * 300 - 150;
  const sig = turnos.find((x) => x.fin > ahora);
  const m = sig ? Math.round((sig.h - ahora) * 60) : 0;
  const falta = m <= 0 ? t("ahora") : m < 60 ? `${t("en")} ${m} min` : `${t("en")} ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return (
    <>
      <section className="pl-esfera" aria-label={t("Lo que sigue hoy")}>
        <svg viewBox="0 0 400 400" aria-hidden="true">
          {Array.from({ length: horas * 4 + 1 }, (_, i) => (
            <line key={i} x1="200" x2="200" y1={i % 4 === 0 ? 1 : 7} y2="13" transform={`rotate(${((i * 300) / (horas * 4) - 150).toFixed(2)} 200 200)`} data-hora={i % 4 === 0 ? "" : undefined} />
          ))}
          {Array.from({ length: Math.floor(horas / 2) + 1 }, (_, i) => {
            if (Math.abs(de + i * 2 - ahora) < 0.6) return null; // la aguja pasaría por encima del número
            const [x, y] = pol(ang(de + i * 2), 140);
            return (
              <text key={i} x={x.toFixed(1)} y={(y + 5).toFixed(1)}>
                {de + i * 2}
              </text>
            );
          })}
          <path className="pista" d={arco(-150, 150)} />
          {ahora > de && <path className="ido" d={arco(-150, ang(ahora))} />}
          {turnos.map((x) => (
            <path key={x.c.id} className="cita" data-sigue={x === sig ? "" : undefined} data-fue={x.fin <= ahora ? "" : undefined} d={arco(ang(x.h) + 0.5, Math.max(ang(x.h) + 3, ang(x.fin) - 0.5))} />
          ))}
          <g className="aguja" style={{ transform: `rotate(${ang(ahora).toFixed(1)}deg)` }}>
            <path d="M200 26V84" />
            <circle cx="200" cy="26" r="6" />
          </g>
        </svg>
        <div className="pl-esfera-centro">
          {sig ? (
            <>
              <p>{falta}</p>
              <p className="pl-grande">{sig.c.contacto ?? sig.c.titulo}</p>
              {sig.c.contacto && <p className="line-clamp-2">{sig.c.titulo}</p>}
              <Link href={sig.c.contactId ? `/app/contacts/${sig.c.contactId}` : "/app/agenda"} className="pl-boton">
                {sig.c.contactId ? t("Ver la ficha") : t("Ver agenda")}
              </Link>
            </>
          ) : (
            <>
              <p className="tabular-nums">{new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: d.zona }).format(new Date(ahoraMs))}</p>
              <p className="pl-grande">{turnos.length > 0 ? t("No quedan turnos hoy") : t("Sin turnos hoy")}</p>
              <Link href="/app/agenda" className="pl-boton">
                {t("Ver agenda")}
              </Link>
            </>
          )}
        </div>
      </section>
      <div className="pl-orden">{pendientes}</div>
      <section className="pl-tira" aria-label={t("Cifras del mes")}>
        <div>
          <p>{titulo}</p>
          <p className="pl-grande">
            <Ganado d={d} />
          </p>
          <i aria-hidden="true" style={vars({ "--a": avance(d) })} />
          <LineaMeta d={d} onMeta={onMeta} />
        </div>
        <div>
          <p>{t("En juego")}</p>
          <p className="pl-grande">
            <EnJuego d={d} />
          </p>
          <span>{abiertos(d.abiertas, t)}</span>
        </div>
        <div>
          <p>{t("Una semana o más en la misma etapa")}</p>
          <p className="pl-grande tabular-nums">{d.quietas}</p>
          {d.embudoId && (
            <Link href={`/app/pipelines/${d.embudoId}?vista=espera`} className="pl-enlace">
              {t("Ver la espera por etapa")}
            </Link>
          )}
        </div>
      </section>
    </>
  );
}
