# Demo local del CRM Conectado (Supabase falso + capturas)

Levanta la app **real** (Next.js, `next dev`) en `127.0.0.1:3100` contra un **Supabase falso** que corre en memoria en
`127.0.0.1:54321`, con tres negocios inventados, y saca capturas de cada pantalla del menú con Playwright.

> ## ⚠️ Esto NO prueba RLS ni la base real
>
> El «Supabase» de acá es un Node de ~600 líneas que imita lo que la app consume de PostgREST y GoTrue. **No es Postgres.**
> Por eso **no sirve para demostrar nada de seguridad ni de datos reales**:
>
> - **No hay RLS.** El único aislamiento es de juguete: las consultas con la clave de usuario se filtran por la organización activa
>   (`organization_id = eq.<activa>`); las del service role ven todo. Una política RLS rota acá no se vería.
> - No corren triggers, constraints, CHECK, defaults de columnas, funciones SQL ni migraciones. Las columnas y FK se leen de
>   `supabase/baseline.sql` + `supabase/migrations/*.sql` solo para resolver embeds; los datos de `datos.mjs` pueden no cumplir el esquema real.
> - Las RPC (`/rest/v1/rpc/*`) son **stubs hechos a mano** (`rpcs()` en `datos.mjs`): devuelven lo justo para que se dibuje la pantalla.
> - Lo que la app hace con `pg` directo (`SUPABASE_DB_URL`) **no existe** acá (p. ej. el borrador de respuesta de la IA devuelve 500).
> - Sin Realtime, sin Storage, sin llamadas a WhatsApp/Meta/IA/Google: nada sale de la máquina. La sesión es una cookie con un JWT ficticio.
> - Los datos son inventados (nombres, teléfonos `+54 9 11 5550 xxxx`, mails `@ejemplo.test`). No hay datos de clientes ni de la cartera.

## Comando único

Desde la raíz del repo (una sola vez, si no están instaladas las dependencias):

```
npx -y pnpm@9.15.9 install --frozen-lockfile
```

Después:

```
node scripts/lrn/demo/capturas.mjs
```

Hace, en este orden: levanta el Supabase falso → levanta `next dev` → abre Chromium (el `chromium_headless_shell-*` más nuevo que haya en
`~/AppData/Local/ms-playwright`, no descarga nada) → entra con una sesión ficticia → captura → **apaga todo** (el Chromium, `next dev` y el falso).

Salida por defecto: `~/OneDrive/Escritorio/_turno-noche/capturas/antes/conectado/<pantalla>-<oscuro|claro>-<1440|390>.png`.
El informe por captura (HTTP, ruta final, título, pantalla de error, avisos de desarrollo) queda en `%TEMP%\demo-conectado\informe.json`;
los logs, en `%TEMP%\demo-conectado\{supabase-falso.log,next-dev.log}`.

Qué captura: cada destino de `lib/navigation/catalogo.ts` (los `href` del catálogo + los hubs de grupo), más cinco pantallas de detalle
(`extra-*`: tablero del embudo, conversación del inbox, ficha de contacto, ficha de lead, ficha de agente), en 1440×900 y 390×844, tema
oscuro y claro. El tema se fija con `localStorage["deskcomm-theme"]`.

### Opciones

| Opción | Efecto |
|---|---|
| `--salida <carpeta>` | Dónde guardar los PNG. |
| `--orgs nautica,estetica,ferreteria` | Negocios a capturar (por defecto solo `nautica`). Con más de uno, el archivo lleva el slug del negocio delante. |
| `--tema <archivo.json>` | Pone ese tema (contrato de `TEMAS.md`) en `organizations.settings.branding.tema` de los negocios de prueba. |
| `--solo <texto>` | Solo las pantallas cuya ruta o nombre contenga el texto (ojo: en Git Bash no empieces con `/`, que lo convierte en ruta de Windows). |
| `--rapido` | Solo 1440 oscuro (para iterar). |
| `--sin-extras` | Sin las pantallas de detalle. |
| `--reusar` | Si ya hay un `next dev` en :3100, lo usa en vez de levantar otro. |
| `--mantener` | No apaga `next dev` al final (hay que matarlo a mano). |
| `--puerto-app`, `--puerto-db` | Cambian 3100 y 54321. |

## Tiempos y requisitos

- **Primera corrida en frío: lenta (≈ 1 h).** `next dev` compila cada ruta y cada `/api/v1/*` la primera vez que se visita (de 5 a 80 s por pantalla).
  Las corridas siguientes dentro de un mismo `next dev` (`--reusar`) tardan unos 6–15 s por captura.
- Hace falta Node 24, el `pnpm install` hecho y un Chromium de Playwright ya instalado. No usa Docker, WSL, Postgres ni la CLI de Supabase.
- El script le pasa a `next dev` un entorno **filtrado** (descarta todo lo que parezca clave, token, secreto o URL del entorno del sistema) y
  valores ficticios. No crea ni lee archivos `.env*`.
- Efecto colateral de Next 16: `next dev` reescribe una línea de `AGENTS.md` (`# This is NOT…` → `## This is NOT…`). Hacé `git checkout AGENTS.md` después.
  También crea `.next/` (ignorado por git).

## Archivos

- `capturas.mjs` — orquestador (procesos, sesión, capturas, informe).
- `servidor.mjs` — el Supabase falso: `/auth/v1/*` (user, token, admin/users, jwks), `/rest/v1/*` y `/rest/v1/rpc/*`. Solo stdlib, solo `127.0.0.1`.
  Endpoint de control: `POST /__demo/org {orgId}` (negocio activo) y `GET /__demo/resumen` (tablas/RPC que la app pidió y no existen).
- `motor.mjs` — mini PostgREST: select con columnas y embeds por FK (`!inner`, `!hint`, N:1, 1:N, N:M), filtros `eq/neq/gt/gte/lt/lte/like/ilike/in/is/not/or/and/cs/cd/ov`,
  orden, `limit/offset/Range`, `count=exact`, `HEAD`, `single`, insert/upsert/update/delete, y campos calculados (`comando_da_conversa`).
- `esquema.mjs` — lee columnas, tipos, PK, UNIQUE y FK del SQL del repo.
- `datos.mjs` — los 3 negocios (Náutica del Sur, Estética Brisa, Ferretería El Tornillo), el usuario `demo@ejemplo.test` y las RPC de lectura.
- `columnas.mjs` — ayuda: `node scripts/lrn/demo/columnas.mjs crm_leads contacts` muestra columnas y FK de una tabla.

## Si una pantalla sale vacía o rota

1. Mirá `GET http://127.0.0.1:54321/__demo/resumen` (con la demo corriendo) o `%TEMP%\demo-conectado\resumen-db.json`: lista tablas y RPC que la app pidió y no están.
2. Mirá `next-dev.log`. Un `rpc/...` faltante responde 404 y la ruta `/api` que lo llama suele devolver 500: agregá un stub en `rpcs()` de `datos.mjs`.
3. Una tabla sin filas devuelve `[]`: agregá filas en `construir()` de `datos.mjs` (las columnas que falten salen como `null`).
