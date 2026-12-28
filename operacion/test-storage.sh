#!/usr/bin/env bash
# Archivos de Storage en la copia, sin infraestructura: docker (psql), curl y rclone son de
# mentira; openssl, backup.sh y restaurar.sh son los de verdad. Datos ficticios.
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
export W; mkdir -p "$W/bin" "$W/origen" "$W/subido" "$W/remoto"
ok() { echo "ok: $*"; }
falla() { echo "FALLA: $*"; tail -n 30 "$W/salida" 2>/dev/null; exit 1; }
id_de() { printf '%s' "$1" | sha256sum | cut -c1-64; }

cat > "$W/bin/rclone" <<'FAKE'
#!/usr/bin/env bash
set -eu
case "$1" in
  lsf) shift
    if [ "$1" = -R ]; then (cd "$3" && find . -type f | sed 's|^\./||' | sort); else ls -1p "$1"; fi ;;
  copyto) mkdir -p "$(dirname "$3")"; cp "$2" "$3" ;;
  move) mkdir -p "$3"; [ -z "$(ls -A "$2")" ] || mv "$2"/* "$3"/ ;;
  deletefile) rm "$2" ;;
esac
FAKE

# "docker run ... <imagen> psql|pg_dump|pg_restore": la base de mentira es $W/objetos (bucket|nombre|tipo|version).
cat > "$W/bin/docker" <<'FAKE'
#!/usr/bin/env bash
set -eu
[ "$1" = volume ] && exit 0
montado=''
while [ $# -gt 0 ]; do
  case "$1" in *:/w:ro) montado="${1%:/w:ro}" ;; postgres:*) shift; break ;; esac
  shift
done
herramienta="$1"; shift
case "$herramienta" in
  pg_dump) echo volcado ;;
  pg_restore) case " $* " in *" -l "*) echo "1; TABLE x" ;; *" --list "*|*" --data-only "*) cat >/dev/null ;; esac ;;
  psql)
    sql="${*: -1}"
    case "$sql" in
      *'from storage.objects where bucket_id || name ~'*) echo 0 ;;
      *'from storage.objects'*)
        while IFS='|' read -r b n t v; do
          [ -f "$W/origen/$(printf '%s' "$b/$n" | sha256sum | cut -c1-64)" ] || continue
          k="$(printf '%s\n%s\n%s' "$b" "$n" "$v" | sha256sum | cut -c1-64)"
          tam="$(wc -c < "$W/origen/$(printf '%s' "$b/$n" | sha256sum | cut -c1-64)" | tr -d ' ')"
          printf '%s\037%s\037%s\037%s\037%s\037{"clave": "%s", "bucket": "%s", "nombre": "%s", "tipo": "%s"}\n' "$k" "$b" "$n" "$t" "$tam" "$k" "$b" "$n" "$t"
        done < "$W/objetos" ;;
      *'from storage.buckets'*) echo '[{"id": "whatsapp-media", "public": false}, {"id": "conocimiento", "public": false}, {"id": "brand-logos", "public": true}]' ;;
      *count*) echo 0 ;;
      -tAq) # guion por la entrada: lee el índice montado en /w
        guion="$(cat)"; clave=objetos; case "$guion" in *"->'buckets'"*) clave=buckets ;; esac
        node -e 'const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]];for(const o of x)console.log(process.argv[2]==="buckets"?o.id+"\x1f"+JSON.stringify(o):[o.clave,o.bucket,o.nombre,o.tipo].join("\x1f"))' "$montado/indice.json" "$clave" ;;
    esac ;;
esac
FAKE

cat > "$W/bin/curl" <<'FAKE'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$W/curl.argv"
cfg="$(cat)"; case "$cfg" in *'Bearer '*) ;; *) echo "sin clave" >&2; exit 2 ;; esac
out=/dev/null; subir=''; metodo=GET; url=''
while [ $# -gt 0 ]; do
  case "$1" in -o) out="$2"; shift ;; -T) subir="$2"; shift ;; -X) metodo="$2"; shift ;; http*) url="$1" ;; esac
  shift
done
ruta="${url#*/storage/v1/}"; ruta="$(printf '%b' "${ruta//%/\\x}")"
f="$(printf '%s' "${ruta#object/}" | sha256sum | cut -c1-64)"
case "$metodo $ruta" in
  'GET bucket/'*) printf 404 ;;
  'POST bucket') printf 200 ;;
  'GET object/'*) if [ -f "$W/origen/$f" ] && [ ! -f "$W/origen/$f.roto" ] && [ ! -f "$W/origen/$f.perdido" ]; then cp "$W/origen/$f" "$out"; printf 200
    elif [ -f "$W/origen/$f.perdido" ]; then printf '{"statusCode":"404","error":"not_found","message":"Object not found"}' > "$out"; printf 400
    else printf 500; fi ;;
  'POST object/'*) cp "$subir" "$W/subido/$f"; printf 200 ;;
