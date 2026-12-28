"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { Plantilla } from "@/lib/branding/tema/esquema";
import type { DatosDeInicio } from "@/lib/inicio/cargar.server";

import { Caudal, Clasica, Montanas, Reloj, Taco, Tanque, Ticket } from "./figuras";
import { FormMeta } from "./FormMeta";
import { Caidas, Citas, Esperan, Semanas, Tareas } from "./piezas";

/** Los datos de ejemplo: se ofrecen con el sistema vacío y se pueden sacar mientras estén. */
function Ejemplo({ d, alCambiar }: { d: DatosDeInicio; alCambiar: () => void }) {
  const t = useT();
  const [ocupado, setOcupado] = useState(false);
  async function pedir(cargar: boolean) {
    setOcupado(true);
    try {
      if (cargar) await apiClient.post("/api/v1/settings/ejemplo", {});
      else await apiClient.delete("/api/v1/settings/ejemplo");
      toast.success(cargar ? t("Se cargaron los datos de ejemplo.") : t("Se borraron los datos de ejemplo."));
      alCambiar();
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }
  if (!d.vacia && !d.hayEjemplo) return null;
  return (
    <aside className="pl-aviso" aria-label={t("Datos de ejemplo")}>
      <p>
        {d.hayEjemplo
          ? t("Hay datos de ejemplo cargados: contactos y ventas inventados, sin teléfono ni mail.")
          : t("Todavía no hay datos. Podés cargar un ejemplo para ver cómo queda y borrarlo cuando quieras.")}
      </p>
      <Button type="button" size="sm" variant="secondary" disabled={ocupado} onClick={() => void pedir(!d.hayEjemplo)}>
        {d.hayEjemplo ? t("Borrar los datos de ejemplo") : t("Cargar datos de ejemplo")}
      </Button>
    </aside>
  );
}

export function Inicio({ d, plantilla, ahora, gestiona }: { d: DatosDeInicio; plantilla: Plantilla; ahora: number; gestiona: boolean }) {
  const t = useT();
  const router = useRouter();
  const [meta, setMeta] = useState(false);
  // Los datos salen del servidor: se vuelven a pedir al volver a la pestaña, que es cuando se los mira de nuevo.
  useEffect(() => {
    const volver = () => {
      if (!document.hidden) router.refresh();
    };
    document.addEventListener("visibilitychange", volver);
    return () => document.removeEventListener("visibilitychange", volver);
  }, [router]);

  const p = { d, onMeta: gestiona ? () => setMeta(true) : undefined };
  const esperan = <Esperan d={d} ahora={ahora} />;
  const citas = <Citas d={d} />;
  const tareas = <Tareas d={d} />;
  const caidas = <Caidas d={d} />;
  const llano = (
    <div className="pl-llano">
      {esperan}
      {citas}
      {tareas}
    </div>
  );
  const hayCaidas = d.recorrido?.tramos.some((x) => x.perdidos > 0) ?? false;

  const cuerpos: Record<Plantilla, () => ReactNode> = {
    clasica: () => (
      <>
        <div className="pl-dos">
          <Clasica {...p} />
          <Semanas d={d} />
          {caidas}
        </div>
        {llano}
      </>
    ),
    tanque: () => (
      <div className="pl-tres">
        <div className="pl-lado">{esperan}</div>
        <div className="pl-centro">
          <Tanque {...p} />
          <div className="pl-dos">
            <Semanas d={d} />
            {caidas}
          </div>
        </div>
        <div className="pl-lado">
          {citas}
          {tareas}
        </div>
      </div>
    ),
    relieve: () => (
      <>
        <Montanas {...p} />
        {llano}
        {caidas}
      </>
    ),
    caudal: () => (
      <>
        <Caudal {...p} />
        {llano}
        {caidas}
      </>
    ),
    mesa: () => (
      <div className="pl-mesa">
        <div className="pl-papel pl-papel-hoy">
          {tareas}
          {citas}
        </div>
        <div className="pl-pila">
          <div className="pl-nota">{esperan}</div>
          <Taco hoy={d.hoy}>
            <div className="pl-papel">
              <Semanas d={d} />
            </div>
          </Taco>
          {hayCaidas && <div className="pl-papel">{caidas}</div>}
        </div>
        <Ticket {...p} />
      </div>
    ),
    reloj: () => (
      <div className="pl-dia">
        <Reloj
          {...p}
          ahora={ahora}
          pendientes={
            <>
              {esperan}
              {citas}
              {tareas}
            </>
          }
        />
        {caidas}
      </div>
    ),
  };

  return (
    <div className="pl-inicio">
      <header className="pl-cab">
        <h1 className={plantilla === "clasica" ? "text-2xl font-semibold tracking-tight" : "sr-only"}>{t("Início")}</h1>
        {!d.verTodo && <p className="pl-meta">{t("Las cifras son de lo que tenés a tu nombre.")}</p>}
        <Link href={`/app/inicio/resumen?mes=${d.hoy.slice(0, 7)}`} className="pl-enlace pl-resumen-link">
          {t("Resumen del mes")}
        </Link>
      </header>
      {gestiona && <Ejemplo d={d} alCambiar={() => router.refresh()} />}
      {cuerpos[plantilla]()}
      {meta && <FormMeta meta={d.meta} moneda={d.monedaBase} onCerrar={() => setMeta(false)} onGuardada={() => router.refresh()} />}
    </div>
  );
}
