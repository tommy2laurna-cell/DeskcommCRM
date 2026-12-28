import { describe, expect, it } from "vitest";

import { armarEjemplo, CONTACTOS_EJEMPLO, MARCA_EJEMPLO, ORIGEN_EJEMPLO } from "@/lib/ejemplo/datos";
import { porTurno, turnoDe } from "@/lib/inbox/turno";
import { ganadoPorSemana, lunesDe, mesEnInstantes, metaDeLaOrganizacion, recorridoDeVentas, SEMANAS, sumarPorMoneda } from "@/lib/inicio/calculo";
import { buildCardInput, resolveCardState } from "@/lib/kanban/card-state";
import { etapaDeCelda, idDeCelda, tramoDe } from "@/lib/kanban/espera";
import { recorridoDelNegocio } from "@/lib/leads/recorrido";
import { derivarTema } from "@/lib/branding/tema/derivar";
import { defecto } from "@/lib/branding/tema/esquema";
import { conPlantilla, FICHAS } from "@/lib/plantillas/fichas";

const ZONA = "America/Argentina/Buenos_Aires";
const AHORA = new Date("2026-12-28T15:00:00Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000).toISOString();

describe("plantillas", () => {
  it("la clásica no cambia el CSS de nadie; las otras se marcan en la página y conservan color y logo", () => {
    const base = defecto();
    expect(base.plantilla).toBe("clasica");
    expect(derivarTema(base, null).attrs).not.toHaveProperty("data-plantilla");
    expect(FICHAS).toHaveLength(6);
    const conColor = { ...base, colores: { ...base.colores, acento: "#1f6f4a" } } as typeof base;
    for (const f of FICHAS.filter((x) => x.id !== "clasica")) {
      const t = conPlantilla(conColor, f.id);
      expect(t.colores).toMatchObject({ acento: "#1f6f4a" });
      const s = derivarTema(t, null);
      expect(s.attrs["data-plantilla"]).toBe(f.id);
      expect(s.extras.claro.map(([k]) => k)).toEqual(expect.arrayContaining(["--rio-0", "--rio-5t"]));
    }
    expect(conColor.plantilla).toBe("clasica"); // no toca el que recibe
  });
});

describe("Inicio: cálculos", () => {
  it("no suma monedas distintas y usa la de la organización cuando falta", () => {
    expect(sumarPorMoneda([{ value_cents: 100, currency: "ARS" }, { value_cents: 50, currency: null }, { value_cents: 7, currency: "USD" }, { value_cents: null, currency: "ARS" }], "ARS")).toEqual(
      expect.arrayContaining([{ moneda: "ARS", cents: 150 }, { moneda: "USD", cents: 7 }]),
    );
  });

  it("una meta rota cuenta como sin meta", () => {
    expect(metaDeLaOrganizacion({ meta_mes: { cents: 100, currency: "ARS" } })).toEqual({ cents: 100, currency: "ARS" });
    for (const s of [null, {}, { meta_mes: { cents: 0, currency: "ARS" } }, { meta_mes: { cents: 1.5, currency: "ARS" } }, { meta_mes: { cents: 1, currency: "XXX" } }]) expect(metaDeLaOrganizacion(s)).toBeNull();
  });

  it("mes y semana se cortan en la zona de la organización, también en diciembre", () => {
    const m = mesEnInstantes("2026-12", ZONA);
    expect([m.desde.toISOString(), m.hasta.toISOString()]).toEqual(["2026-12-01T03:00:00.000Z", "2027-01-01T03:00:00.000Z"]);
    expect(lunesDe("2026-12-27")).toBe("2026-12-21");
    const fila = (closed_at: string, value_cents: number, currency: string | null = "ARS") => ({ id: "x", title: "", contact_id: null, closed_at, value_cents, currency }) as never;
    // domingo 23:30 de acá ya es lunes en UTC: cuenta en la semana que terminó
    const s = ganadoPorSemana([fila("2026-12-28T02:30:00Z", 10), fila("2026-12-28T12:00:00Z", 5), fila("2026-12-28T12:00:00Z", 99, "USD"), fila("2025-01-01T12:00:00Z", 1)], "ARS", "ARS", AHORA, ZONA);
    expect(s).toHaveLength(SEMANAS);
    expect(s.slice(-2)).toEqual([10, 5]);
    expect(s.reduce((a, b) => a + b, 0)).toBe(15);
  });

  it("el recorrido cuenta hasta la etapa más avanzada que pisó cada uno", () => {
    const e = (id: string, position: number, x = {}) => ({ id, pipeline_id: "p", name: id, position, is_won: false, is_lost: false, is_archived: false, ...x });
    const f = (id: string, stage_id: string, status: string, lost_reason: string | null = null) => ({ id, pipeline_id: "p", stage_id, status, lost_reason }) as never;
    const r = recorridoDeVentas([f("1", "a", "open"), f("2", "gan", "won"), f("3", "per", "lost", "price")], [e("b", 2), e("a", 1), e("gan", 3, { is_won: true }), e("per", 4, { is_lost: true })], [{ id: "p", name: "Ventas", position: 1 }], new Map([["3", ["b", "per"]]]));
    expect(r).toMatchObject({ total: 3, ganados: 1, motivo: { texto: "price", n: 1 } });
    expect(r?.tramos.map((t) => [t.id, t.llegaron, t.perdidos])).toEqual([["a", 3, 0], ["b", 2, 1]]);
    expect(recorridoDeVentas([], [], [], new Map())).toBeNull();
  });
});

describe("vista Espera", () => {
  it("ubica por días enteros en la etapa; sin dato usa la fecha de alta, y un reloj adelantado no rompe", () => {
    const t = (stage_changed_at: string | null, created_at = hace(30)) => tramoDe({ stage_changed_at, created_at } as never, AHORA.getTime());
    expect([t(hace(0.9)), t(hace(1)), t(hace(3.9)), t(hace(4)), t(hace(7)), t(null), t(hace(-1))]).toEqual(["0", "1", "1", "4", "7", "7", "0"]);
    expect(etapaDeCelda(idDeCelda("etapa-1", "4"))).toBe("etapa-1");
  });
});

describe("bandeja por turno", () => {
  const conv = (x: object) => ({ id: "c", status: "open", assigned_to_user_id: null, bot_silenced_until: null, contacts: null, channel_sessions: null, last_inbound_at: hace(1), last_outbound_at: null, ...x }) as never;
  it("separa lo que espera a una persona, lo que lleva el agente, lo contestado y lo cerrado, sin perder ninguna ni cambiar el orden", () => {
    expect(turnoDe(conv({ last_outbound_at: hace(0.5) }), true)).toBe("cliente");
    expect(turnoDe(conv({}), true)).toBe("agente");
    expect(turnoDe(conv({}), false)).toBe("vos");
    expect(turnoDe(conv({ channel_sessions: { platform: "instagram" } }), true)).toBe("vos");
    expect(turnoDe(conv({ status: "closed" }), true)).toBe("cerrada");
    const lista = [conv({ id: "1", status: "closed" }), conv({ id: "2", assigned_to_user_id: "u" }), conv({ id: "3", last_outbound_at: hace(0) }), conv({ id: "4", assigned_to_user_id: "u" })];
    const g = porTurno(lista, true);
    expect(g.map((x) => [x.id, x.lista.map((c) => c.id)])).toEqual([["vos", ["2", "4"]], ["cliente", ["3"]], ["cerrada", ["1"]]]);
  });
});

describe("recorrido de un negocio", () => {
  const e = (id: string, position: number, x = {}) => ({ id, name: id, position, is_won: false, is_lost: false, is_archived: false, ...x });
  const etapas = [e("c", 3), e("a", 1), e("b", 2), e("gan", 4, { is_won: true }), e("vieja", 0, { is_archived: true })];
  it("suma las entradas repetidas y no muestra cierres ni etapas archivadas que no son la actual", () => {
    const p = recorridoDelNegocio({ stage_id: "b", created_at: hace(10), stage_changed_at: hace(1) }, etapas, [
      { performed_at: hace(8), payload: { from_stage_id: "a", to_stage_id: "b" } },
      { performed_at: hace(5), payload: { from_stage_id: "b", to_stage_id: "a" } },
      { performed_at: hace(1), payload: { from_stage_id: "a", to_stage_id: "b" } },
    ], AHORA);
    expect(p.map((x) => [x.id, x.paso, x.dias])).toEqual([["a", "hecho", 6], ["b", "actual", 4], ["c", "falta", null]]);
  });
  it("sin historial no inventa fechas para las etapas anteriores", () => {
    const p = recorridoDelNegocio({ stage_id: "b", created_at: hace(10), stage_changed_at: hace(2) }, etapas, [], AHORA);
    expect(p.map((x) => [x.id, x.llegada, x.dias])).toEqual([["a", null, null], ["b", hace(2), 2], ["c", null, null]]);
  });
});

describe("datos de ejemplo", () => {
  const armar = (etapas: { id: string; position: number; is_won: boolean; is_lost: boolean }[]) => {
    let n = 0;
    return armarEjemplo({ orgId: "o", userId: "u", moneda: "ARS", embudoId: "p", etapas, ahora: AHORA, nuevoId: () => `id-${++n}` });
  };
  it("todo va marcado, a la organización y sin teléfono ni mail; sin etapa de cierre no inventa cerrados", () => {
    const abierta = { id: "a", position: 1, is_won: false, is_lost: false };
    const lote = armar([abierta, { id: "g", position: 2, is_won: true, is_lost: false }]);
    if (!lote) throw new Error("tenía que armar");
    for (const x of [...lote.contactos, ...lote.negocios]) expect(x).toMatchObject({ organization_id: "o", source: ORIGEN_EJEMPLO, source_metadata: MARCA_EJEMPLO });
    expect(lote.contactos.map((c) => c.name)).toEqual([...CONTACTOS_EJEMPLO]);
    for (const c of lote.contactos) expect(Object.keys(c).filter((k) => /phone|email|wa_/.test(k))).toEqual([]);
    expect(lote.negocios.some((x) => x.status === "lost")).toBe(false);
    expect(lote.negocios.some((x) => x.status === "won" && x.stage_id === "g")).toBe(true);
    expect(lote.tareas.every((x) => lote.negocios.some((y) => y.id === x.lead_id))).toBe(true);
    expect(armar([])).toBeNull();
  });
});

describe("tarjeta del tablero", () => {
  it("«en la etapa» cuenta desde el cambio de etapa y «sin respuesta» desde la última novedad", () => {
    const lead = { id: "l", title: "", value_cents: null, currency: "ARS", tags: [], last_activity_at: hace(1), stage_changed_at: hace(5), created_at: hace(9), owner_kind: null, owner_user_id: null, owner_agent_id: null, owner_agent: null, next_action: null, score: null } as never;
    const card = buildCardInput(lead, { stageName: "Nuevo", ownerNames: undefined, now: AHORA });
    expect([card.hoursInStage, card.hoursQuiet]).toEqual([120, 24]);
    expect(resolveCardState({ ...card, isCooling: true }).slot).toMatchObject({ type: "cooling", label: "Sem resposta há 24h" });
  });
});
