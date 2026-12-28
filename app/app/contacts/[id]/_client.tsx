"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import { useT } from "@/hooks/i18n/useT";
import { detallesDeOrigen } from "@/lib/captar/origen";
import { useState } from "react";
import { format } from "date-fns";
import { ShieldCheck, PencilSimple } from "@/lib/ui/icons";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useContact } from "@/hooks/contacts/useContact";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useDefaultPipeline } from "@/hooks/pipelines/useDefaultPipeline";
import { camposDoFunil } from "@/lib/leads/campos-do-funil";
import { ROLE_RANK } from "@/lib/auth/types";
import { TimelineView } from "@/components/contacts/TimelineView";
import { EditContactDialog } from "@/components/contacts/EditContactDialog";
import { AnonymizeDialog } from "@/components/contacts/AnonymizeDialog";
import { PropostasDeDado } from "@/components/contacts/PropostasDeDado";
import { ConversaNoDossie } from "@/components/kanban/ConversaNoDossie";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { phoneForDisplay } from "@/lib/channels/phone-variants";
import { IconeDaRede } from "@/components/inbox/IconeDaRede";
import { DialButton } from "@/components/voice/DialButton";
import { LoRecomendo } from "@/components/contacts/LoRecomendo";
import { OportunidadesDelContacto, RecorridoDelContacto } from "@/components/contacts/OportunidadesDelContacto";

interface Props {
  contactId: string;
}

/** Un dato de la ficha: rótulo chico en gris y el valor debajo. */
function Dato({ rotulo, children, testId }: { rotulo: string; children: React.ReactNode; testId?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-0.5" data-testid={testId}>{children}</dd>
    </div>
  );
}