esac
FAKE
chmod +x "$W/bin/"*
export PATH="$W/bin:$PATH"

# Tres archivos en tres buckets; uno con nombre raro.
RARO='org 1/año ñandú #1 ¿qué? +&(final).pdf'
printf 'whatsapp-media|org1/conv/a.jpg|image/jpeg|1\nconocimiento|%s|application/pdf|1\nbrand-logos|logo.png|image/png|1\n' "$RARO" > "$W/objetos"
printf 'foto ficticia' > "$W/origen/$(id_de 'whatsapp-media/org1/conv/a.jpg')"
printf 'documento ficticio' > "$W/origen/$(id_de "conocimiento/$RARO")"
printf 'logo ficticio' > "$W/origen/$(id_de 'brand-logos/logo.png')"

export ENV_FILE=/dev/null OPERACION_MAIL_DRYRUN="$W/mails" ALERTA_EMAIL=alguien@ci.test CLIENTE_NOMBRE="Cliente de Prueba"
export BACKUP_PASSPHRASE=frase-ficticia BACKUP_REMOTE="$W/remoto" SUPABASE_DB_URL=postgresql://origen/x
export NEXT_PUBLIC_SUPABASE_URL=http://origen.invalid SUPABASE_SERVICE_ROLE_KEY=CLAVE-FICTICIA-ORIGEN PG_IMAGE=postgres:17-alpine

copiar() { sleep 1; bash "$D/backup.sh" > "$W/salida" 2>&1; }
archivos() { find "$W/remoto/storage" -type f 2>/dev/null | wc -l | tr -d ' '; }

copiar || falla "la primera copia"
grep -q 'storage_archivos=3 storage_bajados=3 ' "$W/salida" || falla "la primera copia debía bajar 3"
[ "$(archivos)" = 3 ] || falla "debía haber 3 archivos en el remoto"
! grep -rqa 'ficticio\|ficticia' "$W/remoto/storage" || falla "los archivos quedaron sin cifrar"
grep -q '%C3%B1and%C3%BA%20%231%20%C2%BFqu%C3%A9%3F' "$W/curl.argv" || falla "el nombre raro no viajó codificado"
ok "primera copia: 3 archivos cifrados, nombre raro incluido"

copiar || falla "la segunda copia"
grep -q 'storage_archivos=3 storage_bajados=0 ' "$W/salida" || falla "la segunda copia debía bajar 0"
ok "segunda copia: baja 0"

rm "$W/origen/$(id_de 'brand-logos/logo.png')"
RETENER_DIARIOS=1 RETENER_SEMANALES=0 copiar || falla "la copia con retención"
[ "$(ls "$W/remoto" | grep -c '^storage-')" = 1 ] || falla "la retención no borró los índices viejos"
[ "$(archivos)" = 2 ] || falla "la retención debía borrar el archivo que ningún índice nombra"
ok "retención: borra índices y después los archivos sin índice"

huerfano="$W/remoto/storage/$(id_de huerfano).enc"; echo x > "$huerfano"
echo basura > "$W/remoto/storage-20990101T000000Z.json.enc"
rc=0; copiar || rc=$?
[ "$rc" != 0 ] && [ -f "$huerfano" ] || falla "con un índice ilegible no se borra ningún archivo"
grep -q 'Backup FALLÓ' "$W/mails" || falla "no avisó por mail"
rm "$W/remoto/storage-20990101T000000Z.json.enc" "$huerfano"
ok "índice ilegible: no borra nada y avisa"

