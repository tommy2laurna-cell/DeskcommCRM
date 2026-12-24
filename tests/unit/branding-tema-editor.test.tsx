/**
 * El editor de TEMA de Configurações → Marca.
 *
 * Lo que se prueba: que la vista previa NO toca la app (ni <html>, ni el <style> de la organización) hasta «Salvar»;
 * que Guardar manda el tema validable a la acción; que «Voltar ao de fábrica» pide confirmación; que Importar lista
 * todos los problemas; y que cada control tiene etiqueta (teclado y lector de pantalla).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const accion = vi.fn(async (_tema: unknown, _leido?: string): Promise<unknown> => ({ ok: true }));
vi.mock("@/app/actions/settings/updateTemaDaOrganizacao", () => ({ updateTemaDaOrganizacao: (t: unknown, leido?: string) => accion(t, leido) }));

import { EditorDeTema } from "@/app/app/settings/marca/_tema";
import { aObjeto, defecto, exportar } from "@/lib/branding/tema/esquema";

/** Lo que la pantalla leyó: tiene que volver tal cual con el guardado. */
const LEIDO = '{"app_name":"Acme"}';

const montar = (guardado: Record<string, unknown> | null = null, semilla: string | null = null) =>
  render(<EditorDeTema leido={LEIDO} guardado={guardado} semillaDaPilha={semilla} />);

/** El contenedor de la vista previa de un modo. */
const vista = (modo: "dark" | "light") => document.querySelector(`[data-theme="${modo}"][aria-hidden="true"]`) as HTMLElement;

beforeEach(() => {
  accion.mockClear();
  accion.mockResolvedValue({ ok: true });
  refreshMock.mockClear();
  document.documentElement.removeAttribute("style");
});
afterEach(cleanup);

