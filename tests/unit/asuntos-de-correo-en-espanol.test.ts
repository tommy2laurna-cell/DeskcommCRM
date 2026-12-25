import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * El asunto de los correos de acceso vive en tres lugares: el módulo del GoTrue
 * propio, el script que configura el Supabase del cliente y el Supabase local.
 * El #68 tradujo solo el primero y el cliente recibía el asunto en portugués con
 * el cuerpo en español. El título del modelo es la referencia.
 */
const leer = (ruta: string) => readFileSync(ruta, "utf8");
const titulo = (modelo: string) =>
  /<h2[^>]*>([^<]+)<\/h2>/.exec(leer(`supabase/templates/${modelo}.html`))?.[1] ?? "";

describe("asunto de los correos de acceso", () => {
  it.each(["confirmation", "recovery"])("%s: el asunto coincide con el título en todos lados", (modelo) => {
    const esperado = titulo(modelo);
    expect(esperado).not.toBe("");

    const script = leer("hostgator-setup-kit/marca-emails.sh");
    expect(script).toContain(`mailer_subjects_${modelo}\\": \\"$(json_escape "${esperado} — $APP_NOME")`);

    const local = leer("supabase/config.toml").split(`[auth.email.template.${modelo}]`)[1] ?? "";
    expect(local.trimStart().split("\n")[0]).toContain(`subject = "${esperado} — `);

    expect(leer("lib/email/templates/acesso-gotrue.ts")).toContain(`titulo: "${esperado}"`);
  });
});
