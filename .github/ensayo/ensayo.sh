#!/usr/bin/env bash
# Ensayo de install.sh de punta a punta (workflow `ensayo-instalacion`). Solo para
# un runner descartable: cambia el almacén de certificados y reinicia Docker.
# Todos los valores son ficticios y se generan acá.
#
#   bash ensayo.sh preparar|instalar|reiniciar|repetir|copiar|actualizar|volver|restaurar|sin-claves
#
# Se copia fuera del repo antes de usarlo: update.sh hace `git checkout` de un tag.
set -euo pipefail

W="${ENSAYO_DIR:?}"                 # carpeta de trabajo, fuera del repo
REPO="${ENSAYO_REPO:?}"             # clon donde se instala
LOGS="$W/logs"; mkdir -p "$LOGS"
NS="$(sed -n 's/^IMG_NS="\(.*\)"$/\1/p' "$REPO/hostgator-setup-kit/_common.sh")"   # única fuente del namespace
DOMINIO=crm.localhost               # Caddy le emite un certificado interno
DB='postgresql://postgres:postgres@127.0.0.1:54322/postgres'

puente() { ip -4 -o addr show docker0 | awk '{print $4}' | cut -d/ -f1; }
# sslip.io resuelve al IP que va en el nombre: sirve igual en el host y en los contenedores.
SB_HOST="supabase.$(puente).sslip.io"

valor() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" "$REPO/.env" | head -1; }
version() { cat "$W/$1"; }          # anterior | nueva

afirmar_salud() {
  local cuerpo estado
  for _ in $(seq 1 60); do
    cuerpo="$(curl -ks --max-time 10 --resolve "$DOMINIO:443:127.0.0.1" "https://$DOMINIO/api/v1/health" || true)"
    estado="$(printf '%s' "$cuerpo" | jq -r '.data.status // empty' 2>/dev/null || true)"
    case "$estado" in healthy|degraded) echo "salud: $estado"; return 0 ;; esac
    sleep 5
  done
  echo "::error::la app no quedó sana: $cuerpo"; docker ps -a; docker compose -f "$REPO/docker-compose.prod.yml" --project-directory "$REPO" logs --tail=60 app caddy || true
  return 1
}

# verificar <anterior|nueva>: salud, las tres imágenes en esa versión, el dato de
# marca intacto y el dueño puede entrar.
verificar() {
  local v n
  v="$(version "$1")"
  afirmar_salud
  for n in deskcommcrm deskcomm-worker deskcomm-scheduler; do
    docker ps --format '{{.Image}}' | grep -qxF "$NS/$n:$v" \
      || { echo "::error::$n no corre en $v"; docker ps --format '{{.Image}}'; return 1; }
  done
  [ "$(psql "$DB" -tAc "select count(*) from public.organizations where slug='marca-ensayo'")" = 1 ] \
    || { echo "::error::se perdió el dato de prueba"; return 1; }
  curl -fsS -o /dev/null "https://$SB_HOST:8443/auth/v1/token?grant_type=password" \
    -H "apikey: $(valor NEXT_PUBLIC_SUPABASE_ANON_KEY)" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$(valor OWNER_EMAIL)\",\"password\":\"$(valor OWNER_PASSWORD)\"}" \
    || { echo "::error::el dueño no puede entrar"; return 1; }
  echo "verificado: tres servicios en $v, dato intacto, login del dueño"
}

# Huella de los secretos generados: una segunda corrida o una actualización no los puede cambiar.
huella() {
  grep -E '^(INTERNAL_SECRET|INTERNAL_CRON_SECRET|CPF_ENCRYPTION_KEY|AI_CRED_AES_KEY|NUVEMSHOP_OAUTH_ENCRYPTION_KEY|WAHA_API_KEY|WAHA_HMAC_SECRET|SRH_TOKEN)=' "$REPO/.env" | sort | sha256sum
}

