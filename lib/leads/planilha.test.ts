import { describe, expect, it } from "vitest";

import { lerPlanilhaDeLeads } from "./planilha";

/**
 * `traduzir()` real só troca a CHAVE que bate byte a byte com uma entrada do
 * dicionário; o resto degrada para o próprio texto. Ver o comentário gêmeo em
 * `lib/catalogo/planilha.test.ts` — de lá veio o bug real que motivou este
 * arquivo: um parêntese de fechamento colado DENTRO da chave traduzida não bate
 * com a entrada do dicionário (que não tem o parêntese), e a mensagem sai meio
 * em português. Um mock que traduz QUALQUER string não pega esse descasamento.
 */
const DICIONARIO_FAKE: Record<string, string> = {
  "A planilha está vazia.": "LA PLANILLA ESTÁ VACÍA.",
  "A planilha precisa de uma coluna com o nome do negócio ou do contato. Encontrei: ":
    "LA PLANILLA NECESITA UNA COLUMNA CON EL NOMBRE DEL NEGOCIO O DEL CONTACTO. ENCONTRÉ: ",
  "nenhuma coluna": "NINGUNA COLUMNA",
  "sem nome do negócio nem do contato": "SIN NOMBRE DEL NEGOCIO NI DEL CONTACTO",
  "valor não reconhecido (": "VALOR NO RECONOCIDO (",
  " — escreva assim: 1.200,00": " — ESCRÍBALO ASÍ: 1.200,00",
  "telefone não reconhecido (": "TELÉFONO NO RECONOCIDO (",
  " — o negócio entrou sem contato": " — EL NEGOCIO ENTRÓ SIN CONTACTO",
};
const gritar = (texto: string): string => DICIONARIO_FAKE[texto] ?? texto;

describe("lerPlanilhaDeLeads — mensagens de erro passam por t()", () => {
  it("planilha vazia", () => {
    const resultado = lerPlanilhaDeLeads("", gritar);
    expect(resultado).toEqual({ erro: "LA PLANILLA ESTÁ VACÍA." });
  });

  it("sem coluna de nome nem de contato", () => {
    const csv = "telefone\n11999999999\n";
    const resultado = lerPlanilhaDeLeads(csv, gritar);
    expect(resultado).toEqual({
      erro: "LA PLANILLA NECESITA UNA COLUMNA CON EL NOMBRE DEL NEGOCIO O DEL CONTACTO. ENCONTRÉ: telefone.",
    });
  });

  it("linha sem nome de negócio nem de contato", () => {
    const csv = "nome,telefone\n,11999999999\n";
    const resultado = lerPlanilhaDeLeads(csv, gritar);
    if ("erro" in resultado) throw new Error("não deveria ser erro de planilha inteira");
    expect(resultado.erros[0]!.motivo).toBe("SIN NOMBRE DEL NEGOCIO NI DEL CONTACTO");
  });

  it("valor não reconhecido — traduz por completo, incluindo o texto após o valor cru", () => {
    const csv = "nome,valor\nNegócio,abc\n";
    const resultado = lerPlanilhaDeLeads(csv, gritar);
    if ("erro" in resultado) throw new Error("não deveria ser erro de planilha inteira");
    expect(resultado.erros[0]!.motivo).toBe('VALOR NO RECONOCIDO ("abc") — ESCRÍBALO ASÍ: 1.200,00');
  });

  it("telefone não reconhecido — traduz por completo", () => {
    const csv = "nome,telefone\nNegócio,abc\n";
    const resultado = lerPlanilhaDeLeads(csv, gritar);
    if ("erro" in resultado) throw new Error("não deveria ser erro de planilha inteira");
    expect(resultado.erros[0]!.motivo).toBe(
      'TELÉFONO NO RECONOCIDO ("abc") — EL NEGOCIO ENTRÓ SIN CONTACTO',
    );
    // Telefone ilegível não derruba a linha: o lead entra mesmo assim.
    expect(resultado.leads).toHaveLength(1);
  });

  it("sem função t: comportamento idêntico ao de antes (degrada para o texto original)", () => {
    const csv = "nome,valor\nNegócio,abc\n";
    const resultado = lerPlanilhaDeLeads(csv);
    if ("erro" in resultado) throw new Error("não deveria ser erro de planilha inteira");
    expect(resultado.erros[0]!.motivo).toBe('valor não reconhecido ("abc") — escreva assim: 1.200,00');
  });
});

describe("oportunidades exportadas por el CRM Base", () => {
  it.each([
    ["USD", "USD"], ["usd", "USD"], ["U$S", "USD"], ["R$", "BRL"], ["$", null], ["", null],
  ])("moneda %j se lee como %j", (celda, esperada) => {
    const lido = lerPlanilhaDeLeads(`titulo;monto;moneda\nWeb;1000,00;${celda}\n`);
    if ("erro" in lido) throw new Error(lido.erro);
    expect(lido.erros).toEqual([]);
    expect(lido.leads[0]).toMatchObject({ value_cents: 100000, currency: esperada });
  });

  it("una moneda que no se entiende rechaza la fila: no se guarda el monto en otra moneda", () => {
    const lido = lerPlanilhaDeLeads("titulo;monto;moneda\nWeb;1000,00;dólares\nOtra;5,00;ARS\n");
    if ("erro" in lido) throw new Error(lido.erro);
    expect(lido.leads.map((l) => l.title)).toEqual(["Otra"]);
    expect(lido.erros).toEqual([{ linha: 2, motivo: expect.stringContaining('"dólares"') }]);
  });

  it("conserva título, contacto y monto, y avisa qué columnas no usa", () => {
    const lido = lerPlanilhaDeLeads(
      "\uFEFFid;contacto_id;contacto;titulo;etapa;monto;monto_centavos;moneda\r\n" +
        "1;7;Ana Prueba;Web institucional;Propuesta;150000,50;15000050;ARS\r\n",
    );
    if ("erro" in lido) throw new Error(lido.erro);
    expect(lido.erros).toEqual([]);
    expect(lido.leads[0]).toMatchObject({ title: "Web institucional", nome_do_contato: "Ana Prueba", value_cents: 15000050 });
    expect(lido.colunasIgnoradas).toEqual(["id", "contacto_id", "etapa", "monto_centavos"]);
  });

  it.each(["ana", "ana@", "@ejemplo.com"])("el correo ilegible «%s» no se guarda ni desaparece callado", (correo) => {
    const lido = lerPlanilhaDeLeads(`titulo;correo\nWeb;${correo}\n`);
    if ("erro" in lido) throw new Error(lido.erro);
    expect(lido.leads[0]).toMatchObject({ title: "Web", email: null });
    expect(lido.erros).toEqual([{ linha: 2, motivo: expect.stringContaining(`"${correo}"`) }]);
  });
});
