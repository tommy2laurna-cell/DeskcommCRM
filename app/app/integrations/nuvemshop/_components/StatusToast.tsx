"use client";

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useT } from "@/hooks/i18n/useT";

const ERROR_MESSAGES: Record<string, string> = {
  not_configured: "A Nuvemshop ainda não está ativada nesta instalação.",
  invalid_state: "Sessão de autorização expirou. Tente novamente.",
  missing_code: "A Nuvemshop não completou a conexão. Tente novamente.",
  token_exchange_failed: "A Nuvemshop não completou a conexão. Tente novamente.",
  invalid_token_response: "A Nuvemshop não completou a conexão. Tente novamente.",
  network_error: "Falha de rede ao contatar a Nuvemshop.",
  encrypt_failed: "Falta uma chave do servidor para guardar a conexão. Avise quem administra a instalação.",
  db_upsert_failed: "Não foi possível guardar a conexão. Tente novamente.",
};

export function StatusToast() {
  const t = useT();
  const params = useSearchParams();
  const router = useRouter();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    const ok = params.get("ok");
    const error = params.get("error");
    if (!ok && !error) return;
    handled.current = true;

    if (ok) {
      toast.success(t("Nuvemshop conectada com sucesso."));
    } else if (error) {
      toast.error(t(ERROR_MESSAGES[error] ?? `Erro: ${error}`));
    }

    // Strip the query params so reload doesn't replay the toast.
    router.replace("/app/integrations/nuvemshop");
  }, [params, router, t]);

  return null;
}