preparar() {
  git -C "$REPO" tag --list 'v*' --sort=-v:refname | grep -v -- - > "$W/tags"
  sed -n 1p "$W/tags" | sed 's/^v//' > "$W/nueva"
  sed -n 2p "$W/tags" | sed 's/^v//' > "$W/anterior"
  [ -s "$W/anterior" ] || { echo "::error::hacen falta dos versiones publicadas"; exit 1; }
  echo "se instala $(version anterior), se actualiza a $(version nueva) y se vuelve"
  # El restaurar que se prueba es el de este commit: después update.sh cambia de tag.
  mkdir -p "$W/kit"
  cp "$REPO/hostgator-setup-kit/_common.sh" "$REPO/hostgator-setup-kit/backup.sh" "$REPO/hostgator-setup-kit/restore.sh" "$W/kit/"

  # HTTPS delante del Supabase local: install.sh solo acepta https://.
  mkdir -p "$W/tls"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$SB_HOST" \
    -addext "subjectAltName=DNS:$SB_HOST" -keyout "$W/tls/key.pem" -out "$W/tls/cert.pem" 2>/dev/null
  sudo cp "$W/tls/cert.pem" /usr/local/share/ca-certificates/ensayo.crt
  sudo update-ca-certificates >/dev/null
  printf '{\n  auto_https off\n}\nhttps://%s:8443 {\n  tls /tls/cert.pem /tls/key.pem\n  reverse_proxy 127.0.0.1:54321\n}\n' "$SB_HOST" > "$W/tls/Caddyfile"
  docker run -d --name ensayo-tls --restart unless-stopped --network host -v "$W/tls:/tls:ro" \
    caddy:2-alpine caddy run --config /tls/Caddyfile --adapter caddyfile >/dev/null

  # Supabase local SIN la cadena de migrations: el esquema lo aplica install.sh.
  mkdir -p "$W/sb"; cp -r "$REPO/supabase" "$W/sb/"; rm -rf "$W/sb/supabase/migrations"; mkdir -p "$W/sb/supabase/migrations"
  supabase start --workdir "$W/sb" -x studio,imgproxy >/dev/null 2>&1 \
    || { echo "::error::supabase start falló"; supabase start --workdir "$W/sb" --debug; exit 1; }
}

instalar() {
  local anon service
  eval "$(supabase status --workdir "$W/sb" -o env 2>/dev/null | grep -E '^(ANON_KEY|SERVICE_ROLE_KEY)=')"
  anon="$ANON_KEY"; service="$SERVICE_ROLE_KEY"
  echo "::add-mask::$service"
  local clave; clave="Ensayo-$(openssl rand -hex 12)"
  echo "::add-mask::$clave"
  local v; v="$(version anterior)"
  # NODE_TLS_REJECT_UNAUTHORIZED=0 es SOLO del ensayo (certificado propio delante del
  # Supabase local); el instalador conserva las variables que no conoce.
  (umask 077; cat > "$REPO/.env" <<EOF
DOMAIN="$DOMINIO"
ACME_EMAIL="ensayo@ejemplo.test"
REVERSE_PROXY="caddy"
APP_IMAGE="$NS/deskcommcrm:$v"
NEXT_PUBLIC_SUPABASE_URL="https://$SB_HOST:8443"
NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon"
SUPABASE_SERVICE_ROLE_KEY="$service"
SUPABASE_DB_URL="postgresql://postgres:postgres@$(puente):54322/postgres"
OWNER_EMAIL="duenio@ejemplo.test"
OWNER_PASSWORD="$clave"
APP_NAME="CRM de ensayo"
APP_LOCALE="es"
SENTRY_DSN="off"
NODE_TLS_REJECT_UNAUTHORIZED="0"
EOF
  )
  (cd "$REPO" && bash hostgator-setup-kit/install.sh --yes) 2>&1 | tee "$LOGS/1-instalar.log"
  psql "$DB" -v ON_ERROR_STOP=1 -qc "insert into public.organizations (slug, legal_name, display_name) values ('marca-ensayo','Marca de ensayo','Marca de ensayo')"
  verificar anterior
}

# Lo más parecido a reiniciar el VPS que admite un runner.
reiniciar() {
  sudo systemctl restart docker
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker ps -aq --filter name=supabase_ | xargs -r docker start >/dev/null   # servicio de prueba
  verificar anterior
}

