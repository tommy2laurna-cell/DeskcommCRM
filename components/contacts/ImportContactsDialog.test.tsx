import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/contacts/useImportContacts", () => ({
  useImportContacts: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { ImportContactsDialog } from "./ImportContactsDialog";

async function importar(colunas_ignoradas: string[]) {
  mutateAsync.mockResolvedValue({
    total_linhas: 1, imported: 1, skipped_duplicates: 0, colunas_ignoradas, errors: [],
  });
  render(<ImportContactsDialog open onOpenChange={() => {}} />);
  const input = document.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(["x"], "c.csv", { type: "text/csv" })] } });
  fireEvent.submit(input.closest("form")!);
  await screen.findByText(/linha\(s\) lidas/);
}

describe("ImportContactsDialog — columnas descartadas", () => {
  it("nombra las columnas que no se usaron", async () => {
    await importar(["id", "notas"]);
    expect(screen.getByText("Colunas que não reconheci: id, notas")).toBeInTheDocument();
  });

  it("no muestra el aviso cuando se usaron todas", async () => {
    await importar([]);
    expect(screen.queryByText(/Colunas que não reconheci/)).not.toBeInTheDocument();
  });
});
