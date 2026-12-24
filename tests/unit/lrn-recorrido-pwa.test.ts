// Recorrido real de PWA: manifest instalable + registro del SW + el service worker REAL
// (public/notify-sw.js) cargado en un contexto vm con dobles de self/clients/registration.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: vi.fn(async () => ({ nome: "Mi CRM", accent: "#123456" })) }));

import manifest from "@/app/manifest";
import { ensureNotifyServiceWorker } from "@/lib/notifications/service_worker";

afterEach(() => vi.unstubAllGlobals());

type Cliente = { visibilityState: string; focus: ReturnType<typeof vi.fn>; navigate?: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> };
const cliente = (visibilityState: string, conNavigate = true): Cliente => ({
  visibilityState,
  focus: vi.fn(async () => undefined),
  postMessage: vi.fn(),
  ...(conNavigate ? { navigate: vi.fn(async () => undefined) } : {}),
});

// Carga el archivo de producción tal cual y devuelve los listeners registrados.
function cargarSW(clientes: Cliente[]) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => undefined);
  const self = {
    addEventListener: (tipo: string, fn: (e: unknown) => void) => { listeners[tipo] = fn; },
    registration: { showNotification },
    clients: { matchAll: vi.fn(async () => clientes), openWindow, claim: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(async () => undefined),
    location: { origin: "https://crm.test" },
  };
  vm.runInNewContext(readFileSync(join(process.cwd(), "public", "notify-sw.js"), "utf8"), { self, URL });
  // El SW usa event.waitUntil(promesa): lo capturamos para esperar a que termine.
  const disparar = async (tipo: string, evento: Record<string, unknown>) => {
    let pendiente: Promise<unknown> = Promise.resolve();
    listeners[tipo]!({ ...evento, waitUntil: (p: Promise<unknown>) => { pendiente = p; } });
    await pendiente;
  };
  return { disparar, showNotification, openWindow };
}

const push = (payload: unknown) => ({ data: { json: () => payload } });

describe("recorrido real de PWA", () => {
  it("publica manifest instalable con nombre, alcance e íconos grandes", async () => {
    const m = await manifest();
    expect(m).toMatchObject({ name: "Mi CRM", short_name: "Mi CRM", display: "standalone", start_url: "/app", scope: "/" });
    expect(m.icons?.map((icon) => icon.sizes)).toEqual(["64x64", "192x192", "512x512"]);
  });

  it("registra el service worker que existe en public/ cuando el navegador lo ofrece", async () => {
    const register = vi.fn(async () => ({ scope: "/" }));
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    await expect(ensureNotifyServiceWorker()).resolves.toEqual({ scope: "/" });
    expect(register).toHaveBeenCalledWith("/notify-sw.js", { scope: "/" });
    expect(() => readFileSync(join(process.cwd(), "public", "notify-sw.js"))).not.toThrow();
  });

  it("degrada sin romper la instalación si el navegador rechaza el registro", async () => {
    vi.stubGlobal("navigator", { serviceWorker: { register: vi.fn().mockRejectedValue(new Error("bloqueado")) } });
    await expect(ensureNotifyServiceWorker()).resolves.toBeNull();
  });

  it("push con la app cerrada: muestra la notificación con título, texto y enlace a la conversación", async () => {
    const sw = cargarSW([cliente("hidden")]);
    await sw.disparar("push", push({ title: "Ana", body: "Hola, ¿tienen turno?", tag: "c-1", href: "/app/inbox?c=1" }));
    expect(sw.showNotification).toHaveBeenCalledWith("Ana", expect.objectContaining({
      body: "Hola, ¿tienen turno?", tag: "c-1", data: { href: "/app/inbox?c=1" },
    }));
  });

  it("push con la app a la vista: no duplica con una notificación del sistema", async () => {
    const sw = cargarSW([cliente("visible")]);
    await sw.disparar("push", push({ title: "Ana", body: "Hola" }));
    expect(sw.showNotification).not.toHaveBeenCalled();
  });

  it("push con carga ilegible: muestra igual el aviso genérico hacia la bandeja", async () => {
    const sw = cargarSW([]);
    await sw.disparar("push", { data: { json: () => { throw new Error("no es JSON"); } } });
    expect(sw.showNotification).toHaveBeenCalledWith("Nova mensagem", expect.objectContaining({ data: { href: "/app/inbox" } }));
  });

  it("clic en la notificación con la app abierta: enfoca la ventana y abre la conversación", async () => {
    const abierta = cliente("hidden");
    const sw = cargarSW([abierta]);
    const cerrar = vi.fn();
    await sw.disparar("notificationclick", { notification: { close: cerrar, data: { href: "/app/inbox?c=1" } } });
    expect(cerrar).toHaveBeenCalled();
    expect(abierta.focus).toHaveBeenCalled();
    expect(abierta.navigate).toHaveBeenCalledWith("https://crm.test/app/inbox?c=1");
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("clic con la app cerrada: abre una ventana nueva en la conversación", async () => {
    const sw = cargarSW([]);
    await sw.disparar("notificationclick", { notification: { close: vi.fn(), data: { href: "/app/inbox?c=1" } } });
    expect(sw.openWindow).toHaveBeenCalledWith("https://crm.test/app/inbox?c=1");
  });

  it("clic sin enlace: cae en la bandeja de entrada", async () => {
    const sw = cargarSW([]);
    await sw.disparar("notificationclick", { notification: { close: vi.fn(), data: {} } });
    expect(sw.openWindow).toHaveBeenCalledWith("https://crm.test/app/inbox");
  });
});
