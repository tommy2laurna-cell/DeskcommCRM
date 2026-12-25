import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProfileForm } from "@/app/app/settings/profile/_form";
import { TenantForm } from "@/app/app/settings/tenant/_form";
import { fusosParaSelecao } from "@/lib/tempo/fusos";

vi.mock("@/app/actions/settings/updateProfile", () => ({ updateProfile: vi.fn() }));
vi.mock("@/app/actions/settings/updateTenant", () => ({ updateTenant: vi.fn() }));

const perfil = (tz: string) => (
  <ProfileForm
    email="demo@ejemplo.test"
    initialFullName="Demo"
    initialAvatarUrl={null}
    initialLocale="pt-BR"
    initialTimezone={tz}
  />
);

describe("o fuso salvo aparece na tela", () => {
  it("Perfil mostra Buenos Aires em vez de vazio", () => {
    render(perfil("America/Argentina/Buenos_Aires"));
    expect(screen.getByRole("combobox", { name: "Fuso horário" }).textContent).toContain(
      "Buenos Aires (Argentina)",
    );
  });

  it("Perfil mostra um fuso salvo que não está na lista", () => {
    render(perfil("Europe/Madrid"));
    expect(screen.getByRole("combobox", { name: "Fuso horário" }).textContent).toContain("Europe/Madrid");
  });

  it("Organização mostra Buenos Aires em vez de vazio", () => {
    render(
      <TenantForm
        initial={{
          display_name: "Náutica",
          legal_name: "Náutica SA",
          cnpj: null,
          timezone: "America/Argentina/Buenos_Aires",
          locale: "pt-BR",
          currency: "ARS",
          media_retention_days: 365,
          dpo_email: null,
          privacy_policy_url: null,
          lost_reasons_extra: [],
        }}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Fuso horário" }).textContent).toContain(
      "Buenos Aires (Argentina)",
    );
  });

  it("a lista acrescenta o valor desconhecido uma vez só e não duplica o conhecido", () => {
    expect(fusosParaSelecao("Europe/Madrid")[0]).toEqual({ codigo: "Europe/Madrid", rotulo: "Europe/Madrid" });
    const conhecidos = fusosParaSelecao("America/Sao_Paulo").filter((f) => f.codigo === "America/Sao_Paulo");
    expect(conhecidos).toHaveLength(1);
  });
});
