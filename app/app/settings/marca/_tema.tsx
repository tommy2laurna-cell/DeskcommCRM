"use client";

/**
 * El editor del TEMA de la organización (Configurações → Marca). Contrato: TEMAS.md, `formato: 1`.
 *
 * Todo lo que se toca acá es un BORRADOR en el estado de este componente: la vista previa lo pinta en dos contenedores
 * propios (uno oscuro, uno claro) con las variables como `style` del contenedor. No toca `<html>`, no toca el
 * `<style id="marca-organizacao">` y no toca la app hasta «Salvar» (que llama a la acción, que vuelve a validar todo).
 *
 * Las opciones son listas cerradas: el único texto libre es el nombre del tema y el color (validado `#RRGGBB`).
 */

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { updateTemaDaOrganizacao } from "@/app/actions/settings/updateTemaDaOrganizacao";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { derivarTema, variablesDeVista, type Correccion, type SalidaDelTema } from "@/lib/branding/tema/derivar";
import {
  aObjeto,
  defecto,
  exportar,
  FUENTES,
  importar,
  leerTema,
  MAX_ARCHIVO,
  TIPOGRAFIAS,
  type Densidad,
  type Fondo,
  type Forma,
  type Fuente,
  type Modo,
  type Rotulos,
  type Superficie,
  type Tamano,
  type Tema,
  type Tinte,
} from "@/lib/branding/tema/esquema";
import { ehHexValido, normalizarHex } from "@/lib/branding/rampa";
import { Miniatura } from "@/components/plantillas/Miniatura";
import { conPlantilla, FICHAS } from "@/lib/plantillas/fichas";
import { useT } from "@/hooks/i18n/useT";

interface Props {
  /** `brandingLeido` de lo que se muestra: vuelve con el guardado para no pisar a otro administrador. */
  readonly leido: string;
  /** El tema guardado (objeto del esquema) o `null` si la organización no tiene. */
  readonly guardado: Record<string, unknown> | null;
  /** El acento que ya resuelve la pila de marca (organización → instalación → .env), para la vista previa. */
  readonly semillaDaPilha: string | null;
}

const RANGO =
  "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border-strong focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500 " +
  "[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-bg [&::-webkit-slider-thumb]:bg-accent " +
  "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-bg [&::-moz-range-thumb]:bg-accent";

const ERRO_EM_PORTUGUES: Record<string, string> = {
  validation_failed: "O tema tem campos fora do formato esperado.",
  unauthenticated: "Sua sessão expirou. Entre de novo para salvar.",
  forbidden_tenant: "Não consegui identificar sua empresa. Recarregue a página.",
  forbidden_role: "Só quem administra esta empresa pode mudar o tema.",
  branding_conflict: "Alguém mudou a marca enquanto isso. Recarregue a página para ver o que ficou salvo.",
  mfa_required: "Confirme o código do seu aplicativo de duas etapas e tente de novo.",
  nao_gravou: "A alteração não chegou ao banco — nada foi mudado. Tente de novo.",
};

