import type { ReactNode } from "react";

import type { Plantilla } from "@/lib/branding/tema/esquema";

/** Un dibujo de cada plantilla para elegirla: dónde queda el menú y cuál es la figura de Inicio. Usa los colores del tema vigente. */
const DIBUJOS: Record<Plantilla, ReactNode> = {
  clasica: (
    <>
      <rect x="6" y="6" width="26" height="78" rx="4" className="s" />
      <rect x="40" y="6" width="114" height="26" rx="4" className="s" />
      <rect x="46" y="20" width="60" height="5" className="a" />
      <path d="M46 14h34" className="l" />
      <rect x="40" y="38" width="72" height="46" rx="4" className="s" />
      <rect x="118" y="38" width="36" height="46" rx="4" className="s" />
    </>
  ),
  tanque: (
    <>
      <path d="M48 10h64" className="l" />
      <rect x="6" y="18" width="30" height="66" rx="6" className="s" />
      <rect x="124" y="18" width="30" height="66" rx="6" className="s" />
      <rect x="42" y="18" width="76" height="66" rx="8" className="s" />
      <path d="M42 48q9-6 19 0t19 0 19 0 19 0v28a8 8 0 0 1-8 8H50a8 8 0 0 1-8-8z" className="t" />
    </>
  ),
  relieve: (
    <>
      <path d="M0 44q20-26 40-6t34-14 36 4 50-18v80H0z" className="s" />
      <path d="M0 58q24-20 44-4t40-26 36 14 40-22" className="r" />
      <rect x="46" y="74" width="68" height="11" rx="5" className="t" />
      <rect x="49" y="76" width="16" height="7" rx="3" className="a" />
    </>
  ),
  caudal: (
    <>
      <rect width="16" height="90" className="a" />
      <path d="M28 14h76M28 22h48" className="l" />
      <path d="M28 34h126v12H118v8H88v12H58v14H28z" className="a" opacity=".85" />
    </>
  ),
  mesa: (
    <>
      <rect width="160" height="90" className="a" />
      <rect x="12" y="16" width="44" height="62" rx="2" className="s" transform="rotate(-3 34 47)" />
      <rect x="66" y="16" width="38" height="26" rx="2" className="n" transform="rotate(3 85 29)" />
      <rect x="66" y="52" width="38" height="26" rx="2" className="s" />
      <path d="M116 14h32v60l-4 4-4-4-4 4-4-4-4 4-4-4-4 4-4-4z" className="s" />
    </>
  ),
  reloj: (
    <>
      <path d="M26 71A34 34 0 1 1 74 71" className="p" />
      <path d="M50 13a34 34 0 0 1 28 15" className="q" />
      <path d="M50 47 66 24" className="l" />
      <path d="M100 22h50M100 38h50M100 54h50M100 70h34" className="l" />
    </>
  ),
};

export function Miniatura({ id }: { id: Plantilla }) {
  return (
    <svg viewBox="0 0 160 90" aria-hidden="true" className="pl-mini">
      {DIBUJOS[id]}
    </svg>
  );
}
