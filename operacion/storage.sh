# shellcheck shell=bash
# Archivos de Supabase Storage (todos los buckets). Lo usan backup.sh y restaurar.sh,
# después de lib.sh. En el remoto quedan:
#   storage/<clave>.enc        un archivo cifrado; clave = sha256(bucket, nombre, updated_at)
#   storage-<sello>.json.enc   índice de esa copia: buckets y qué archivo es cada clave
# La copia es incremental: solo se baja lo que el remoto no tiene (el plan gratis de
# Supabase tiene poca transferencia).

SEP=$'\x1f'

# La clave va por la entrada de curl (-K -): no aparece en la lista de procesos ni en disco.
st_curl() { # st_curl CLAVE args...
  local clave="$1"; shift
  printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$clave" "$clave" |
    curl -q -sS -g --path-as-is --connect-timeout 20 --max-time 900 --retry 3 -K - "$@"
}

urlenc() { # byte por byte; deja las barras de la ruta
  local LC_ALL=C s="$1" i c n out=''
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in
      [A-Za-z0-9._~/-]) out+="$c" ;;
      *) printf -v n '%d' "'$c"; printf -v c '%%%02X' $((n & 255)); out+="$c" ;;
    esac
  done
  printf '%s' "$out"
}

ST_SQL_LISTA="select concat_ws(chr(31), k, bucket_id, name, tipo, tam,
  jsonb_build_object('clave', k, 'bucket', bucket_id, 'nombre', name, 'tipo', tipo, 'actualizado', act)::text)
from (select bucket_id, name,
        regexp_replace(coalesce(metadata->>'mimetype', 'application/octet-stream'), '[[:cntrl:]]', '', 'g') as tipo,
        coalesce(metadata->>'size', '') as tam,
        coalesce(to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US'), '') as act
      from storage.objects where bucket_id || name !~ '[[:cntrl:]]') o,
  lateral (select encode(sha256(convert_to(bucket_id || chr(10) || name || chr(10) || act, 'UTF8')), 'hex') as k) h
order by bucket_id, name"

# Claves que ya están en el remoto, una por línea, en el archivo $1.
st_claves_remotas() {
  rclone lsf -R --files-only "${BACKUP_REMOTE%/}" > "$1.todo" || return 1
  sed -n 's|^storage/\([0-9a-f]\{64\}\)\.enc$|\1|p' "$1.todo" > "$1"
}

# Storage contesta que ESE archivo no existe: la base lo nombra, pero ya no está. Un 404 a
# secas no alcanza: con la dirección mal puesta serían todos, y eso se tiene que avisar siempre.
st_no_existe() { # CODIGO CUERPO
  case "$1" in 400|404) head -c 400 "$2" 2>/dev/null | grep -q 'Object not found' ;; *) return 1 ;; esac
}