/** Un grupo de opciones cerradas: control segmentado sobre radios nativos ocultos (teclado y lector de pantalla gratis). */
function Opciones<T extends string>({
  nombre,
  leyenda,
  valor,
  opciones,
  onChange,
}: {
  nombre: string;
  leyenda: string;
  valor: T;
  opciones: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium text-text">{leyenda}</legend>
      <div className="flex flex-wrap gap-1 rounded-md border border-border bg-bg p-1">
        {opciones.map(([v, rotulo]) => (
          <label key={v} className="relative min-w-0 flex-1 cursor-pointer">
            <input type="radio" name={nombre} value={v} checked={valor === v} onChange={() => onChange(v)} className="peer sr-only" />
            <span className="flex min-h-8 items-center justify-center rounded-sm px-2.5 text-center text-sm text-text-muted transition-colors duration-150 hover:text-text peer-checked:bg-accent-soft peer-checked:font-medium peer-checked:text-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500">
              {rotulo}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Lista de fuentes con el desplegable del producto (no el nativo del navegador). */
function ElegirFuente({ id, valor, onChange }: { id: string; valor: Fuente; onChange: (f: Fuente) => void }) {
  return (
    <Select value={valor} onValueChange={(v) => onChange(v as Fuente)}>
      <SelectTrigger id={id} className="h-10">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {FUENTES.map((f) => (
          <SelectItem key={f} value={f}>{TIPOGRAFIAS[f].nombre}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function textoDaCorrecao(c: Correccion, t: (s: string) => string): string {
  const oscuro = c.modo === "oscuro";
  switch (c.codigo) {
    case "acento":
      return `${oscuro ? t("No modo escuro, os botões e o destaque passaram a usar") : t("No modo claro, os botões e o destaque passaram a usar")} ${c.hex} ${t("para que se leiam.")}`;
    case "texto":
      return `${oscuro ? t("No modo escuro, um texto cinza passou a ser") : t("No modo claro, um texto cinza passou a ser")} ${c.hex} ${t("para que se leia.")}`;
    case "estado":
      return `${oscuro ? t("No modo escuro, a cor de um aviso (ok, atenção, erro, info) passou a ser") : t("No modo claro, a cor de um aviso (ok, atenção, erro, info) passou a ser")} ${c.hex} ${t("para que se leia.")}`;
    case "sin_salida":
      return oscuro
        ? t("No modo escuro, esta cor não chega ao contraste mínimo em todas as superfícies: o sistema usa o melhor tom possível.")
        : t("No modo claro, esta cor não chega ao contraste mínimo em todas as superfícies: o sistema usa o melhor tom possível.");
  }
}

/** La vista previa de UN modo: barra, tarjeta, tabla, botón, campo y etiquetas, con piezas que no se pueden enfocar. */
function VistaPrevia({ tema, salida, modo }: { tema: Tema; salida: SalidaDelTema; modo: Modo }) {
  const t = useT();
  const vars = useMemo(() => variablesDeVista(salida, modo), [salida, modo]);
  const claro = modo === "claro";
  const opaca = tema.superficie !== "vidrio";
  const barra: React.CSSProperties = opaca
    ? {
        background: "var(--lq-v2-solido)",
        boxShadow: tema.superficie === "contorno" ? "0 0 0 1px var(--color-border-strong)" : "0 0 0 1px var(--lq-linea), 0 2px 6px rgba(0,0,0,0.18)",
      }
    : { background: "var(--lq-v2-bg)", backdropFilter: "blur(18px) saturate(1.2)", boxShadow: "0 0 0 1px var(--lq-v2-ring), inset 0 1px 0 var(--lq-v2-hi)" };
  const fondo: React.CSSProperties =
    tema.fondo === "liso"
      ? { backgroundColor: "var(--color-bg)" }
      : tema.fondo === "trama"
        ? { backgroundColor: "var(--color-bg)", backgroundImage: "radial-gradient(color-mix(in srgb, var(--color-text) 14%, transparent) 1px, transparent 1px)", backgroundSize: "16px 16px" }
        : {
            backgroundColor: "var(--color-bg)",
            backgroundImage: `radial-gradient(30rem 20rem at 12% -8%, color-mix(in srgb, var(--color-accent) ${claro ? 14 : 30}%, transparent), transparent 62%), linear-gradient(180deg, var(--lq-fondo-a, var(--color-bg)) 0%, var(--color-bg) 55%, var(--lq-fondo-b, var(--color-bg)) 100%)`,
          };
  const etiqueta = tema.tipografia.rotulos === "normal" ? "" : "uppercase";

  return (
    <div
      data-theme={claro ? "light" : "dark"}
      aria-hidden="true"
      className="overflow-hidden rounded-xl border border-border-strong p-3 text-sm text-text"
      style={{ ...(vars as React.CSSProperties), ...fondo, color: "var(--color-text)", fontFamily: "var(--lq-font-texto, var(--font-geist)), ui-sans-serif, system-ui, sans-serif" }}
    >
      <p className="mb-2 text-xs font-medium text-text-muted">{claro ? t("Modo claro") : t("Modo escuro")}</p>
      <div className="mb-3 flex items-center justify-between rounded-md px-3 py-2" style={barra}>
        <span className="font-semibold">{t("Sua empresa")}</span>
        <span className="text-xs text-text-muted">{t("Início")} · {t("Conversas")}</span>
      </div>
      <div className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h3 className="text-base font-semibold tracking-tight">{t("Título do cartão")}</h3>
        <p className="text-text-muted">{t("Texto de corpo para ver como se lê.")}</p>
        <p className="text-xs text-text-subtle">{t("Texto secundário e de apoio.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-9 items-center rounded-sm px-4 font-medium" style={{ background: "var(--color-accent)", color: "var(--color-accent-fg)" }}>{t("Botão")}</span>
          <span className="inline-flex h-9 items-center rounded-sm border border-border-strong bg-surface-elevated px-4 font-medium">{t("Secundário")}</span>
          <span className="font-medium text-accent underline underline-offset-4">{t("Link")}</span>
        </div>
        <div className="flex h-10 items-center rounded-sm border border-border bg-bg px-3 text-text-subtle" style={{ boxShadow: "0 0 0 2px var(--color-accent-500)" }}>{t("Campo em foco")}</div>
        <div className="flex flex-wrap gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium tracking-wider ${etiqueta}`} style={{ background: "var(--color-accent-soft)", color: "var(--color-accent)" }}>{t("Etiqueta")}</span>
          <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: "var(--color-success-bg)", color: "var(--color-success-fg)" }}>{t("Ok")}</span>
          <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: "var(--color-warning-bg)", color: "var(--color-warning-fg)" }}>{t("Atenção")}</span>
          <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: "var(--color-error-bg)", color: "var(--color-error-fg)" }}>{t("Erro")}</span>
        </div>
        <div className="overflow-hidden rounded-md border border-border">
          {["Maria Souza", "Julia Perez", "Ana Lima"].map((n, i) => (
            <div key={n} className="flex items-center justify-between px-3" style={{ height: "var(--density-row, 48px)", background: i % 2 ? "var(--color-surface)" : "var(--color-surface-elevated)" }}>
              <span>{n}</span>
              <span className="text-xs text-text-subtle">{t("há 2 h")}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EditorDeTema({ leido, guardado, semillaDaPilha }: Props) {
  const t = useT();
  const router = useRouter();
  const [base, setBase] = useState<Tema>(() => (guardado ? leerTema(guardado) : defecto()));
  const [borrador, setBorrador] = useState<Tema>(base);
  const [hex, setHex] = useState<string>(base.colores.acento ?? "");
  const [problemas, setProblemas] = useState<string[]>([]);
  const [confirmando, setConfirmando] = useState(false);
  const [pendiente, empezar] = useTransition();
  const archivo = useRef<HTMLInputElement>(null);

  const salida = useMemo(() => derivarTema(borrador, semillaDaPilha), [borrador, semillaDaPilha]);
  const sucio = JSON.stringify(aObjeto(borrador)) !== JSON.stringify(aObjeto(base));
  const hexValido = hex.trim().length === 0 || ehHexValido(hex.trim());
  const fallan = salida.pares.filter((p) => !p.ok);
  const correccionesDelColor = salida.correcciones.filter((c) => c.codigo === "acento" || c.codigo === "sin_salida");
  const correccionesDeLeitura = salida.correcciones.filter((c) => c.codigo === "texto" || c.codigo === "estado");

  const poner = (cambio: (b: Tema) => Tema) => setBorrador((b) => cambio(structuredClone(b)));
  const ponerHex = (v: string) => {
    setHex(v);
    const limpio = v.trim();
    if (limpio.length === 0) poner((b) => ({ ...b, colores: { ...b.colores, acento: null } }));
    else if (ehHexValido(limpio)) poner((b) => ({ ...b, colores: { ...b.colores, acento: normalizarHex(limpio).toLowerCase() } }));
  };

  function guardar() {
    setProblemas([]);
    empezar(async () => {
      const r = await updateTemaDaOrganizacao(aObjeto(borrador), leido);
      if (r.ok) {
        const guardadoAhora = structuredClone(borrador);
        setBase(guardadoAhora);
        toast.success(t("Tema salvo."));
        router.refresh();
        return;
      }
      toast.error(t(ERRO_EM_PORTUGUES[r.error] ?? "Não consegui salvar o tema agora."));
      if (r.problemas) setProblemas(r.problemas);
    });
  }

  function descartar() {
    setBorrador(structuredClone(base));
    setHex(base.colores.acento ?? "");
    setProblemas([]);
  }

  function volverAFabrica() {
    setConfirmando(false);
    setProblemas([]);
    empezar(async () => {
      const r = await updateTemaDaOrganizacao(null, leido);
      if (r.ok) {
        const fabrica = defecto();
        setBase(fabrica);
        setBorrador(fabrica);
        setHex("");
        toast.success(t("Voltou ao tema de fábrica."));
        router.refresh();
        return;
      }
      toast.error(t(ERRO_EM_PORTUGUES[r.error] ?? "Não consegui salvar o tema agora."));
    });
  }

  function exportarArchivo() {
    const url = URL.createObjectURL(new Blob([exportar(borrador)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `tema-${borrador.nombre.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sem-nome"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importarArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_ARCHIVO) {
      setProblemas([`${t("O arquivo pesa mais de")} ${MAX_ARCHIVO / 1024} KB`]);
      return;
    }
    const r = importar(await f.text());
    if (!r.ok) {
      setProblemas(r.problemas);
      return;
    }
    setProblemas([]);
    setBorrador(r.tema);
    setHex(r.tema.colores.acento ?? "");
    toast.success(t("Tema importado. Confira a prévia e salve."));
  }

  return (
    <section className="max-w-6xl space-y-4" aria-labelledby="titulo-tema">
      <div>
        <h2 id="titulo-tema" className="text-lg font-semibold tracking-tight text-text">{t("Tema visual")}</h2>
        <p className="max-w-2xl text-sm text-text-muted">
          {t("Cores, formas, densidade e tipografia desta empresa. A prévia não muda o sistema até você salvar.")}
        </p>
      </div>

      <Card className="p-6">
        <fieldset>
          <legend className="text-sm font-medium text-text">{t("Plantilla")}</legend>
          <p className="mb-3 mt-1 max-w-2xl text-xs text-text-muted">
            {t("Cambia dónde está el menú y cómo se ven el inicio, el tablero y la ficha. Propone letra, grises y forma, que después se pueden ajustar; el color, el logo y los datos no se tocan.")}
          </p>
          <div className="pl-elegir">
            {FICHAS.map((x) => (
              <label key={x.id} className="pl-opcion">
                <input type="radio" name="tema_plantilla" value={x.id} checked={borrador.plantilla === x.id} onChange={() => poner((b) => conPlantilla(b, x.id))} className="sr-only" />
                <Miniatura id={x.id} />
                <b>{t(x.nombre)}</b>
                <span>{t(x.idea)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Card className="space-y-5 p-6">
          <div className="space-y-2">
            <Label htmlFor="tema_nombre">{t("Nome do tema")}</Label>
            <Input id="tema_nombre" value={borrador.nombre} maxLength={60} autoComplete="off" onChange={(e) => poner((b) => ({ ...b, nombre: e.target.value.slice(0, 60) }))} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="tema_acento">{t("Cor de destaque")}</Label>
            <div className="flex items-center gap-3">
              <label className="relative block h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-sm border border-border" style={{ backgroundColor: ehHexValido(hex.trim()) ? normalizarHex(hex.trim()) : "#808080" }}>
                <span className="sr-only">{t("Escolher a cor visualmente")}</span>
                <input type="color" value={ehHexValido(hex.trim()) ? normalizarHex(hex.trim()) : "#808080"} onChange={(e) => ponerHex(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              </label>
              <Input id="tema_acento" value={hex} onChange={(e) => ponerHex(e.target.value)} placeholder="#0f5c73" spellCheck={false} autoComplete="off" aria-invalid={!hexValido} aria-describedby="ayuda-acento" className="w-36 font-mono" />
            </div>
            <p id="ayuda-acento" className="text-xs text-text-muted">
              {hexValido ? t("Deixe em branco para usar a cor da marca desta empresa.") : t("Use um código de cor como #0f5c73.")}
            </p>
            {correccionesDelColor.length > 0 ? (
              <ul className="space-y-1 text-xs text-text-muted" aria-live="polite">
                {correccionesDelColor.map((c) => (
                  <li key={`${c.codigo}-${c.modo}`}>{textoDaCorrecao(c, t)}</li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="tema_matiz">{t("Matiz dos cinzas")}: {borrador.colores.grises.matiz}°</Label>
            <input id="tema_matiz" type="range" min={0} max={359} step={1} value={borrador.colores.grises.matiz} onChange={(e) => poner((b) => ({ ...b, colores: { ...b.colores, grises: { ...b.colores.grises, matiz: Number(e.target.value) } } }))} className={RANGO} />
          </div>
          <Opciones<Tinte> nombre="tema_tinte" leyenda={t("Tinta dos cinzas")} valor={borrador.colores.grises.tinte} opciones={[["nulo", t("Nenhuma")], ["leve", t("Leve")], ["medio", t("Média")], ["fuerte", t("Forte")]]} onChange={(v) => poner((b) => ({ ...b, colores: { ...b.colores, grises: { ...b.colores.grises, tinte: v } } }))} />

          {correccionesDeLeitura.length > 0 ? (
            <details className="text-xs text-text-muted">
              <summary className="cursor-pointer">{t("O que o sistema corrigiu para que se leia")} ({correccionesDeLeitura.length})</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {correccionesDeLeitura.map((c, i) => (
                  <li key={i}>{textoDaCorrecao(c, t)}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <p className={`text-xs ${fallan.length === 0 ? "text-text-muted" : "text-warning-fg"}`} aria-live="polite">
            {fallan.length === 0 ? t("Todos os textos cumprem o contraste mínimo (AA) nos dois modos.") : `${t("Há combinações abaixo do contraste mínimo:")} ${fallan.length}.`}
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tema_titulos">{t("Fonte dos títulos")}</Label>
              <ElegirFuente id="tema_titulos" valor={borrador.tipografia.titulos} onChange={(f) => poner((b) => ({ ...b, tipografia: { ...b.tipografia, titulos: f } }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tema_texto">{t("Fonte do texto")}</Label>
              <ElegirFuente id="tema_texto" valor={borrador.tipografia.texto} onChange={(f) => poner((b) => ({ ...b, tipografia: { ...b.tipografia, texto: f } }))} />
            </div>
          </div>
          <Opciones<Tamano> nombre="tema_tamano" leyenda={t("Tamanho do texto")} valor={borrador.tipografia.tamano} opciones={[["chico", t("Pequeno")], ["normal", t("Normal")], ["grande", t("Grande")]]} onChange={(v) => poner((b) => ({ ...b, tipografia: { ...b.tipografia, tamano: v } }))} />
          <Opciones<Rotulos> nombre="tema_rotulos" leyenda={t("Etiquetas")} valor={borrador.tipografia.rotulos} opciones={[["mono", t("Padrão")], ["mayusculas", t("Maiúsculas")], ["normal", t("Sem maiúsculas")]]} onChange={(v) => poner((b) => ({ ...b, tipografia: { ...b.tipografia, rotulos: v } }))} />
          <Opciones<Forma> nombre="tema_forma" leyenda={t("Forma dos cantos")} valor={borrador.forma} opciones={[["recta", t("Reta")], ["suave", t("Suave")], ["redonda", t("Redonda")]]} onChange={(v) => poner((b) => ({ ...b, forma: v }))} />
          <Opciones<Densidad> nombre="tema_densidad" leyenda={t("Densidade")} valor={borrador.densidad} opciones={[["compacta", t("Compacta")], ["normal", t("Normal")], ["amplia", t("Ampla")]]} onChange={(v) => poner((b) => ({ ...b, densidad: v }))} />
          <Opciones<Superficie> nombre="tema_superficie" leyenda={t("Superfície")} valor={borrador.superficie} opciones={[["vidrio", t("Vidro")], ["solida", t("Sólida")], ["contorno", t("Contorno")]]} onChange={(v) => poner((b) => ({ ...b, superficie: v }))} />
          <Opciones<Modo> nombre="tema_modo" leyenda={t("Começa no modo")} valor={borrador.modo} opciones={[["oscuro", t("Modo escuro")], ["claro", t("Modo claro")]]} onChange={(v) => poner((b) => ({ ...b, modo: v }))} />
          <Opciones<Fondo> nombre="tema_fondo" leyenda={t("Fundo")} valor={borrador.fondo} opciones={[["luces", t("Luzes")], ["liso", t("Liso")], ["trama", t("Trama")]]} onChange={(v) => poner((b) => ({ ...b, fondo: v }))} />
        </Card>

        <div className="space-y-3 lg:sticky lg:top-16 lg:self-start">
          <div className="grid gap-3 xl:grid-cols-2">
            <VistaPrevia tema={borrador} salida={salida} modo="oscuro" />
            <VistaPrevia tema={borrador} salida={salida} modo="claro" />
          </div>
          <p className="text-xs text-text-muted">
            {t("Em telas pequenas a densidade compacta não se aplica: os controles nunca ficam abaixo de 44 px.")}
          </p>
        </div>
      </div>

      {problemas.length > 0 ? (
        <div role="alert" className="rounded-md border border-border-strong bg-error-bg p-4 text-sm text-error-fg">
          <p className="font-medium">{t("Há problemas no tema:")}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {problemas.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={guardar} disabled={pendiente || !sucio || !hexValido}>{pendiente ? t("Salvando…") : t("Salvar tema")}</Button>
        <Button type="button" variant="secondary" onClick={descartar} disabled={pendiente || !sucio}>{t("Descartar mudanças")}</Button>
        <Button type="button" variant="secondary" onClick={() => setConfirmando(true)} disabled={pendiente}>{t("Voltar ao de fábrica")}</Button>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <Button type="button" variant="secondary" onClick={exportarArchivo} disabled={pendiente}>{t("Exportar")}</Button>
        <Button type="button" variant="secondary" onClick={() => archivo.current?.click()} disabled={pendiente}>{t("Importar")}</Button>
        <input ref={archivo} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label={t("Arquivo de tema para importar")} onChange={importarArchivo} />
      </div>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Voltar ao tema de fábrica?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("O tema desta empresa será apagado. O nome, a cor da marca e o logo ficam como estão.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={volverAFabrica}>{t("Voltar ao de fábrica")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
