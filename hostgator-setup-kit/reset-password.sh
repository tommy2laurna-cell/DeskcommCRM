#!/usr/bin/env bash
# Emergência: redefine a senha de um usuário (ex: o dono se trancou pra fora).
# Não há reset por e-mail sem SMTP, então isto usa a admin API do Supabase.
#
#   bash hostgator-setup-kit/reset-password.sh dono@empresa.com
source "$(dirname "$0")/_common.sh"
enter_project

EMAIL="${1:-}"
[ -n "$EMAIL" ] || die "Uso: reset-password.sh <email>"

uid="$(owner_id_by_email "$EMAIL")"
[ -n "$uid" ] || die "Usuario '$EMAIL' no encontrado."

read -r -s -p "Nueva contraseña para $EMAIL: " pw; echo
[ -n "$pw" ] || die "Contraseña vacía."

step "Restableciendo contraseña"
curl -fsS -X PUT "${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users/${uid}" \
  -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"password\":\"${pw}\"}" >/dev/null \
  && c_grn "✓ contraseña restablecida para $EMAIL" \
  || die "Falló el restablecimiento. Revisá la service_role key."