# Deja STORAGE_TOTAL, STORAGE_BAJADOS, STORAGE_FALLADOS y STORAGE_PERDIDOS_NUEVOS. Un archivo
# que falla no corta la copia: se anota y se sigue. El que ya no existe en Storage se avisa una
# sola vez: sus claves quedan en archivos-perdidos.txt, en el remoto. Devuelve 1 si no pudo
# listar o subir el índice.
storage_copiar() { # URL_DB SELLO TMP
  local db="$1" sello="$2" tmp="$3" remoto="${BACKUP_REMOTE%/}"
  local api="${NEXT_PUBLIC_SUPABASE_URL:-${SUPABASE_URL:-}}" sk="${SUPABASE_SERVICE_ROLE_KEY:-}"
  local buckets raros clave bucket nombre tipo tam json code lote=0 coma=''
  local -A hay=() perdidos=() avisados=()
  STORAGE_TOTAL=0; STORAGE_BAJADOS=0; STORAGE_FALLADOS=0; STORAGE_PERDIDOS_NUEVOS=0
  api="${api%/}"

  pg_tool psql "$db" -v ON_ERROR_STOP=1 -tAq -c "$ST_SQL_LISTA" < /dev/null > "$tmp/st.lista" || return 1
  buckets="$(pg_tool psql "$db" -v ON_ERROR_STOP=1 -tAq -c "select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from (select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id) b" < /dev/null)" || return 1
  raros="$(pg_tool psql "$db" -v ON_ERROR_STOP=1 -tAq -c "select count(*) from storage.objects where bucket_id || name ~ '[[:cntrl:]]'" < /dev/null | tr -d '[:space:]')" || return 1

  st_claves_remotas "$tmp/st.hay" || return 1
  while IFS= read -r clave; do hay[$clave]=1; done < "$tmp/st.hay"
  if [ -s "$tmp/st.lista" ] && { [ -z "$api" ] || [ -z "$sk" ]; }; then
    log "faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en $ENV_FILE: no puedo bajar los archivos de Storage"
    api=''
  fi

  mkdir -p "$tmp/st"
  while IFS="$SEP" read -r clave bucket nombre tipo tam json <&3; do
    [ -z "${hay[$clave]+x}" ] && [ -n "$api" ] || continue
    code="$(st_curl "$sk" -o "$tmp/st.plano" -w '%{http_code}' "$api/storage/v1/object/$(urlenc "$bucket/$nombre")")" || code="${code:-000}, cortado"
    if st_no_existe "$code" "$tmp/st.plano"; then
      log "$bucket/$nombre figura en la base y ya no está en Storage"; perdidos[$clave]=1
    elif [ "$code" != 200 ]; then
      log "no pude bajar $bucket/$nombre (HTTP $code)"
    elif [ -n "$tam" ] && [ "$(wc -c < "$tmp/st.plano" | tr -d ' ')" != "$tam" ]; then
      log "no pude bajar $bucket/$nombre entero (se esperaban $tam bytes)"
    elif cifrar < "$tmp/st.plano" > "$tmp/st/$clave.enc"; then
      STORAGE_BAJADOS=$((STORAGE_BAJADOS + 1)); lote=$((lote + 1))
    else
      log "no pude cifrar $bucket/$nombre"; rm -f "$tmp/st/$clave.enc"
    fi
    rm -f "$tmp/st.plano"
    # Se sube de a tandas para no juntar todo el Storage en el disco del servidor.
    if [ "$lote" -ge 100 ]; then rclone move "$tmp/st" "$remoto/storage" || log "falló la subida de una tanda"; lote=0; fi
  done 3< "$tmp/st.lista"
  if [ "$lote" -gt 0 ]; then rclone move "$tmp/st" "$remoto/storage" || log "falló la subida de una tanda"; fi

  # El índice solo nombra lo que de verdad quedó en el remoto.
  st_claves_remotas "$tmp/st.hay" || return 1
  hay=()
  while IFS= read -r clave; do hay[$clave]=1; done < "$tmp/st.hay"
  {
    printf '{"version": 1, "buckets": %s, "objetos": [\n' "$buckets"
    while IFS="$SEP" read -r clave bucket nombre tipo tam json <&3; do
      STORAGE_TOTAL=$((STORAGE_TOTAL + 1))
      if [ -z "${hay[$clave]+x}" ] && [ -n "${perdidos[$clave]+x}" ]; then continue; fi
      if [ -z "${hay[$clave]+x}" ]; then STORAGE_FALLADOS=$((STORAGE_FALLADOS + 1)); continue; fi
      printf '%s%s' "$coma" "$json"; coma=$',\n'
    done 3< "$tmp/st.lista"
    printf '\n]}\n'
  } > "$tmp/st.json"
  if [ "$raros" != 0 ]; then
    log "$raros archivo(s) tienen caracteres de control en el nombre y no se copian"
    STORAGE_FALLADOS=$((STORAGE_FALLADOS + raros)); STORAGE_TOTAL=$((STORAGE_TOTAL + raros))
  fi
  cifrar < "$tmp/st.json" > "$tmp/storage-$sello.json.enc" || return 1
  rclone copyto "$tmp/storage-$sello.json.enc" "$remoto/storage-$sello.json.enc" --checksum || return 1

  [ "${#perdidos[@]}" -gt 0 ] || return 0
  : > "$tmp/st.avisados"
  if grep -qx 'archivos-perdidos.txt' "$tmp/st.hay.todo"; then
    rclone copyto "$remoto/archivos-perdidos.txt" "$tmp/st.avisados" < /dev/null || return 1
  fi
  while IFS= read -r clave; do [ -z "$clave" ] || avisados[$clave]=1; done < "$tmp/st.avisados"
  for clave in "${!perdidos[@]}"; do
    [ -z "${avisados[$clave]+x}" ] || continue
    STORAGE_PERDIDOS_NUEVOS=$((STORAGE_PERDIDOS_NUEVOS + 1)); printf '%s\n' "$clave" >> "$tmp/st.avisados"
  done
  [ "$STORAGE_PERDIDOS_NUEVOS" = 0 ] || rclone copyto "$tmp/st.avisados" "$remoto/archivos-perdidos.txt" --checksum || return 1
}

# Borra los archivos que ningún índice conservado nombra. Si un índice no se puede leer
# entero, no borra ninguno y devuelve 1.
storage_limpiar() { # TMP
  local tmp="$1" remoto="${BACKUP_REMOTE%/}" i c
  local -A vivas=()
  local indices=0
  rclone lsf -R --files-only "$remoto" > "$tmp/st.todo" || return 1
  while IFS= read -r i <&3; do
    rclone copyto "$remoto/$i" "$tmp/st.indice.enc" < /dev/null || return 1
    descifrar < "$tmp/st.indice.enc" > "$tmp/st.indice" 2>/dev/null || return 1
    [ "$(tail -n 1 "$tmp/st.indice")" = ']}' ] || return 1
    while IFS= read -r c; do vivas[$c]=1; done < <(grep -o '"clave": "[0-9a-f]\{64\}"' "$tmp/st.indice" | cut -d'"' -f4)
    indices=$((indices + 1))
  done 3< <(grep -E '^storage-[0-9]{8}T[0-9]{6}Z\.json\.enc$' "$tmp/st.todo")
  [ "$indices" -gt 0 ] || return 0
  while IFS= read -r c <&3; do
    [ -n "${vivas[$c]+x}" ] || rclone deletefile "$remoto/storage/$c.enc" < /dev/null || log "no pude borrar storage/$c.enc"
  done 3< <(sed -n 's|^storage/\([0-9a-f]\{64\}\)\.enc$|\1|p' "$tmp/st.todo")
}