export function ContactDetailClient({ contactId }: Props) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const q = useContact(contactId);
  const { user, activeOrg } = useAuth();
  const clientesLigado = activeOrg?.cliente_pela_agenda === true;
  // As DEFINIÇÕES continuam no funil (`crm_pipelines.settings.fields[]`) — só o
  // VALOR mora no contato. `camposDoFunil` é o mesmo leitor que o Kanban usa.
  const pipelineQuery = useDefaultPipeline(Boolean(activeOrg));
  const [editOpen, setEditOpen] = useState(false);
  const [anonOpen, setAnonOpen] = useState(false);

  if (q.isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (q.isError || !q.data) {
    return (
      <div className="p-6">
        <Card className="p-6 text-center text-sm text-error-fg">{t("Erro ao carregar contato.")}</Card>
      </div>
    );
  }

  const contact = q.data.data;
  const isAdmin =
    (user.is_platform_admin && !user.support) || (activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin);

  // Uma decisão, um lugar (lib/contacts/rotulo-do-contato.ts). Esta tela era
  // uma das DUAS que ignoravam o telefone: contato com número e sem nome
  // aparecia como "Sem nome" aqui e com o número no inbox.
  const displayName = rotuloDoContato(contact, t);
  // Contato de Instagram ou Facebook não tem telefone: mostra a rede e o usuário.
  const meta = (contact.source_metadata ?? {}) as { social_identity?: string; social_username?: string | null };
  const rede = meta.social_identity?.startsWith("ig:")
    ? { platform: "instagram", nome: "Instagram" }
    : meta.social_identity?.startsWith("fb:")
      ? { platform: "facebook", nome: "Messenger" }
      : null;
  const usuario = meta.social_username ? `@${meta.social_username}` : null;

  return (
    <div className="space-y-4 p-6">
      {contact.is_anonymized && (
        <div
          role="alert"
          className="border-error-fg/30 sticky top-0 z-20 flex items-center gap-3 rounded-md border bg-error-bg p-3 text-sm text-error-fg"
        >
          <ShieldCheck size={18} weight="duotone" aria-hidden />
          <span>
            {t("Contato anonimizado (LGPD)")}
            {contact.anonymized_at &&
              ` em ${format(new Date(contact.anonymized_at), "dd/MM/yyyy", { locale: localeDaData })}`}
            {t(" — edição bloqueada.")}
          </span>
        </div>
      )}

      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          {/* Sem truncar: nome é dado que a tela existe pra mostrar, e cortar
              com reticências sem um jeito de ver o resto violaria o princípio
              de nunca esconder informação crítica. Deixa quebrar linha. */}
          <h1 className="break-words text-2xl font-semibold tracking-tight">{displayName}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {contact.email && <span>{contact.email}</span>}
            {contact.email && contact.phone_number && <span>•</span>}
            {contact.phone_number && <span>{phoneForDisplay(contact.phone_number)}</span>}
            {rede && (
              <span className="inline-flex items-center gap-1">
                <IconeDaRede platform={rede.platform} size={14} />
                {usuario ?? rede.nome}
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {contact.tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-text-subtle" aria-hidden />
                {t}
              </span>
            ))}
            {contact.is_blocked && <Badge variant="warning">{t("Bloqueado")}</Badge>}
            {contact.is_anonymized && <Badge variant="destructive">{t("Anonimizado")}</Badge>}
          </div>
        </div>
        {!contact.is_anonymized && user.support?.access_mode !== "support_readonly" && (
          <div className="flex shrink-0 items-center gap-2">
            <DialButton contactId={contactId} hasPhone={!!contact.phone_number} />
            <Button variant="outline" onClick={() => setEditOpen(true)} className="shrink-0">
              <PencilSimple size={16} weight="bold" aria-hidden />
              <span>{t("Editar")}</span>
            </Button>
          </div>
        )}
      </header>

      {/* ANTES del resto, y no dentro de una pestaña: es el único contenido de esta pantalla que PIDE una acción. Enterrado
          en una pestaña sería una pendencia que solo encuentra quien ya sabe que existe. Se va solo cuando no hay nada. */}
      {!contact.is_anonymized && user.support?.access_mode !== "support_readonly" && (
        <PropostasDeDado
          contactId={contactId}
          podeDecidir={Boolean(activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent)}
          aoDecidir={() => void q.refetch()}
        />
      )}

      {/* La ficha, en el orden en que se usa: datos y conversación a la izquierda con la línea de tiempo debajo;
          las oportunidades a la derecha. Antes eran pestañas con media pantalla vacía. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-8">
          <RecorridoDelContacto contactId={contactId} />
          <section aria-labelledby="ficha-datos">
            <h2 id="ficha-datos" className="text-sm font-semibold text-text">{t("Dados")}</h2>
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Dato rotulo={t("Nome")}>{contact.name ?? "—"}</Dato>
              <Dato rotulo={`${t("Nome")} · ${rede?.nome ?? "WhatsApp"}`}>{contact.display_name ?? "—"}</Dato>
              <Dato rotulo="Email">{contact.email ?? "—"}</Dato>
              {rede && <Dato rotulo={t("Usuário")}>{usuario ?? "—"}</Dato>}
              {rede && <Dato rotulo={t("Rede")}>{rede.nome}</Dato>}
              {(!rede || contact.phone_number) && (
                <Dato rotulo={t("Telefone")}>{contact.phone_number ? phoneForDisplay(contact.phone_number) : "—"}</Dato>
              )}
              <Dato rotulo={t("Origem")}>{contact.source}</Dato>
              {detallesDeOrigen(contact.source_metadata).map(([rotulo, valor]) => (
                <Dato key={rotulo} rotulo={t(rotulo)} testId={`origen-${rotulo}`}>{valor}</Dato>
              ))}
              <Dato rotulo={t("Última atividade")}>
                {contact.last_activity_at
                  ? format(new Date(contact.last_activity_at), "dd/MM/yyyy HH:mm", { locale: localeDaData })
                  : "—"}
              </Dato>
              <Dato rotulo={t("Criado em")}>{format(new Date(contact.created_at), "dd/MM/yyyy", { locale: localeDaData })}</Dato>
              {/* Escondido quando nulo, em vez de «—»: aquí la ausencia no es dato faltante, es «todavía no es cliente».
                  Y escondido con la regla «Clientes pela agenda» apagada: la fecha está congelada. */}
              {clientesLigado && contact.first_service_at && (
                <Dato rotulo={t("Cliente desde")}>
                  {format(new Date(contact.first_service_at), "dd/MM/yyyy", { locale: localeDaData })}
                </Dato>
              )}
              <LoRecomendo
                contactId={contactId}
                podeEditar={
                  !contact.is_anonymized &&
                  user.support?.access_mode !== "support_readonly" &&
                  Boolean(activeOrg && ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent)
                }
              />
            </dl>
          </section>

          <ConversaNoDossie conversa={contact.conversa} />

          <section aria-labelledby="ficha-linea">
            <h2 id="ficha-linea" className="mb-3 text-sm font-semibold text-text">{t("Linha do tempo")}</h2>
            <TimelineView contactId={contactId} />
          </section>
        </div>

        <aside className="min-w-0 space-y-8">
          <section aria-labelledby="ficha-oportunidades">
            <h2 id="ficha-oportunidades" className="mb-1 text-sm font-semibold text-text">{t("Oportunidades")}</h2>
            <OportunidadesDelContacto contactId={contactId} />
          </section>

          {isAdmin && (
            <details className="text-sm">
              <summary className="cursor-pointer text-xs font-medium text-text-muted">LGPD</summary>
              <div className="mt-3 space-y-3">
                <h2 className="text-sm font-semibold">{t("Direito ao esquecimento (LGPD)")}</h2>
                <p className="text-sm text-muted-foreground">
                  {t(
                    "A anonimização é irreversível. Use somente após confirmação formal do titular ou ordem judicial.",
                  )}
                </p>
                {contact.is_anonymized ? (
                  <p className="text-sm text-muted-foreground">
                    {t("Este contato já foi anonimizado")}
                    {contact.anonymized_at &&
                      ` em ${format(new Date(contact.anonymized_at), "dd/MM/yyyy HH:mm", { locale: localeDaData })}`}
                    .
                  </p>
                ) : (
                  <Button variant="destructive" onClick={() => setAnonOpen(true)}>
                    {t("Anonimizar contato")}
                  </Button>
                )}
              </div>
            </details>
          )}
        </aside>
      </div>

      <EditContactDialog
        contact={contact}
        open={editOpen}
        onOpenChange={setEditOpen}
        customFieldDefs={camposDoFunil(pipelineQuery.data?.pipeline.settings ?? null)}
      />
      <AnonymizeDialog contactId={contactId} open={anonOpen} onOpenChange={setAnonOpen} />
    </div>
  );
}
