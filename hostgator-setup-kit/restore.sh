#!/usr/bin/env bash
# Restaura os DADOS do banco a partir de um dump do backup.sh.
# Volve las tablas de public/private y los usuarios (auth.users, identities, MFA) a como
# estaban en la copia. No toca el esquema, permisos ni Storage, ni las tablas que la copia
# no trae. Todo en UNA transacción: o sale entero o la base queda como estaba.
# La base destino tiene que tener ya el esquema (una instalación hecha con install.sh).
#
#   bash hostgator-setup-kit/restore.sh backups/db-20260702-030000.sql.gz
source "$(dirname "$0")/_common.sh"
enter_project

DUMP="${1:-}"
[ -n "$DUMP" ] && [ -f "$DUMP" ] || die "Uso: restore.sh <archivo-db-*.sql.gz>"

c_ylw "⚠ Esto va a SOBRESCRIBIR la base en $NEXT_PUBLIC_SUPABASE_URL."
read -r -p "Escribí 'RESTAURAR' para confirmar: " a
[ "$a" = "RESTAURAR" ] || die "Cancelado."

step "Preparando $DUMP"
TMP_R="$(mktemp -d)"
PARADOS=""
al_salir() {
  rm -rf "$TMP_R"
  [ -z "$PARADOS" ] || dc start $PARADOS >/dev/null 2>&1 \
    || c_ylw "⚠ No pude volver a levantar los servicios: docker compose $(dc_files) up -d"
}
trap al_salir EXIT

gunzip -c "$DUMP" > "$TMP_R/volcado.sql" || die "El archivo está dañado o cortado. No se tocó la base."
grep -q '^-- PostgreSQL database dump complete' "$TMP_R/volcado.sql" \
  && grep -q '^COPY public\.organizations ' "$TMP_R/volcado.sql" \
  || die "El volcado está incompleto (no terminó de hacerse o no es de este CRM). No se tocó la base."

# Del volcado entero solo se usan los datos: recrear auth, storage o las extensiones de
# Supabase no se puede (no son nuestros), y recrear public sin sus permisos rompería el CRM.
: > "$TMP_R/borrar.sql"
awk -v borrar="$TMP_R/borrar.sql" '
  dentro { if (quiero) print; if ($0 == "\\.") dentro = 0; next }
  /^COPY .* FROM stdin;$/ {
    dentro = 1
    quiero = ($2 ~ /^(public|private)\./ || $2 ~ /^auth\.(users|identities|mfa_factors)$/)
    if (quiero) { print "DELETE FROM " $2 ";" > borrar; print }
    next
  }
  /^SELECT pg_catalog\.setval\(\047(public|private)\./ { print }
' "$TMP_R/volcado.sql" > "$TMP_R/datos.sql"
{
  # replica: sin triggers ni claves foráneas mientras se cargan (el orden no importa).
  printf '%s\n' "SET client_encoding = 'UTF8';" "SET standard_conforming_strings = on;" \
    "SET lock_timeout = '60s';" "SET session_replication_role = replica;"
  cat "$TMP_R/borrar.sql" "$TMP_R/datos.sql"
} > "$TMP_R/restaurar.sql"

# Sin nadie escribiendo mientras tanto. Se vuelven a levantar al salir, salga como salga.
corriendo="$(dc ps --services --status running 2>/dev/null || true)"
for s in app worker scheduler waha; do
  if printf '%s\n' "$corriendo" | grep -qx "$s"; then PARADOS="$PARADOS $s"; fi
done
[ -z "$PARADOS" ] || dc stop $PARADOS >/dev/null 2>&1 || die "No pude frenar el CRM. No se tocó la base."

step "Restaurando $DUMP"
docker run --rm -i postgres:17-alpine psql "$(url_do_schema)" -v ON_ERROR_STOP=1 -q --single-transaction -f - \
  < "$TMP_R/restaurar.sql" >/dev/null \
  || die "No se restauró nada: la base quedó como estaba (mirá el error de arriba). Si dice que una tabla o columna no existe, la base no tiene el esquema de este CRM: corré install.sh y repetí."
c_grn "✓ banco restaurado"

# Restaura o estado das sessões do WhatsApp (WAHA) se o snapshot emparelhado existir
WAHA_TAR="${DUMP/db-/waha-}"
WAHA_TAR="${WAHA_TAR%.sql.gz}.tgz"
if [ -f "$WAHA_TAR" ]; then
  step "Restaurando sesiones de WhatsApp de $WAHA_TAR"
  vol="$(dc config --volumes 2>/dev/null | grep -m1 waha-data || echo '')"
  proj="$(basename "$PROJECT_DIR" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
  vol="${vol:-${proj}_waha-data}"
  WAHA_DIR="$(cd "$(dirname "$WAHA_TAR")" && pwd)"
  WAHA_FILE="$(basename "$WAHA_TAR")"
  docker run --rm -v "${vol}:/data" -v "${WAHA_DIR}:/in:ro" alpine:3.20 \
    sh -c "rm -rf /data/* && tar xzf /in/${WAHA_FILE} -C /data" \
    && c_grn "✓ sesiones de WhatsApp restauradas" || c_ylw "⚠ Falló al restaurar las sesiones de WhatsApp"
fi