describe("EditorDeTema", () => {
  it("cada control tiene etiqueta y se llega con el teclado (radios y selects nativos)", () => {
    montar();
    for (const nombre of [/Nome do tema/, /Cor de destaque/, /Matiz dos cinzas/, /Fonte dos títulos/, /Fonte do texto/]) {
      expect(screen.getByLabelText(nombre)).toBeTruthy();
    }
    for (const grupo of ["Tinta dos cinzas", "Tamanho do texto", "Etiquetas", "Forma dos cantos", "Densidade", "Superfície", "Fundo"]) {
      const g = screen.getByRole("group", { name: grupo });
      expect(within(g).getAllByRole("radio").length).toBeGreaterThanOrEqual(3);
    }
    for (const boton of ["Salvar tema", "Descartar mudanças", "Voltar ao de fábrica", "Exportar", "Importar"]) {
      expect(screen.getByRole("button", { name: boton })).toBeTruthy();
    }
  });

  it("la vista previa muestra los dos modos y cambia sola, sin tocar la app", () => {
    montar();
    expect(vista("dark")).toBeTruthy();
    expect(vista("light")).toBeTruthy();
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe(""); // fábrica: nada que sobrescribir
    fireEvent.click(screen.getByRole("radio", { name: "Reta" }));
    fireEvent.click(screen.getByRole("radio", { name: "Compacta" }));
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("3px");
    expect(vista("light").style.getPropertyValue("--radius-md")).toBe("3px");
    expect(vista("dark").style.getPropertyValue("--spacing")).not.toBe("");
    // NADA salió del contenedor de la vista previa:
    expect(document.documentElement.getAttribute("style")).toBeNull();
    expect(document.getElementById("marca-organizacao")).toBeNull();
    expect(accion).not.toHaveBeenCalled();
  });

  it("Salvar está apagado sin cambios; con cambios manda el tema entero a la acción y refresca", async () => {
    montar();
    const salvar = screen.getByRole("button", { name: "Salvar tema" }) as HTMLButtonElement;
    expect(salvar.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Suave" }));
    fireEvent.change(screen.getByLabelText(/Nome do tema/), { target: { value: "Astillero" } });
    fireEvent.change(screen.getByLabelText(/Cor de destaque/), { target: { value: "#0F5C73" } });
    expect(salvar.disabled).toBe(false);
    fireEvent.click(salvar);
    await waitFor(() => expect(accion).toHaveBeenCalledTimes(1));
    const mandado = accion.mock.calls[0]![0];
    expect(accion.mock.calls[0]![1]).toBe(LEIDO);
    expect(mandado).toMatchObject({ formato: 1, nombre: "Astillero", forma: "suave", colores: { acento: "#0f5c73" }, logo: null });
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("un color mal escrito marca el campo y no deja guardar", () => {
    montar();
    fireEvent.change(screen.getByLabelText(/Cor de destaque/), { target: { value: "#12" } });
    expect((screen.getByLabelText(/Cor de destaque/) as HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Reta" }));
    expect((screen.getByRole("button", { name: "Salvar tema" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("bajo el color cuenta qué se corrigió para que se lea", () => {
    montar(null, null);
    fireEvent.change(screen.getByLabelText(/Cor de destaque/), { target: { value: "#f5c518" } });
    const aviso = document.getElementById("ayuda-acento")!.parentElement!.querySelector("ul")!;
    expect(aviso.textContent).toMatch(/passaram a usar #[0-9a-f]{6}/);
  });

  it("Descartar vuelve a lo guardado", () => {
    montar(aObjeto({ ...defecto(), forma: "recta" }));
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("3px");
    fireEvent.click(screen.getByRole("radio", { name: "Redonda" }));
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Descartar mudanças" }));
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("3px");
  });

  it("Voltar ao de fábrica pide confirmación y recién ahí borra el tema (null)", async () => {
    montar(aObjeto({ ...defecto(), forma: "recta" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao de fábrica" }));
    const dialogo = await screen.findByRole("alertdialog");
    expect(accion).not.toHaveBeenCalled();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(accion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao de fábrica" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Voltar ao de fábrica" }));
    await waitFor(() => expect(accion).toHaveBeenCalledWith(null, LEIDO));
    await waitFor(() => expect(vista("dark").style.getPropertyValue("--radius-md")).toBe(""));
  });

  it("un error del servidor muestra TODOS los problemas que devolvió", async () => {
    accion.mockResolvedValue({ ok: false, error: "validation_failed", problemas: ["forma: recta, suave o redonda", "densidad: compacta, normal o amplia"] });
    montar();
    fireEvent.click(screen.getByRole("radio", { name: "Reta" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar tema" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("forma:");
    expect(alerta.textContent).toContain("densidad:");
  });

  it("Importar: un archivo malo lista todos los problemas y no cambia nada; uno bueno se carga como borrador", async () => {
    montar();
    const entrada = document.querySelector('input[type="file"]') as HTMLInputElement;
    const subir = async (contenido: string) => {
      const f = new File([contenido], "tema.json", { type: "application/json" });
      Object.defineProperty(f, "text", { value: async () => contenido });
      fireEvent.change(entrada, { target: { files: [f] } });
    };
    await subir(JSON.stringify({ formato: 1, forma: "x", densidad: "y", colores: { acento: "rojo" } }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toMatch(/forma/);
    expect(alerta.textContent).toMatch(/densidad/);
    expect(alerta.textContent).toMatch(/colores\.acento/);
    expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("");

    await subir(exportar({ ...defecto(), forma: "recta", nombre: "Importado" }));
    await waitFor(() => expect(vista("dark").style.getPropertyValue("--radius-md")).toBe("3px"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText(/Nome do tema/) as HTMLInputElement).value).toBe("Importado");
    expect(accion).not.toHaveBeenCalled(); // importar NO guarda: hay que apretar Salvar
  });

  it("Exportar descarga el JSON del esquema", () => {
    const crear = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: vi.fn() });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    montar(aObjeto({ ...defecto(), nombre: "Astillero Demo" }));
    fireEvent.click(screen.getByRole("button", { name: "Exportar" }));
    expect(crear).toHaveBeenCalledTimes(1);
    expect(clic).toHaveBeenCalled();
    clic.mockRestore();
  });
});
