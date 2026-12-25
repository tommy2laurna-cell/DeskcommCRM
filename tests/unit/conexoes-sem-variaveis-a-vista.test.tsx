/** O cliente não lê nomes de variáveis de ambiente: eles ficam dobrados, para quem instala. */
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/client", () => ({ apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/hooks/channels/usePacingKnobs", () => ({ usePacingKnobs: () => ({ data: { items: [] } }) }));
vi.mock("@/hooks/channels/useChannelSessions", async (original) => ({
  ...(await original<object>()),
  useChannelSessions: () => ({ data: [], isLoading: false, isError: false, schemaOutdated: false }),
}));

import { CanalVozClient } from "@/components/connections/CanalVozClient";
import { ConnectionsClient } from "@/components/connections/ConnectionsClient";

afterEach(cleanup);

const variaveis = /WAHA_API|WACALLS_API|docker compose/;

function conferir(container: HTMLElement) {
  expect(screen.getByText(/Falta um passo de instalação\. Escreva para quem instalou o CRM\./)).toBeInTheDocument();
  const detalhes = screen.getByText("Detalhes para quem instala").closest("details")!;
  expect(detalhes.open).toBe(false);
  expect(detalhes.textContent).toMatch(variaveis);
  const semDetalhes = container.cloneNode(true) as HTMLElement;
  semDetalhes.querySelectorAll("details").forEach((d) => d.remove());
  expect(semDetalhes.textContent).not.toMatch(variaveis);
}

describe("Conexões sem serviço instalado", () => {
  it("número por QR", () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ConnectionsClient wahaConfigured={false} />
      </QueryClientProvider>,
    );
    conferir(container);
  });

  it("chamada de voz", () => {
    const { container } = render(<CanalVozClient wacallsConfigured={false} />);
    conferir(container);
  });
});