sed -i 's/^\(whatsapp-media|.*|\)1$/\12/' "$W/objetos"
touch "$W/origen/$(id_de 'whatsapp-media/org1/conv/a.jpg').roto"; : > "$W/mails"
antes="$(ls "$W/remoto" | grep -c '^db-')"
rc=0; copiar || rc=$?
[ "$rc" != 0 ] || falla "un archivo que falla tiene que salir con error"
[ "$(ls "$W/remoto" | grep -c '^db-')" -ge "$antes" ] && grep -q '1 archivo(s) de Storage' "$W/mails" || falla "debía subir la base y avisar cuántos faltan"
ok "un archivo que falla: la base queda subida, avisa y sale con error"
rm "$W/origen/"*.roto
printf 'logo ficticio' > "$W/origen/$(id_de 'brand-logos/logo.png')"
copiar || falla "la copia después de la falla"

sed -i 's/^\(whatsapp-media|.*|\)[0-9]*$/\13/' "$W/objetos"
touch "$W/origen/$(id_de 'whatsapp-media/org1/conv/a.jpg').perdido"; : > "$W/mails"
rc=0; copiar || rc=$?
[ "$rc" != 0 ] && grep -q '1 archivo(s) figuran en la base y ya no están' "$W/mails" || falla "un archivo que ya no existe se avisa la primera vez"
: > "$W/mails"
copiar || falla "un archivo perdido ya avisado no debe frenar la copia"
[ ! -s "$W/mails" ] || falla "volvió a avisar por el mismo archivo perdido"
rm "$W/origen/"*.perdido
copiar || falla "la copia después de que el archivo volvió"
ok "un archivo que ya no existe se avisa una sola vez"

restaurar() { RESTORE_DB_URL=postgresql://destino/x RESTORE_APPLY_BASELINE=0 bash "$D/restaurar.sh" latest > "$W/salida" 2>&1; }
rc=0; restaurar || rc=$?
[ "$rc" = 3 ] && grep -q '^restauracion_sin_archivos ' "$W/salida" || falla "sin variables de Storage debía restaurar la base y salir con 3 (salió $rc)"
grep -q 'FALTAN los archivos' "$W/salida" || falla "debía avisar que faltan los archivos"
[ -z "$(ls -A "$W/subido")" ] || falla "sin variables no se sube nada"
ok "restaurar sin variables: base sí, archivos no, y lo dice"

for par in "http://ORIGEN.invalid/ otra-clave" "http://otro.invalid CLAVE-FICTICIA-ORIGEN"; do
  rc=0; PRUEBA_STORAGE_LOCAL=1 RESTORE_SUPABASE_URL="${par% *}" RESTORE_SERVICE_KEY="${par#* }" restaurar || rc=$?
  [ "$rc" != 0 ] && [ -z "$(ls -A "$W/subido")" ] || falla "subió al proyecto en uso ($par)"
done
ok "restaurar: nunca sube al proyecto en uso"

RESTORE_SUPABASE_URL=http://destino.invalid RESTORE_SERVICE_KEY=CLAVE-FICTICIA-DESTINO restaurar || falla "restaurar los archivos"
grep -q 'storage_subidos=3 ' "$W/salida" || falla "debía subir 3"
for o in 'whatsapp-media/org1/conv/a.jpg' "conocimiento/$RARO" 'brand-logos/logo.png'; do
  cmp -s "$W/origen/$(id_de "$o")" "$W/subido/$(id_de "$o")" || falla "no volvió igual: $o"
done
ok "restaurar: los 3 archivos vuelven iguales"

rm "$W/remoto/"storage-*.json.enc
rc=0; RESTORE_SUPABASE_URL=http://destino.invalid RESTORE_SERVICE_KEY=CLAVE-FICTICIA-DESTINO restaurar || rc=$?
[ "$rc" = 3 ] && grep -q '^restauracion_sin_archivos ' "$W/salida" || falla "una copia vieja (sin índice) restaura la base y sale con 3 (salió $rc)"
grep -q 'no tiene archivos de Storage' "$W/salida" || falla "debía avisar que la copia no trae archivos"
ok "copia vieja sin índice: se restaura"

! grep -q 'CLAVE-FICTICIA' "$W/curl.argv" "$W/salida" "$W/mails" || falla "la clave apareció en argumentos o en la salida"
! grep -rqa 'CLAVE-FICTICIA' "$W/remoto" || falla "la clave quedó en el remoto"
ok "la clave no aparece en argumentos, salida ni remoto"
echo "storage ok"
