import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { BotonImprimir } from "@/components/inicio/BotonImprimir";
import { diaLocalISO } from "@/lib/agenda/fuso";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import { mesEnInstantes, nombreDelMes, separarMoneda, sumarPorMoneda } from "@/lib/inicio/calculo";
import { contextoDeInicio, leerRecorrido, ventasEntre } from "@/lib/inicio/cargar.server";
import { formatCentsCorto } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Resumen del mes" };

const mover = (mes: string, n: number) => {
  const [a = 1970, m = 1] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 15)).toISOString().slice(0, 7);
};

/** El mes en una hoja para imprimir o guardar en PDF desde el navegador. */
export default async function ResumenPage({ searchParams }: { searchParams: Promise<{ mes?: string | string[] }> }) {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const t = (s: string) => traduzir(s, user.idioma);
  const tag = tagDeIdioma(user.idioma);
  const sb = await createClient();
  const { verTodo, meta, monedaBase, zona, dueno } = await contextoDeInicio(sb, { orgId: org.orgId, userId: user.id, role: org.role, zona: user.timezone ?? null });
  const actual = diaLocalISO(new Date(), zona).slice(0, 7);
  const { mes: pedido } = await searchParams;
  const mes = typeof pedido === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(pedido) && pedido <= actual ? pedido : actual;
  const { desde, hasta } = mesEnInstantes(mes, zona);
  const [ventas, recorrido] = await Promise.all([ventasEntre(sb, org.orgId, dueno, desde, hasta), leerRecorrido(sb, org.orgId, dueno, desde, hasta)]);
  const totales = sumarPorMoneda(ventas, monedaBase);
  const enMeta = meta ? separarMoneda(totales, meta.currency).cents : 0;
  const dia = new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit", timeZone: zona });

  return (
    <article className="pl-hoja-mes">
      <nav className="pl-no-imprime" aria-label={t("Meses")}>
        <Link className="pl-enlace" href={`?mes=${mover(mes, -1)}`}>
          {t("Mes anterior")}
        </Link>
        {mes < actual && (
          <Link className="pl-enlace" href={`?mes=${mover(mes, 1)}`}>
            {t("Mes siguiente")}
          </Link>
        )}
        <span className="flex-1" />
        <BotonImprimir />
      </nav>
      <header>
        <p>{org.name}</p>
        <h1>
          {t("Resumen de")} {nombreDelMes(mes, tag)} {mes.slice(0, 4)}
        </h1>
        {!verTodo && <p>{t("Las cifras son de lo que tenés a tu nombre.")}</p>}
      </header>
      <dl>
        <div>
          <dt>{t("Ganado")}</dt>
          <dd>{totales.length > 0 ? totales.map((i) => formatCentsCorto(i.cents, i.moneda)).join(` ${t("y")} `) : formatCentsCorto(0, monedaBase)}</dd>
        </div>
        <div>
          <dt>{t("Ventas ganadas")}</dt>
          <dd>{ventas.length}</dd>
        </div>
        {meta && (
          <div>
            <dt>
              {t("De la meta de")} {formatCentsCorto(meta.cents, meta.currency)}
            </dt>
            <dd>{Math.floor((enMeta / meta.cents) * 100)} %</dd>
          </div>
        )}
      </dl>
      <section>
        <h2>{t("Ventas ganadas")}</h2>
        {ventas.length === 0 ? (
          <p>{t("No se ganó ninguna venta en este mes.")}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Fecha")}</th>
                <th scope="col">{t("Venta")}</th>
                <th scope="col">{t("Importe")}</th>
              </tr>
            </thead>
            <tbody>
              {ventas.map((v) => (
                <tr key={v.id}>
                  <td>{v.closed_at ? dia.format(new Date(v.closed_at)) : ""}</td>
                  <td>{v.title}</td>
                  <td>{v.value_cents === null ? "—" : formatCentsCorto(v.value_cents, v.currency ?? monedaBase)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {recorrido && (
        <section>
          <h2>
            {t("Hasta dónde llegó lo que entró en el mes")} ({recorrido.embudo.nombre})
          </h2>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Etapa")}</th>
                <th scope="col">{t("Llegaron")}</th>
                <th scope="col">{t("Se perdieron ahí")}</th>
              </tr>
            </thead>
            <tbody>
              {recorrido.tramos.map((x) => (
                <tr key={x.id}>
                  <td>{x.nombre}</td>
                  <td>{x.llegaron}</td>
                  <td>{x.perdidos}</td>
                </tr>
              ))}
              <tr>
                <td>{t("Ganados")}</td>
                <td>{recorrido.ganados}</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </article>
  );
}
