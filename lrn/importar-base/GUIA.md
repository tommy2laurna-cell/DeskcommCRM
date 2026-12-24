# Pasar un CRM Base a su CRM Conectado (lo hace LRN)

Se corre desde la carpeta del repo, con Node 22.13 o más y `pnpm install` hecho. Campo por campo: [MAPEO.md](MAPEO.md).

## Antes

1. **Copia del Base:** en el CRM Base, Configuración → Copias → hacer una copia. Usá ese archivo, nunca el que está en uso. Pedí también su `marca.json` y el logo (en la misma carpeta).
2. **Copia del Conectado:** `bash hostgator-setup-kit/backup.sh` en el servidor.
3. **Organización destino:** ya creada. Anotá su slug.
4. **Apagá** en esa organización: automatizaciones, flujos de seguimiento y campañas sin terminar. El ensayo te lista lo que falte.
5. **Variables** (en el archivo de entorno local del repo, nunca en el chat ni en git): `SUPABASE_DB_URL`; para el logo, además `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.

## Ensayo (no escribe nada)

```bash
npx tsx lrn/scripts/importar-base.ts /ruta/copia.sqlite --org slug-del-cliente --marca /ruta/marca.json --salida /ruta/fuera-del-repo
```

Resultado esperado: `# Importación del CRM Base — ENSAYO (no se escribió nada)`, una tabla por entidad donde **En el Base = Se importarían + Ya existentes + Rechazados**, y la lista de rechazados con motivo. Si aparece «OJO», apagá eso. Revisá los rechazados con el cliente.

## Importar

El mismo comando más `--aplicar`:

```bash
npx tsx lrn/scripts/importar-base.ts /ruta/copia.sqlite --org slug-del-cliente --marca /ruta/marca.json --salida /ruta/fuera-del-repo --aplicar
```

Resultado esperado: `— REAL`, con los mismos números que el ensayo. Si termina con `✗`, no se escribió nada: corregí y repetí.
Repetirlo es seguro: todo pasa a «Ya existentes».

`--salida` deja `informe-*.md` y `no-importado-*.json`. Tienen datos del cliente: entregáselos y no los subas a git.

## Comprobar

Entrá a la organización y mirá: cantidad de contactos, un contacto con notas, los embudos, tareas, agenda, respuestas rápidas, nombre, color y logo. Después volvé a prender lo que apagaste.

## Vuelta atrás

Solo **antes** de que el cliente use lo importado:

```bash
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v org=slug-del-cliente -f lrn/importar-base/deshacer.sql
```

Resultado esperado: una línea `DELETE n` por paso y `COMMIT`. Quedan los contactos que ya existían; las respuestas rápidas y la marca se ajustan desde las pantallas.

Si el cliente ya trabajó encima, no lo corras: se decide caso por caso. Ojo: `restore.sh` sobre una base con datos no borra lo que se agregó después de la copia, así que no sirve para deshacer una importación.

## Probar sin un cliente

```bash
npx tsx lrn/scripts/fixture-base.ts /tmp/base-ficticia.sqlite
npx tsx lrn/scripts/importar-base.ts /tmp/base-ficticia.sqlite --org slug-de-prueba
```
