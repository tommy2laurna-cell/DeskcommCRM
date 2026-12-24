// Recorrido real de puntaje: el escritor real (score-writer + risk-radar + fórmula) con doble SOLO del pool de pg.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/agenda/protecao-followup", () => ({ protecaoAgendaPg: vi.fn(async () => undefined) }));

import { recalculaScoreDoLead } from "@/lib/leads/score-writer";

const AHORA = new Date("2026-12-24T12:00:00Z");

function pool(rows: unknown[]) {
  const query = vi.fn(async (..._args: unknown[]) => ({ rows }));
  return { query };
}
const comoPool = (p: ReturnType<typeof pool>) => p as never;

const lead = {
  status: "open", contact_id: "c1", last_activity_at: "2026-12-24T11:00:00Z", created_at: "2026-12-20T12:00:00Z",
  expected_duration_hours: null, qualification: { need: "crecer", budget: "10k" }, checkpoint_id: "ck1",
  commitments: ["mandar propuesta"], objections: [], band_anterior: null,
};

describe("recorrido real de puntaje de contacto", () => {
  it("el número persistido sale de la fórmula: 30 base + 12 compromiso + 10 BANT + 10 conversación en día = 62", async () => {
    const db = pool([lead]);
    await expect(recalculaScoreDoLead(comoPool(db), "org-a", "lead-a", AHORA)).resolves.toEqual({ leadId: "lead-a", gravou: true });
    expect(db.query).toHaveBeenCalledTimes(2);
    const [sql, params] = db.query.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain("insert into crm_lead_scores");
    const [leadId, org, score, razon, evidencia, banda] = params as [string, string, number, string, string, string];
    expect([leadId, org, score, banda]).toEqual(["lead-a", "org-a", 62, "morno"]);
    expect(razon).toContain("compromisso");
    // evidencia: cada parcela suma exactamente el score (30 es la base)
    const { factors } = JSON.parse(evidencia) as { factors: Array<{ pontos: number; ancora?: { id: string } }> };
    expect(30 + factors.reduce((s, f) => s + f.pontos, 0)).toBe(score);
    expect(factors.some((f) => f.ancora?.id === "ck1")).toBe(true);
  });

  it("el mismo lead sin respuesta hace días puntúa menos: la recencia cambia el número persistido", async () => {
    const db = pool([{ ...lead, last_activity_at: "2026-12-20T12:00:00Z" }]);
    await recalculaScoreDoLead(comoPool(db), "org-a", "lead-a", AHORA);
    const params = db.query.mock.calls[1]?.[1] as unknown[];
    expect([params[2], params[5]]).toEqual([32, "frio"]); // 30 + 12 + 10 - 20
  });

  it("lead cerrado: no deja el número viejo, lo borra", async () => {
    const db = pool([{ ...lead, status: "won" }]);
    await expect(recalculaScoreDoLead(comoPool(db), "org-a", "lead-a", AHORA)).resolves.toMatchObject({ gravou: false, motivo: "negocio_fechado" });
    const [sql] = db.query.mock.calls[1] as [string];
    expect(sql).toContain("ai_probability = null");
    expect(sql).not.toContain("insert into");
  });

  it("sin señales suficientes no inventa un score", async () => {
    const db = pool([{ ...lead, qualification: {}, commitments: [], objections: [] }]);
    await expect(recalculaScoreDoLead(comoPool(db), "org-a", "lead-a", AHORA)).resolves.toMatchObject({ gravou: false, motivo: "sem_conteudo" });
    expect((db.query.mock.calls[1] as [string])[0]).not.toContain("insert into");
  });

  it("no puntúa un lead que no pertenece a la organización consultada", async () => {
    const db = pool([]);
    await expect(recalculaScoreDoLead(comoPool(db), "org-b", "lead-a")).resolves.toEqual({ leadId: "lead-a", gravou: false, motivo: "lead_inexistente" });
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("where l.organization_id = $1"), ["org-b", "lead-a"]);
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});
