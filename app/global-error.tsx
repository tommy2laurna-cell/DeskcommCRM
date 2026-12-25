"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";

import { copyToClipboard } from "@/lib/clipboard";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma, parseAcceptLanguage } from "@/lib/i18n/idiomas";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [eventId, setEventId] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  const idioma = normalizarIdioma(
    parseAcceptLanguage(typeof navigator !== "undefined" ? navigator.language : null),
  );
  const t = (texto: string) => traduzir(texto, idioma);

  useEffect(() => {
    const id = Sentry.captureException(error);
    setEventId(id);
  }, [error]);

  const displayId = eventId ?? error.digest ?? "—";

  return (
    <html lang={idioma === "es" ? "es-AR" : "pt-BR"}>
      <body
        style={{
          margin: 0,
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
          background: "#EEF0F4",
          color: "#0E0E12",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem",
        }}
      >
        <main
          style={{
            maxWidth: 480,
            width: "100%",
            background: "#FFFFFF",
            border: "1px solid #D8DCE5",
            borderRadius: 13,
            padding: "2rem",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "1.5rem", margin: "0 0 0.5rem", fontWeight: 600 }}>
            {t("Algo deu errado")}
          </h1>
          <p style={{ color: "#5C5C69", margin: "0 0 1.5rem", fontSize: "0.875rem" }}>
            {t("Tente novamente em instantes. Se persistir, contate o suporte com o ID abaixo.")}
          </p>
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: "0.75rem",
              background: "#F4F5F8",
              padding: "0.5rem 0.75rem",
              borderRadius: 12,
              marginBottom: "1.25rem",
              wordBreak: "break-all",
            }}
          >
            ID: {displayId}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(displayId).then((ok) => {
                  if (ok) {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }
                });
              }}
              style={{
                padding: "0.5rem 1rem",
                border: "1px solid #D8DCE5",
                background: "#FFFFFF",
                color: "#0E0E12",
                borderRadius: 12,
                cursor: "pointer",
                fontWeight: 500,
              }}
            >
              {copied ? t("Copiado!") : t("Copiar ID")}
            </button>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: "0.5rem 1rem",
                border: "1px solid #0E0E12",
                background: "#0E0E12",
                color: "#FFFFFF",
                borderRadius: 12,
                cursor: "pointer",
                fontWeight: 500,
              }}
            >
              {t("Tentar de novo")}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
