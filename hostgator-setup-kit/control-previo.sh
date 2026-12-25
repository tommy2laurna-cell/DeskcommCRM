#!/usr/bin/env bash
#
# Control previo: se corre en el VPS ANTES de install.sh. No cambia nada.
#
#   bash hostgator-setup-kit/control-previo.sh crm.cliente.com
#
# El dominio y la connection string salen del .env si ya existe; la segunda, si
# falta, se pide sin mostrarla. Termina en 1 si falta algo.
#
# Arquitectura: las tres imágenes del CRM se publican solo para linux/amd64
# (publish-image.yml, `platforms:`) y la de WAHA que fija el compose también
# (medido en los registros el 2026-12-24). Un VPS ARM no sirve.
set -uo pipefail

KIT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-.env}"
MEMINFO="${MEMINFO:-/proc/meminfo}"
RAM_MINIMA_KB=3500000       # un VPS "de 4 GB" reporta entre 3,7 y 4 millones
DISCO_MINIMO_KB=15728640    # 15 GB libres: imágenes, logs y media de WhatsApp

faltan=0
ok()    { printf 'OK     %s\n' "$*"; }
aviso() { printf 'AVISO  %s\n' "$*"; }
falta() { printf 'FALTA  %s\n' "$*"; faltan=$((faltan + 1)); }

# load_env del kit, en un subshell: lee el .env sin ejecutarlo.
del_env() {
  [ -f "$ENV_FILE" ] || return 0
  ( . "$KIT_DIR/_common.sh" && load_env "$ENV_FILE" >/dev/null 2>&1; printf '%s' "${!1:-}" ) 2>/dev/null
}

# ── Arquitectura ────────────────────────────────────────────────────────────
arq="$(uname -m)"
case "$arq" in
  x86_64|amd64) ok "procesador $arq (compatible)" ;;
  *) falta "este servidor es $arq y el CRM solo funciona en x86 de 64 bits: pedí otro VPS." ;;
esac

# ── Memoria ─────────────────────────────────────────────────────────────────
ram="$(awk '/^MemTotal/{print $2}' "$MEMINFO" 2>/dev/null)"
if [ -z "$ram" ]; then aviso "no pude leer cuánta memoria tiene el servidor."
elif [ "$ram" -ge "$RAM_MINIMA_KB" ]; then ok "memoria: $((ram / 1024)) MB"
else falta "poca memoria: $((ram / 1024)) MB. Hace falta un plan de 4 GB."
fi

# ── Disco ───────────────────────────────────────────────────────────────────
libre="$(df -Pk . 2>/dev/null | awk 'NR==2{print $4}')"
if [ -z "$libre" ]; then aviso "no pude leer el espacio libre."
elif [ "$libre" -ge "$DISCO_MINIMO_KB" ]; then ok "disco libre: $((libre / 1048576)) GB"
else falta "poco disco libre: $((libre / 1048576)) GB. Hacen falta 15 GB."
fi

# ── Puertos ─────────────────────────────────────────────────────────────────
if command -v ss >/dev/null 2>&1; then
  escuchando="$(ss -ltnH 2>/dev/null | awk '{print $4}')"
  for p in 80 443; do
    if printf '%s\n' "$escuchando" | grep -qE ":${p}\$"; then
      falta "el puerto $p ya está ocupado por otro programa (ver cuál: sudo ss -ltnp | grep ':$p')."
    else
      ok "puerto $p libre"
    fi
  done
else
  aviso "no está el comando 'ss': no pude revisar los puertos 80 y 443."
fi

# ── Dominio ─────────────────────────────────────────────────────────────────
dominio="${1:-${DOMAIN:-$(del_env DOMAIN)}}"
if [ -z "$dominio" ]; then
  falta "no me diste el dominio: corré  bash hostgator-setup-kit/control-previo.sh crm.cliente.com"
else
  ip="$(curl -4 -fsS --max-time 8 https://api.ipify.org 2>/dev/null)"
  apunta="$(getent ahostsv4 "$dominio" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')"
  if [ -z "$ip" ]; then aviso "no pude averiguar la IP pública de este servidor: revisá el dominio a mano."
  elif [ -z "$apunta" ]; then falta "$dominio no apunta a ningún lado: creá un registro A con la IP $ip."
  elif [ "$apunta" = "$ip " ]; then ok "$dominio apunta a este servidor ($ip)"
  else falta "$dominio apunta a ${apunta% } y este servidor es $ip: corregí el registro A (en Cloudflare, nube gris)."
  fi
fi

# ── Base de datos ───────────────────────────────────────────────────────────
url="${SUPABASE_DB_URL:-$(del_env SUPABASE_DB_URL)}"
if [ -z "$url" ] && [ -t 0 ]; then
  read -r -s -p "Pegá la connection string de Supabase (Session pooler; no se muestra): " url; echo
fi
case "$url" in
  "") falta "no tengo la connection string de la base: no pude probar el acceso." ;;
  *db.*.supabase.co*) falta "esa es la 'Direct connection' (solo IPv6): copiá la del Session pooler." ;;
  postgres://*|postgresql://*)
    if command -v docker >/dev/null 2>&1; then
      # La URL viaja por el entorno y la salida de psql se descarta: cita pedazos de la contraseña.
      if PGURL="$url" docker run --rm -e PGURL postgres:17-alpine sh -c 'psql "$PGURL" -tAc "select 1"' >/dev/null 2>&1; then
        ok "la base responde"
      else
        falta "no pude entrar a la base: revisá la contraseña (los símbolos van codificados) y que el proyecto no esté pausado."
      fi
    else
      destino="${url##*@}"; destino="${destino%%/*}"
      host="${destino%%:*}"; puerto="${destino##*:}"; [ "$puerto" = "$destino" ] && puerto=5432
      if timeout 8 bash -c 'exec 3<>"/dev/tcp/$0/$1"' "$host" "$puerto" 2>/dev/null; then
        aviso "llego al servidor de la base, pero sin Docker no puedo probar la contraseña (la prueba install.sh)."
      else
        falta "no llego al servidor de la base: revisá la connection string."
      fi
    fi ;;
  *) falta "eso no es una connection string: tiene que empezar con postgresql://" ;;
esac

# ── Versión fija (si el .env ya existe) ─────────────────────────────────────
version=""
for clave in APP_IMAGE WORKER_IMAGE SCHEDULER_IMAGE; do
  ref="${!clave:-$(del_env "$clave")}"
  [ -n "$ref" ] || continue
  ultimo="${ref##*/}"; tag="${ultimo#*:}"; [ "$tag" = "$ultimo" ] && tag=latest
  case "$tag" in
    latest|main|stable) falta "$clave usa '$tag', que cambia solo: poné una versión fija." ;;
    *)
      if [ -n "$version" ] && [ "$tag" != "$version" ]; then
        falta "$clave está en $tag y las otras en $version: las tres van iguales."
      fi
      version="${version:-$tag}" ;;
  esac
done

echo
if [ "$faltan" = 0 ]; then echo "Todo listo para instalar."; else echo "Faltan $faltan cosa(s). Resolvelas y volvé a correr este control."; fi
[ "$faltan" = 0 ]