# Nunca se sube al proyecto en uso. PRUEBA_STORAGE_LOCAL=1 es solo para el ensayo en CI,
# y aun así vale únicamente contra un Supabase de la misma máquina.
storage_destino_en_uso() { # URL CLAVE
  local destino="${1%/}" u ref
  destino="${destino,,}"
  if [ "${PRUEBA_STORAGE_LOCAL:-0}" = 1 ] && [[ "$destino" =~ ^http://(127\.0\.0\.1|localhost)(:[0-9]+)?$ ]]; then return 1; fi
  for u in "${NEXT_PUBLIC_SUPABASE_URL:-}" "${SUPABASE_URL:-}"; do
    u="${u%/}"; [ -n "$u" ] && [ "$destino" = "${u,,}" ] && return 0
  done
  [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ] && [ "$2" = "$SUPABASE_SERVICE_ROLE_KEY" ] && return 0
  case "$destino" in
    https://*.supabase.co) ref="${destino#https://}"; ref="${ref%%.*}"; case "$(url_base)" in *"$ref"*) return 0 ;; esac ;;
  esac
  return 1
}

# Crea los buckets que falten y sube los archivos del índice $TMP/indice.json.
# psql (del destino) solo lee el JSON; $TMP tiene que estar montado en /w.
storage_restaurar() { # URL_DB TMP
  local db="$1" tmp="$2" remoto="${BACKUP_REMOTE%/}" api="${RESTORE_SUPABASE_URL%/}" sk="$RESTORE_SERVICE_KEY"
  local id json clave bucket nombre tipo code
  STORAGE_SUBIDOS=0; STORAGE_FALLADOS=0
  printf '%s\n' '\set doc `cat /w/indice.json`' \
    "select concat_ws(chr(31), b->>'id', jsonb_strip_nulls(b)::text) from jsonb_array_elements((:'doc')::jsonb->'buckets') b;" |
    pg_tool psql "$db" -v ON_ERROR_STOP=1 -tAq > "$tmp/st.buckets" || return 1
  printf '%s\n' '\set doc `cat /w/indice.json`' \
    "select concat_ws(chr(31), o->>'clave', o->>'bucket', o->>'nombre', o->>'tipo') from jsonb_array_elements((:'doc')::jsonb->'objetos') o;" |
    pg_tool psql "$db" -v ON_ERROR_STOP=1 -tAq > "$tmp/st.lista" || return 1

  while IFS="$SEP" read -r id json <&3; do
    code="$(st_curl "$sk" -o /dev/null -w '%{http_code}' "$api/storage/v1/bucket/$(urlenc "$id")")" || code=000
    [ "$code" = 200 ] && continue
    code="$(st_curl "$sk" -o "$tmp/st.resp" -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-raw "$json" "$api/storage/v1/bucket")" || code=000
    case "$code" in 2*) log "bucket creado: $id" ;; *) log "no pude crear el bucket $id (HTTP $code): $(head -c 200 "$tmp/st.resp" 2>/dev/null)" ;; esac
  done 3< "$tmp/st.buckets"

  while IFS="$SEP" read -r clave bucket nombre tipo <&3; do
    if ! rclone copyto "$remoto/storage/$clave.enc" "$tmp/st.enc" < /dev/null || ! descifrar < "$tmp/st.enc" > "$tmp/st.plano"; then
      log "no pude traer $bucket/$nombre de la copia"; STORAGE_FALLADOS=$((STORAGE_FALLADOS + 1)); continue
    fi
    code="$(st_curl "$sk" -o "$tmp/st.resp" -w '%{http_code}' -X POST -H "Content-Type: $tipo" -H 'x-upsert: true' -T "$tmp/st.plano" "$api/storage/v1/object/$(urlenc "$bucket/$nombre")")" || code=000
    case "$code" in
      2*) STORAGE_SUBIDOS=$((STORAGE_SUBIDOS + 1)) ;;
      *) log "no pude subir $bucket/$nombre (HTTP $code): $(head -c 200 "$tmp/st.resp" 2>/dev/null)"; STORAGE_FALLADOS=$((STORAGE_FALLADOS + 1)) ;;
    esac
    rm -f "$tmp/st.enc" "$tmp/st.plano"
  done 3< "$tmp/st.lista"
}
