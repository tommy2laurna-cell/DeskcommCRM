import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHeaders, mockGetUser, mockSendEmail, mockVerifyInvite } = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockGetUser: vi.fn(),
  mockSendEmail: vi.fn(),
  mockVerifyInvite: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: () => mockHeaders(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: () => mockGetUser(),
    },
  }),
}));

vi.mock("@/lib/auth/rate-limit", () => ({
  AUTH_LIMITS: { invite_accept: { limit: 10, windowSeconds: 60 } },
  authRateLimited: async () => false,
}));

vi.mock("@/lib/auth/invite-token", () => ({
  verifyInviteToken: (token: string) => mockVerifyInvite(token),
}));

vi.mock("@/app/actions/team/acceptInvite", () => ({
  acceptInviteAction: async () => ({ ok: true }),
}));

vi.mock("@/lib/email/resend", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: () => "evt-demo-123",
  captureMessage: () => "msg-demo-123",
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async () => ({ error: null }),
  }),
}));

vi.mock("@/lib/audit", () => ({
  audit: async () => {},
}));

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://crm.ejemplo.test",
    LGPD_DPO_EMAIL: "datos@ejemplo.test",
  },
}));

import ForbiddenPage from "@/app/403/page";
import InternalErrorPage from "@/app/500/page";
import NotFound from "@/app/not-found";
import AcceptInvitePage from "@/app/team/accept-invite/[token]/page";
import GlobalError from "@/app/global-error";
import { NEUTROS_DE_SAIDA, type MarcaDeSaida } from "@/lib/branding/saida";
import { buildBudgetAlarmEmail } from "@/lib/email/templates/ai-budget-alarm";
import { sendExportEmail } from "@/lib/lgpd/email-delivery";
import { triggerSlaAlarm } from "@/lib/lgpd/sla-alarm";

const MARCA: MarcaDeSaida = {
  nome: "Náutica del Sur",
  logoUrl: null,
  accent: "#0f5c73",
  accentFg: "#ffffff",
  origens: { nome: "banco", cor: "banco" },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockHeaders.mockResolvedValue(new Headers({ "accept-language": "es-AR,es;q=0.9" }));
  mockGetUser.mockResolvedValue({ data: { user: null } });
  mockSendEmail.mockResolvedValue({ ok: true, id: "msg-1" });
});

describe("páginas de error sin sesión respetan Accept-Language", () => {
  it("403 muestra español rioplatense con Accept-Language es-AR sin sesión", async () => {
    const ui = await ForbiddenPage();
    render(ui);
    expect(screen.getByRole("heading", { name: /Sin permiso/i })).toBeInTheDocument();
  });

  it("500 muestra español rioplatense con Accept-Language es-AR sin sesión", async () => {
    const ui = await InternalErrorPage();
    render(ui);
    expect(screen.getByRole("heading", { name: /Error interno/i })).toBeInTheDocument();
  });

  it("404 muestra español rioplatense con Accept-Language es-AR sin sesión", async () => {
    const ui = await NotFound();
    render(ui);
    expect(screen.getByRole("heading", { name: /Página no encontrada/i })).toBeInTheDocument();
  });
});

describe("invitación traduce el rol y no muestra el identificador crudo en inglés", () => {
  it("muestra el rol legible en español cuando no hay sesión", async () => {
    mockVerifyInvite.mockReturnValue({
      email: "persona@ejemplo.test",
      role: "ai_operator",
      orgId: "00000000-0000-4000-8000-000000000001",
    });

    const ui = await AcceptInvitePage({ params: Promise.resolve({ token: "tok-demo" }) });
    render(ui);

    expect(screen.getByText(/Operador de IA/i)).toBeInTheDocument();
    expect(screen.queryByText("ai_operator")).not.toBeInTheDocument();
  });
});

describe("error global respeta el idioma del navegador", () => {
  it("muestra español cuando navigator.language es es-AR", () => {
    vi.spyOn(window.navigator, "language", "get").mockReturnValue("es-AR");
    render(<GlobalError error={new Error("boom")} reset={() => {}} />);

    expect(screen.getByRole("heading", { name: /Algo salió mal/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Intentar de nuevo/i })).toBeInTheDocument();
  });
});

describe("correos en español rioplatense y con la marca", () => {
  it("alerta de presupuesto usa el acento y los neutros de la marca", () => {
    const { html } = buildBudgetAlarmEmail({
      pct: 85,
      consumedCents: 4250,
      limitCents: 5000,
      orgName: "Náutica del Sur",
      dashboardUrl: "https://crm.ejemplo.test/app/ai/usage",
      marca: MARCA,
    });

    expect(html).toContain(`background:${MARCA.accent}`);
    expect(html).toContain(`color:${MARCA.accentFg}`);
    expect(html).toContain(NEUTROS_DE_SAIDA.texto);
    expect(html).not.toContain("#0ea5e9");
  });

  it("correo de exportación de datos personales sale en español rioplatense (Ley 25.326)", async () => {
    await sendExportEmail({
      to: "persona@ejemplo.test",
      requestId: "12345678-1234-4000-8000-000000000000",
      signedUrl: "https://crm.ejemplo.test/descarga",
      expiresAt: new Date("2026-12-30T15:00:00Z"),
      marca: MARCA,
    });

    const envio = mockSendEmail.mock.calls[0]?.[0] as {
      subject: string;
      html: string;
      text: string;
    };
    expect(envio.subject).not.toMatch(/Solicitação|LGPD/i);
    expect(envio.html).toContain('lang="es-AR"');
    expect(envio.html).toContain("Ley 25.326");
    expect(envio.html).not.toMatch(/Olá|Solicitação|Baixar|13\.709/);
    expect(envio.text).not.toMatch(/Solicitação|13\.709/);
  });

  it("correo de alerta de plazo de datos personales no mezcla portugués y español", async () => {
    await triggerSlaAlarm({
      request: {
        id: "12345678-1234-4000-8000-000000000000",
        organization_id: "00000000-0000-4000-8000-000000000001",
        request_type: "data_request",
        status: "pending",
        received_at: "2026-12-20T12:00:00Z",
        due_at: "2026-12-30T12:00:00Z",
        attempts: 1,
        request_payload: {},
      } as never,
      threshold: "data_request_d5",
      organizationDpoEmail: "datos@ejemplo.test",
      organizationName: "Náutica del Sur",
      marca: MARCA,
    });

    const envio = mockSendEmail.mock.calls[0]?.[0] as {
      subject: string;
      html: string;
      text: string;
    };
    expect(envio.subject).not.toMatch(/Solicitação|LGPD/i);
    expect(envio.html).toContain('lang="es-AR"');
    expect(envio.html).toContain("Ley 25.326");
    expect(envio.html).not.toMatch(/Olá|Solicitação|atingiu|limiar|13\.709/);
    expect(envio.text).not.toMatch(/Solicitação|atingiu|limiar|13\.709/);
  });
});
