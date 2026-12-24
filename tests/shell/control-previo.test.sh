#!/usr/bin/env bash
# control-previo.sh con dobles de uname/ss/df/curl/getent/docker: un servidor
# bueno pasa; cada cosa rota se nombra; la contraseña de la base nunca sale.
set -uo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
W="$(mktemp -d)" || exit 1; trap 'rm -rf "$W"' EXIT
mkdir "$W/bin"
doble() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$W/bin/$1"; chmod +x "$W/bin/$1"; }
doble uname  'echo "${ARQ:-x86_64}"'
doble ss     'echo "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*"; [ -z "${OCUPA:-}" ] || echo "LISTEN 0 128 *:$OCUPA *:*"'
doble df     'echo cabecera; echo "x 1 1 ${LIBRE:-52428800} 1% /"'
doble curl   'echo 203.0.113.10'
doble getent 'echo "${APUNTA:-203.0.113.10} STREAM x"'
doble docker 'echo "psql: error: clave FicticiaNoMostrar" >&2; exit "${DOCKER_RC:-0}"'
printf 'MemTotal: %s kB\n' 3900000 > "$W/mem-bien"
printf 'MemTotal: %s kB\n' 2000000 > "$W/mem-poca"
URL='postgresql://postgres.ref:FicticiaNoMostrar@aws-0.pooler.supabase.com:5432/postgres'

fail=0
# caso <descripción> <rc esperado> <texto esperado> [VAR=valor...]
caso() {
  local desc="$1" rc_esp="$2" texto="$3" out rc; shift 3
  out="$(cd "$W" && env PATH="$W/bin:$PATH" MEMINFO="$W/mem-bien" ENV_FILE="$W/no-existe" SUPABASE_DB_URL="$URL" "$@" \
         bash "$RAIZ/hostgator-setup-kit/control-previo.sh" crm.ejemplo.test 2>&1 </dev/null)"; rc=$?
  if [ "$rc" = "$rc_esp" ] && printf '%s' "$out" | grep -qF -- "$texto" && ! printf '%s' "$out" | grep -q FicticiaNoMostrar; then
    printf '  ✓ %s\n' "$desc"
  else
    printf '  ✗ %s (rc=%s)\n%s\n' "$desc" "$rc" "$out"; fail=1
  fi
}

caso "servidor bueno"        0 "Todo listo para instalar."
caso "ARM"                   1 "solo funciona en x86"         ARQ=aarch64
caso "poca memoria"          1 "poca memoria"                 MEMINFO="$W/mem-poca"
caso "poco disco"            1 "poco disco libre"             LIBRE=1000000
caso "puerto ocupado"        1 "el puerto 443 ya está ocupado" OCUPA=443
caso "DNS a otra IP"         1 "corregí el registro A"        APUNTA=198.51.100.7
caso "base que no responde"  1 "no pude entrar a la base"     DOCKER_RC=2
caso "direct connection"     1 "Session pooler"               SUPABASE_DB_URL='postgresql://postgres:x@db.abc.supabase.co:5432/postgres'
caso "tag móvil"             1 "que cambia solo"              APP_IMAGE=ghcr.io/x/deskcommcrm:stable
caso "versiones distintas"   1 "las tres van iguales"         APP_IMAGE=ghcr.io/x/a:2026.1.0 WORKER_IMAGE=ghcr.io/x/w:2026.1.1

[ "$fail" = 0 ] && echo "control-previo: todos los casos pasaron"
exit "$fail"
