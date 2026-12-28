"use client";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { REASON_LABELS } from "@/components/kanban/LoseLeadDialog";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { nombreDelMes, separarMoneda, type Importe } from "@/lib/inicio/calculo";
import { formatCentsCorto } from "@/lib/money";

import type { PropsFigura } from "./tipos";

export const vars = (v: Record<string, string | number>) => v as CSSProperties;
/** El importe corto en su moneda. */
export const plata = (i: Importe) => formatCentsCorto(i.cents, i.moneda);

export function useMes(hoy: string): string {
  return nombreDelMes(hoy.slice(0, 7), useTagDeIdioma());
}

/** Los importes en otras monedas, escritos al lado: nunca se suman ni se dibujan. */
export function Otras({ lista }: { lista: readonly Importe[] }) {
  const t = useT();
  return lista.length === 0 ? null : <>{lista.map((i) => ` ${t("y")} ${plata(i)}`).join("")}</>;
}

export function EnJuego({ d }: Pick<PropsFigura, "d">) {
  const t = useT();
  return <span className="tabular-nums">{d.enJuego.length > 0 ? d.enJuego.map(plata).join(` ${t("y")} `) : t("Nada")}</span>;
}

/** Qué parte de la meta va, en texto, con el botón para ponerla o cambiarla. */
export function LineaMeta({ d, onMeta }: PropsFigura) {
  const t = useT();
  const { cents } = separarMoneda(d.ganadoMes, d.moneda);
  if (!d.meta) {
    return onMeta ? (
      <button type="button" className="pl-enlace" onClick={onMeta}>
        {t("Poner la meta del mes")}
      </button>
    ) : null;
  }
  const importe = formatCentsCorto(d.meta.cents, d.meta.currency);
  return (
    <span className="pl-meta">
      {cents >= d.meta.cents ? `${t("Meta cumplida")}: ` : `${Math.floor((cents / d.meta.cents) * 100)} % ${t("de la meta de")} `}
      {onMeta ? (
        <button type="button" className="pl-enlace tabular-nums" onClick={onMeta} title={t("Cambiar la meta del mes")}>
          {importe}
        </button>
      ) : (
        importe
      )}
    </span>
  );
}

/** Qué parte de la meta va, de 0 a 1. Sin meta, 0: no se inventa un avance. */
export const avance = (d: PropsFigura["d"]) => (d.meta ? Math.min(separarMoneda(d.ganadoMes, d.moneda).cents / d.meta.cents, 1) : 0);

