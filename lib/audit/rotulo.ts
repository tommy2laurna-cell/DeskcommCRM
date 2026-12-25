/**
 * Nome de gente para o código de uma ação de auditoria (`lead.created` → "Negócio · criado").
 * O código continua na tela como dado secundário: é ele que se filtra e se exporta.
 * Prefixo ou verbo desconhecido vira o próprio código sem `_`, nunca vazio.
 */
const ENTIDADE: Record<string, string> = {
  agenda: "Agenda",
  ai: "IA",
  ai_agent: "Agente",
  ai_reply: "Resposta da IA",
  attendant: "Atendente",
  auth: "Acesso",
  authz: "Permissão",
  automation: "Automação",
  campaign: "Campanha",
  captar: "Formulário",
  catalog_product: "Produto",
  channel: "Canal",
  contact: "Contato",
  contacts: "Contatos",
  conversation: "Conversa",
  crm_task: "Tarefa",
  extension: "Extensão",
  followup: "Follow-up",
  followup_flow: "Fluxo de follow-up",
  followup_enrollment: "Follow-up de contato",
  lead: "Negócio",
  lgpd: "Lei 25.326",
  member: "Membro",
  message: "Mensagem",
  org: "Organização",
  organization: "Organização",
  pipeline: "Funil",
  presupuesto: "Orçamento",
  profile: "Perfil",
  smart_list: "Lista",
  system: "Sistema",
  team: "Equipe",
  template: "Resposta rápida",
  tenant: "Organização",
  token: "Token de API",
  api_token: "Token de API",
  ai_agents: "Agente",
  webhook: "Webhook",
};

const VERBO: Record<string, string> = {
  created: "criação",
  updated: "alteração",
  deleted: "exclusão",
  archived: "arquivamento",
  imported: "importação",
  published: "publicação",
  moved: "mudança de etapa",
  stage_changed: "mudança de etapa",
  won: "venda ganha",
  invited: "convite enviado",
  accepted: "aceite",
  revoked: "revogação",
  login_success: "entrada",
  login_failed: "tentativa de entrada que falhou",
  logout: "saída",
  sent: "envio",
  received: "recebimento",
};

const semSublinhado = (s: string) => s.replace(/[_.]+/g, " ");

export function rotuloDaEntidade(tipo: string, t: (s: string) => string): string {
  const nome = ENTIDADE[tipo];
  return nome ? t(nome) : semSublinhado(tipo);
}

export function rotuloDaAcao(acao: string, t: (s: string) => string): string {
  const [prefixo = acao, ...resto] = acao.split(".");
  const verbo = resto.join(".");
  if (!verbo) return rotuloDaEntidade(prefixo, t);
  const nome = VERBO[verbo];
  return `${rotuloDaEntidade(prefixo, t)} · ${nome ? t(nome) : semSublinhado(verbo)}`;
}
