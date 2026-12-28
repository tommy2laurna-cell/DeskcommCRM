"use client";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { Meta } from "@/lib/inicio/calculo";
import { MOEDAS_SERVIDAS, moedaServidaOu, parseReaisToCents, type MoedaServida } from "@/lib/money";

export function FormMeta({ meta, moneda, onCerrar, onGuardada }: { meta: Meta | null; moneda: string; onCerrar: () => void; onGuardada: () => void }) {
  const t = useT();
  const [importe, setImporte] = useState(meta ? new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(meta.cents / 100) : "");
  const [divisa, setDivisa] = useState<MoedaServida>(meta?.currency ?? moedaServidaOu(moneda));
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState(false);

  async function guardar(nueva: Meta | null) {
    setGuardando(true);
    try {
      await apiClient.patch("/api/v1/settings/meta", { meta: nueva });
      toast.success(nueva ? t("Meta guardada.") : t("Se sacó la meta."));
      onGuardada();
      onCerrar();
    } catch (e) {
      showApiError(e);
    } finally {
      setGuardando(false);
    }
  }
  function enviar(e: FormEvent) {
    e.preventDefault();
    const cents = parseReaisToCents(importe);
    if (cents === null || cents <= 0 || !Number.isSafeInteger(cents)) {
      setError(true);
      return;
    }
    void guardar({ cents, currency: divisa });
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={enviar} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("Meta del mes")}</DialogTitle>
            <DialogDescription>{t("Cuánto quiere vender el equipo por mes. Vale para todos los meses hasta que se cambie.")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="space-y-2">
              <Label htmlFor="meta-importe">{t("Importe")}</Label>
              <Input
                id="meta-importe"
                inputMode="decimal"
                autoComplete="off"
                value={importe}
                aria-invalid={error}
                aria-describedby={error ? "meta-error" : undefined}
                onChange={(e) => {
                  setImporte(e.target.value);
                  setError(false);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="meta-moneda">{t("Moneda")}</Label>
              <Select value={divisa} onValueChange={(v) => setDivisa(v as MoedaServida)}>
                <SelectTrigger id="meta-moneda">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MOEDAS_SERVIDAS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {error && (
            <p id="meta-error" role="alert" className="text-sm text-error-fg">
              {t("Escribí un importe mayor que cero. Ejemplo: 1.500.000")}
            </p>
          )}
          <DialogFooter>
            {meta && (
              <Button type="button" variant="ghost" className="sm:mr-auto" disabled={guardando} onClick={() => void guardar(null)}>
                {t("Sacar la meta")}
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={onCerrar}>
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={guardando}>
              {t("Guardar meta")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
