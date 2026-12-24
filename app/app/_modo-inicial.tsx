"use client";

import { useLayoutEffect } from "react";

import { fijarModoInicial, STORAGE_KEY } from "@/lib/theme";

/**
 * El `modo` del tema de la organización: con cuál se empieza si la persona nunca eligió claro u oscuro.
 *
 * Sin parpadeo en la carga: el <script> corre antes de que se pinte lo que sigue y pone `data-theme` en <html>, solo si
 * `localStorage` no tiene preferencia (la misma lectura que `THEME_INIT_SCRIPT` de app/layout.tsx). El texto del script
 * sale de dos literales (`modo` ya viene validado contra la lista cerrada), nunca de texto de la persona.
 * El efecto avisa a `ThemeProvider` para que el botón del tema y el resto lean el mismo modo en las navegaciones del
 * cliente, donde los <script> no se vuelven a ejecutar. Al salir de /app lo suelta.
 */
export function ModoInicialDelTema({ modo }: { modo: "light" | "dark" }) {
  useLayoutEffect(() => {
    fijarModoInicial(modo);
    return () => fijarModoInicial(null);
  }, [modo]);
  const guion = `(function(){try{if(!localStorage.getItem('${STORAGE_KEY}'))document.documentElement.setAttribute('data-theme','${modo === "light" ? "light" : "dark"}');}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: guion }} />;
}
