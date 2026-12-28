"use client";
import { useEffect, useRef, useState } from "react";

import { useT } from "@/hooks/i18n/useT";
import { formatCentsCorto } from "@/lib/money";

const quieto = () => document.documentElement.classList.contains("efectos-reducidos") || Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const FILAS = 26;
const PUNTOS = 150;
const ruido = (x: number, f: number) => Math.sin(x * 1.7 + f * 1.3) * 0.5 + Math.sin(x * 3.9 - f * 2.1) * 0.28 + Math.sin(x * 8.3 + f * 0.7) * 0.14 + Math.sin(x * 17 + f * 3) * 0.05;

/**
 * Las ventas por semana dibujadas como montañas: la cresta de color es la curva real; las grises de atrás son la misma curva, más baja,
 * para dar profundidad. Con el puntero encima muestra el importe de cada semana. Quieto con efectos reducidos y en pausa si la ventana
 * no se ve. Mismo dibujo que en el CRM Base (`src/ui/Relieve.tsx`).
 */
export function Relieve({ semanas, moneda }: { semanas: number[]; moneda: string }) {
  const t = useT();
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [globo, setGlobo] = useState<{ x: number; y: number; k: number } | null>(null);
  useEffect(() => {
    const cv = lienzo.current;
    const cx = cv?.getContext?.("2d");
    if (!cv || !cx) return;
    const max = Math.max(1, ...semanas);
    const n = semanas.length;
    const de = (i: number) => semanas[Math.max(0, Math.min(n - 1, i))] ?? 0;
    const venta = (u: number) => {
      const k = u * (n - 1);
      const i = Math.min(n - 1, Math.floor(k));
      const f = k - i;
      return (de(i) + (de(i + 1) - de(i)) * f * f * (3 - 2 * f)) / max;
    };
    let puntero: [number, number] | null = null;
    let cuadro = 0;
    let ultimo = 0;
    let suave = 0;
    let cresta = { base: 0, amp: 0 };
    const inicio = performance.now();
    const pintar = (ahora: number) => {
      const fijo = quieto();
      if (!fijo && !document.hidden) cuadro = requestAnimationFrame(pintar);
      if (ultimo && ahora - ultimo < 40) return;
      ultimo = ahora;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (W === 0 || H === 0) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      // Los colores se leen en cada cuadro: cambiar de oscuro a claro se ve al instante
      const est = getComputedStyle(cv);
      const fondo = est.getPropertyValue("--color-bg").trim() || "#000";
      const color = est.getPropertyValue("--color-accent").trim() || "#888";
      const tinta = est.color;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, W, H);
      const sube = fijo ? 1 : 1 - (1 - Math.min((ahora - inicio) / 1900, 1)) ** 3;
      const seg = fijo ? 0 : (ahora - inicio) / 1000;
      suave += ((puntero ? 1 : 0) - suave) * (fijo ? 1 : 0.14);
      for (let f = 0; f < FILAS; f++) {
        const z = f / (FILAS - 1);
        const base = H * (0.3 + 0.62 * z ** 1.25);
        const amp = H * (0.1 + 0.32 * z);
        const frente = f === FILAS - 5;
        const linea = new Path2D();
        for (let i = 0; i <= PUNTOS; i++) {
          const u = i / PUNTOS;
          const x = u * W;
          const corrida = (u - 0.5) * (1 + (1 - z) * 0.5) + 0.5 + Math.sin(f * 2.4) * 0.05;
          let h = frente ? venta(u) : venta(Math.max(0, Math.min(1, corrida))) * (0.42 + 0.5 * Math.abs(Math.sin(f * 1.9))) + ruido(u * 5 + f * 0.6 + seg * 0.05, f) * 0.17;
          if (puntero && !frente) h += suave * Math.exp(-(((x - puntero[0]) / 130) ** 2) - ((base - puntero[1]) / 110) ** 2) * 0.32;
          const y = base - Math.max(h, -0.05) * amp * sube;
          if (i) linea.lineTo(x, y);
          else linea.moveTo(x, y);
        }
        const masa = new Path2D(linea);
        masa.lineTo(W, H + 4);
        masa.lineTo(0, H + 4);
        masa.closePath();
        cx.fillStyle = fondo;
        cx.fill(masa);
        cx.lineWidth = frente ? 2.6 : 1;
        cx.globalAlpha = frente ? 1 : 0.16 + 0.5 * z;
        cx.strokeStyle = frente ? color : tinta;
        cx.stroke(linea);
        cx.globalAlpha = 1;
        if (frente) {
          cresta = { base, amp };
          cx.save();
          cx.clip(masa);
          const g = cx.createLinearGradient(0, base - amp, 0, base + 30);
          g.addColorStop(0, color);
          g.addColorStop(1, fondo);
          cx.globalAlpha = 0.3;
          cx.fillStyle = g;
          cx.fillRect(0, 0, W, H);
          cx.restore();
        }
      }
    };
    const otra = () => {
      cancelAnimationFrame(cuadro);
      ultimo = 0;
      cuadro = requestAnimationFrame(pintar);
    };
    const mover = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      puntero = [e.clientX - r.left, e.clientY - r.top];
      const k = Math.max(0, Math.min(n - 1, Math.round((puntero[0] / r.width) * (n - 1))));
      setGlobo({ k, x: Math.min(Math.max((k / (n - 1)) * r.width, 80), r.width - 80), y: cresta.base - (de(k) / max) * cresta.amp });
      if (quieto()) otra();
    };
    const salir = () => {
      puntero = null;
      setGlobo(null);
      if (quieto()) otra();
    };
    otra();
    cv.addEventListener("pointermove", mover);
    cv.addEventListener("pointerleave", salir);
    window.addEventListener("resize", otra);
    document.addEventListener("visibilitychange", otra);
    // Con efectos reducidos no hay cuadros: el cambio de oscuro a claro se dibuja al enterarse
    const ojo = new MutationObserver(() => quieto() && otra());
    ojo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => {
      cancelAnimationFrame(cuadro);
      ojo.disconnect();
      cv.removeEventListener("pointermove", mover);
      cv.removeEventListener("pointerleave", salir);
      window.removeEventListener("resize", otra);
      document.removeEventListener("visibilitychange", otra);
    };
  }, [semanas]);
  const atras = globo ? semanas.length - 1 - globo.k : 0;
  return (
    <>
      <canvas ref={lienzo} role="img" aria-label={`${t("Ventas por semana de los últimos seis meses, en")} ${moneda}. ${t("Esta semana")}: ${formatCentsCorto(semanas.at(-1) ?? 0, moneda)}.`} />
      {globo && (
        <span className="pl-globo" aria-hidden="true" style={{ transform: `translate(calc(${globo.x}px - 50%), ${globo.y - 44}px)` }}>
          <b>{formatCentsCorto(semanas[globo.k] ?? 0, moneda)}</b> {atras === 0 ? t("esta semana") : atras === 1 ? t("la semana pasada") : `${t("hace")} ${atras} ${t("semanas")}`}
        </span>
      )}
    </>
  );
}
