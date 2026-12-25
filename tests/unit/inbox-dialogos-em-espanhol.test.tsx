/** Os diálogos do inbox não deixam português à vista de quem usa em espanhol. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/contacts/useContactList", () => ({
  useContactList: () => ({ data: { pages: [] }, isLoading: false, hasNextPage: false }),
}));

import { ContactPickerDialog } from "@/components/inbox/composer/ContactPickerDialog";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

afterEach(cleanup);

describe("Enviar contato, em espanhol", () => {
  it("traduz o diálogo inteiro", () => {
    render(
      <IdiomaProvider locale="es">
        <ContactPickerDialog open onOpenChange={() => {}} onPick={() => {}} />
      </IdiomaProvider>,
    );
    expect(screen.getByPlaceholderText("Buscar por nombre o teléfono…")).toBeInTheDocument();
    expect(screen.getByText("O indicá un contacto")).toBeInTheDocument();
    expect(screen.getByText("Nombre (opcional)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar contacto" })).toBeInTheDocument();
    expect(screen.getByRole("dialog").textContent).not.toMatch(/Ou informe|Enviar contato|[çãõ]/);
  });
});