repetir() {
  local antes; antes="$(huella)"
  (cd "$REPO" && bash hostgator-setup-kit/install.sh --yes) 2>&1 | tee "$LOGS/2-repetir.log"
  [ "$(huella)" = "$antes" ] || { echo "::error::la segunda corrida cambió secretos"; exit 1; }
  verificar anterior
}

# --force: el clon del ensayo está en el commit del PR, que ya contiene el último tag.
mover() {  # mover <anterior|nueva> <log>
  local antes; antes="$(huella)"
  (cd "$REPO" && bash hostgator-setup-kit/update.sh --to "v$(version "$1")" --force </dev/null) 2>&1 | tee "$LOGS/$2"
  [ "$(huella)" = "$antes" ] || { echo "::error::cambiaron secretos al mover de versión"; exit 1; }
  verificar "$1"
}
actualizar() { mover nueva 3-actualizar.log; }
volver()     { mover anterior 4-volver.log; }

# La vuelta atrás que recomienda update.sh: copia de antes de actualizar, restaurada
# sobre el esquema ya actualizado y con datos cambiados desde entonces.
copiar() {
  (cd "$REPO" && BACKUP_DIR="$W/copia" bash "$W/kit/backup.sh") 2>&1 | tee "$LOGS/3-copiar.log"
}
restaurar() {
  local dump nombre
  dump="$(ls -1 "$W"/copia/db-*.sql.gz | tail -1)"
  psql "$DB" -v ON_ERROR_STOP=1 -q <<'SQL'
update public.organizations set display_name = 'Cambiada despues de la copia' where slug = 'marca-ensayo';
insert into public.organizations (slug, legal_name, display_name) values ('despues-de-la-copia', 'Despues', 'Despues');
update auth.users set encrypted_password = 'rota' where email = 'duenio@ejemplo.test';
SQL
  (cd "$REPO" && echo RESTAURAR | bash "$W/kit/restore.sh" "$dump") 2>&1 | tee "$LOGS/5-restaurar.log"
  nombre="$(psql "$DB" -tAc "select display_name from public.organizations where slug='marca-ensayo'")"
  [ "$nombre" = 'Marca de ensayo' ] || { echo "::error::el dato cambiado no volvió: $nombre"; exit 1; }
  [ "$(psql "$DB" -tAc "select count(*) from public.organizations where slug='despues-de-la-copia'")" = 0 ] \
    || { echo "::error::quedó una fila creada después de la copia"; exit 1; }
  verificar anterior   # incluye el login del dueño: la contraseña volvió
}

# Ninguna salida del kit ni log del stack puede traer los secretos generados.
sin_claves() {
  local n v mal=0
  for c in $(docker ps -a --format '{{.Names}}' | grep -v -e '^supabase_' -e '^ensayo-'); do
    docker logs "$c" > "$LOGS/contenedor-$c.log" 2>&1 || true
  done
  cp "$REPO"/*.log "$LOGS/" 2>/dev/null || true
  for n in SUPABASE_SERVICE_ROLE_KEY OWNER_PASSWORD SUPABASE_DB_URL INTERNAL_SECRET INTERNAL_CRON_SECRET \
           CPF_ENCRYPTION_KEY AI_CRED_AES_KEY NUVEMSHOP_OAUTH_ENCRYPTION_KEY WAHA_API_KEY WAHA_HMAC_SECRET SRH_TOKEN; do
    v="$(valor "$n")"
    [ -n "$v" ] || { echo "::error::$n vacía: no se pudo revisar"; mal=1; continue; }
    if grep -rlF -- "$v" "$LOGS"; then echo "::error::$n aparece en los archivos de arriba"; mal=1; fi
  done
  [ "$mal" = 0 ] && echo "ningún secreto en $(find "$LOGS" -type f | wc -l) archivos de salida"
  return "$mal"
}

case "${1:?paso}" in
  sin-claves) sin_claves ;;
  *) "$1" ;;
esac
