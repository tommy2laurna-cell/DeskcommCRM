#!/usr/bin/env bash
# Restaura un backup de backup.sh en una base VACÍA (Supabase nuevo con auth listo, sin tablas en public).
#   RESTORE_DB_URL=postgresql://... operacion/restaurar.sh [latest|<sello>]
# Opcional: MEDIA_RESTORE_VOLUME=<volumen> restaura también la media de WhatsApp.
#           RESTORE_SUPABASE_URL y RESTORE_SERVICE_KEY (los del proyecto NUEVO) suben los archivos
#           de Storage. Sin ellas se restaura la base, faltan los archivos
#           y termina con `restauracion_sin_archivos` y código 3.
#           RESTORE_APPLY_BASELINE=0 salta el re-aplicado de supabase/baseline.sql (por defecto 1).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/storage.sh"
cargar_env
exigir BACKUP_PASSPHRASE BACKUP_REMOTE RESTORE_DB_URL
export BACKUP_PASSPHRASE
DEST="$RESTORE_DB_URL"
[ "$DEST" != "$(url_base)" ] || die "RESTORE_DB_URL es la base en uso: restaurar es para una base NUEVA"
ARCHIVOS=0
if [ -n "${RESTORE_SUPABASE_URL:-}" ] || [ -n "${RESTORE_SERVICE_KEY:-}" ]; then
  exigir RESTORE_SUPABASE_URL RESTORE_SERVICE_KEY
  ! storage_destino_en_uso "$RESTORE_SUPABASE_URL" "$RESTORE_SERVICE_KEY" || die "RESTORE_SUPABASE_URL o RESTORE_SERVICE_KEY son del proyecto en uso: los archivos se suben solo a un proyecto NUEVO"
  ARCHIVOS=1
fi

SEL="${1:-latest}"
if [ "$SEL" = latest ]; then
  SEL="$(rclone lsf "$BACKUP_REMOTE" | sed -n 's/^db-\([0-9]\{8\}T[0-9]\{6\}Z\)\.dump\.enc$/\1/p' | sort | tail -1)"
  [ -n "$SEL" ] || die "no hay backups en $BACKUP_REMOTE"
fi
T0=$(date +%s)
log "restaurando el backup $SEL en la base nueva"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
PG_DOCKER_ARGS="${PG_DOCKER_ARGS:-} -v $TMP:/w:ro"   # los dumps descifrados se leen desde /w
elegir_imagen "$DEST"
# 1) La base destino tiene que estar vacía: restaurar encima de datos mezcla dos historias.
q() { pg_tool psql "$DEST" -v ON_ERROR_STOP=1 -tAq -c "$1"; }
N="$(q "select count(*) from information_schema.tables where table_schema in ('public','private')")"
[ "$N" = 0 ] || die "la base destino ya tiene $N tablas en public/private: usá una base vacía"
[ "$(q "select count(*) from auth.users")" = 0 ] || die "auth.users del destino no está vacío"

# 2) Extensiones (las mismas que crea el install.sh) y datos
q "create schema if not exists extensions; create extension if not exists \"uuid-ossp\" with schema extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists vector with schema public; create extension if not exists citext with schema public; create extension if not exists pg_trgm with schema public;" >/dev/null
bajar() { rclone copyto "${BACKUP_REMOTE%/}/$1" "$TMP/$1" --checksum; }
bajar "auth-$SEL.dump.enc"; bajar "db-$SEL.dump.enc"
T1=$(date +%s)
# auth primero: las tablas de public tienen FK a auth.users
descifrar < "$TMP/auth-$SEL.dump.enc" | pg_tool pg_restore --dbname="$DEST" --data-only --no-owner --exit-on-error
# El dump trae `CREATE SCHEMA public`, que en una base nueva ya existe: se lo saca de la lista.
descifrar < "$TMP/db-$SEL.dump.enc" > "$TMP/db.dump"
pg_tool pg_restore -l /w/db.dump | grep -vE ' SCHEMA - public | SCHEMA public ' > "$TMP/lista.toc"
pg_tool pg_restore --dbname="$DEST" -L /w/lista.toc --no-owner --no-privileges --exit-on-error /w/db.dump
T2=$(date +%s)

# 3) Lo que no viaja en el dump (policies de storage, publicación realtime): el baseline es idempotente
if [ "${RESTORE_APPLY_BASELINE:-1}" = 1 ] && [ -f "$REPO_DIR/supabase/baseline.sql" ]; then
  log "re-aplicando supabase/baseline.sql (idempotente)"
  pg_tool psql "$DEST" -q -v ON_ERROR_STOP=1 < "$REPO_DIR/supabase/baseline.sql" >/dev/null
fi
T3=$(date +%s)

# 4) Media
if [ -n "${MEDIA_RESTORE_VOLUME:-}" ] && rclone lsf "$BACKUP_REMOTE" | grep -qx "media-$SEL.tgz.enc"; then
  bajar "media-$SEL.tgz.enc"
  docker volume create "$MEDIA_RESTORE_VOLUME" >/dev/null
  descifrar < "$TMP/media-$SEL.tgz.enc" | docker run --rm -i -v "$MEDIA_RESTORE_VOLUME:/data" alpine:3.20 tar xzf - -C /data
  log "media restaurada en $MEDIA_RESTORE_VOLUME"
fi
T4=$(date +%s)
# 5) Archivos de Storage. Las copias viejas no tienen índice: se restauran igual, sin archivos.
STORAGE_SUBIDOS=0; STORAGE_FALLADOS=0; RESULTADO=restauracion_sin_archivos
rclone lsf "$BACKUP_REMOTE" > "$TMP/remoto.lista"
if ! grep -qx "storage-$SEL.json.enc" "$TMP/remoto.lista"; then
  log "AVISO: la copia $SEL no tiene archivos de Storage (es anterior a esta función o esa parte falló). FALTAN los archivos: adjuntos, documentos y logos. Si hay otra copia con storage-<sello>.json.enc, restaurá esa."
elif [ "$ARCHIVOS" != 1 ]; then
  log "AVISO: se restauró la base pero FALTAN los archivos de Storage (adjuntos, documentos y logos). Volvé a correr sobre una base vacía con RESTORE_SUPABASE_URL y RESTORE_SERVICE_KEY del proyecto nuevo."
else
  bajar "storage-$SEL.json.enc"
  descifrar < "$TMP/storage-$SEL.json.enc" > "$TMP/indice.json"
  log "subiendo los archivos de Storage a $RESTORE_SUPABASE_URL"
  storage_restaurar "$DEST" "$TMP" || die "no pude leer el índice de Storage: la base quedó restaurada, faltan los archivos"
  [ "$STORAGE_FALLADOS" = 0 ] || die "la base quedó restaurada, pero $STORAGE_FALLADOS archivo(s) de Storage no se subieron (ver arriba)"
  RESULTADO=restauracion_ok
fi
T5=$(date +%s)
echo "$RESULTADO stamp=$SEL descarga_s=$((T1-T0)) datos_s=$((T2-T1)) baseline_s=$((T3-T2)) media_s=$((T4-T3)) storage_s=$((T5-T4)) storage_subidos=$STORAGE_SUBIDOS total_s=$((T5-T0))"
[ "$RESULTADO" = restauracion_ok ] || exit 3