/** Barras de lo ganado en las últimas nueve semanas. El importe de cada una está en el texto para lectores de pantalla. */
export function Semanas({ d }: Pick<PropsFigura, "d">) {
  const t = useT();
  const v = d.semanas.slice(-9);
  const max = Math.max(1, ...v);
  return (
    <section className="pl-caja pl-semanas" aria-label={t("Ventas por semana")}>
      <h2>{t("Ventas por semana")}</h2>
      {v.every((x) => x === 0) ? (
        <p className="pl-meta">
          {t("Todavía no hay ventas ganadas en las últimas nueve semanas, en")} {d.moneda}.
        </p>
      ) : (
        <ol>
          {v.map((x, i) => (
            <li key={i} title={formatCentsCorto(x, d.moneda)} style={vars({ "--a": x / max, "--i": i })} data-hoy={i === v.length - 1 ? "" : undefined}>
              <span className="sr-only">
                {i === v.length - 1 ? t("Esta semana") : `${t("Hace")} ${v.length - 1 - i} ${t("semanas")}`}: {formatCentsCorto(x, d.moneda)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Dónde se caen las ventas: lo perdido del período por la etapa más avanzada a la que había llegado. */
export function Caidas({ d }: Pick<PropsFigura, "d">) {
  const t = useT();
  const r = d.recorrido;
  const [primero, ...resto] = r?.tramos ?? [];
  const perdidos = r?.tramos.reduce((n, x) => n + x.perdidos, 0) ?? 0;
  if (!r || !primero || perdidos === 0) return null;
  const peor = resto.reduce((a, b) => (b.perdidos > a.perdidos ? b : a), primero);
  const motivo = r.motivo && r.motivo.n > 1 ? r.motivo.texto : null;
  return (
    <section className="pl-caja pl-caidas" aria-label={t("Dónde se caen las ventas")}>
      <h2>{t("Dónde se caen las ventas")}</h2>
      <p className="pl-meta">
        {t("Entraron")} {r.total} {t("en los últimos")} {r.dias} {t("días")} ({r.embudo.nombre}); {t("se perdieron")} {perdidos}
        {perdidos > 1 && peor.perdidos > 1 ? `, ${peor.perdidos === perdidos ? t("siempre en") : t("sobre todo en")} ${peor.nombre}` : ""}.
        {motivo && ` ${t("Motivo más repetido")}: ${t((REASON_LABELS as Record<string, string>)[motivo] ?? motivo)}.`}
      </p>
      <ul>
        {r.tramos.map((x) => (
          <li key={x.id} data-peor={x === peor ? "" : undefined}>
            <span>{x.nombre}</span>
            <b className="tabular-nums">{x.perdidos}</b>
            <i aria-hidden="true" style={vars({ "--a": x.perdidos / perdidos })} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Lista({ titulo, href, todo, vacio, children, hay }: { titulo: string; href: string; todo: string; vacio: string; hay: boolean; children: ReactNode }) {
  return (
    <section className="pl-lista">
      <header>
        <h2>{titulo}</h2>
        <Link href={href} className="pl-enlace">
          {todo}
        </Link>
      </header>
      {hay ? <ul>{children}</ul> : <p className="pl-meta">{vacio}</p>}
    </section>
  );
}

const useHora = (zona: string) => {
  const tag = useTagDeIdioma();
  return (iso: string) => new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zona }).format(new Date(iso));
};

export function Citas({ d }: Pick<PropsFigura, "d">) {
  const t = useT();
  const hora = useHora(d.zona);
  return (
    <Lista titulo={t("Agenda de hoy")} href="/app/agenda" todo={t("Ver agenda")} vacio={t("No hay turnos para hoy.")} hay={d.citas.length > 0}>
      {d.citas.slice(0, 8).map((c) => (
        <li key={c.id}>
          <b className="tabular-nums">{hora(c.empieza)}</b>
          <span>
            {c.contactId ? <Link href={`/app/contacts/${c.contactId}`}>{c.contacto ?? c.titulo}</Link> : c.titulo}
            {c.contacto && c.titulo && <small>{c.titulo}</small>}
          </span>
        </li>
      ))}
    </Lista>
  );
}

export function Tareas({ d }: Pick<PropsFigura, "d">) {
  const t = useT();
  const tag = useTagDeIdioma();
  const dia = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: d.zona }).format(new Date(iso));
  const corta = (iso: string) => new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit", timeZone: d.zona }).format(new Date(iso));
  return (
    <Lista titulo={t("Tareas para hoy")} href="/app/tasks" todo={t("Ver tareas")} vacio={t("No queda nada para hoy.")} hay={d.tareas.length > 0}>
      {d.tareas.map((x) => {
        const vencida = dia(x.vence) < d.hoy;
        return (
          <li key={x.id}>
            <span>
              {x.titulo}
              {x.contacto && <small>{x.contacto}</small>}
            </span>
            {vencida && (
              <em>
                {t("Venció el")} {corta(x.vence)}
              </em>
            )}
          </li>
        );
      })}
    </Lista>
  );
}

const MIN = 60_000;
/** Cuánto hace, corto. Se calcula contra el reloj del servidor que cargó los datos. */
export function hace(desde: string, ahora: number): string {
  const m = Math.max(0, Math.round((ahora - Date.parse(desde)) / MIN));
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}

export function Esperan({ d, ahora }: Pick<PropsFigura, "d"> & { ahora: number }) {
  const t = useT();
  return (
    <Lista
      titulo={d.esperanTotal > d.esperan.length ? `${t("Esperan respuesta")} (${d.esperanTotal})` : t("Esperan respuesta")}
      href="/app/inbox"
      todo={t("Ver bandeja")}
      vacio={t("Nadie está esperando respuesta.")}
      hay={d.esperan.length > 0}
    >
      {d.esperan.map((c) => (
        <li key={c.id}>
          <span>
            <Link href={`/app/inbox?id=${c.id}`}>{c.nombre ?? t("Sem nome")}</Link>
          </span>
          <em className="tabular-nums">{hace(c.desde, ahora)}</em>
        </li>
      ))}
    </Lista>
  );
}
