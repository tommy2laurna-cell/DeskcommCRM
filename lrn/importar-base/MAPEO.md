# Mapeo CRM Base → CRM Conectado

Scripts: `lrn/scripts/importar-base-plan.ts` (lee y planifica) y `lrn/scripts/importar-base.ts` (escribe).
Origen: copia `.sqlite` del Base con las migraciones 0001 a 0004. Destino: **una** organización.
Regla: nada se descarta en silencio. Lo que no tiene lugar sale en el informe con cantidad y motivo, y la fila en `no-importado-*.json`.

«No tiene lugar» = se informa con cantidad. «Interno» = dato calculado o de funcionamiento de la app de escritorio; no es del cliente.

| Base | Conectado |
|---|---|
| `embudo.id` | clave del conteo |
| `embudo.nombre`, `embudo.orden`, `embudo.activo` | `crm_pipelines` name (slug `base-<nombre>`), position, is_archived. `is_default` solo si la organización no tiene uno |
| `etapa.id`, `etapa.embudo_id`, `etapa.nombre`, `etapa.orden`, `etapa.color`, `etapa.activa` | `crm_stages` (pipeline_id, name, slug, position, color, is_archived) |
| `etapa.dias_estancada` | `expected_duration_hours` = días × 24 |
| `etapa.cierre` | `is_won` / `is_lost`. El Conectado admite una de cada una por embudo: la 2.ª se fusiona en la 1.ª y su nombre queda en `source_metadata.base_etapa` de cada oportunidad (sin oportunidades: se informa como rechazada) |
| `cuenta.id`, `cuenta.nombre`, `cuenta.cuit` | No hay cuentas: `contacts.custom_fields` (`cuenta`, `cuit`) y nota de cada contacto |
| `cuenta.telefono`, `cuenta.email`, `cuenta.notas`, `cuenta.extra`, `cuenta.borrada` | Nota de cada contacto de la cuenta. Cuenta sin contactos: no tiene lugar |
| `cuenta.creada`, `cuenta.actualizada` | No tiene lugar (no hay entidad cuenta) |
| `cuenta.busqueda`, `contacto.busqueda` | Interno (columna calculada) |
| `contacto.id` | `source = importar-base`, `source_metadata.id_externo = c<id>`; el `id` del contacto que se crea es fijo (UUID v5 de organización + `importar-base` + `c<id>`), así se reconoce aunque se anonimice |
| `contacto.cuenta_id` | Define qué datos de cuenta lleva |
| `contacto.nombre`, `contacto.telefono`, `contacto.email`, `contacto.creado` | `contacts` name, phone_number (E.164), email, created_at. Teléfono o email que no valen: a la nota |
| `contacto.nacimiento` | `contacts.birthdate` |
| `contacto.cumple` | Solo en bases de prueba viejas (MM-DD, sin año): nota |
| `contacto.origen` | `custom_fields.origen` y nota |
| `contacto.recomendado_por` | `contacts.referred_by_contact_id` (contacto que ya existía: nota) |
| `contacto.notas` | Nota del contacto (`lead_notes`) |
| `contacto.extra` | `contacts.custom_fields` y nota |
| `contacto.borrado` | No se importa. Excepción: borrado con oportunidades vivas, se importa (aviso) |
| `contacto.actualizado` | No tiene lugar |
| `oportunidad.id` | `crm_leads` (source, external_id `o<id>`) |
| `oportunidad.titulo`, `oportunidad.contacto_id`, `oportunidad.etapa_id` | title, contact_id, stage_id + pipeline_id; status según la etapa |
| `oportunidad.monto_centavos`, `oportunidad.moneda` | value_cents, currency (si no es ISO: `source_metadata.base_moneda`) |
| `oportunidad.motivo_perdida` | lost_reason (se agrega a los motivos del embudo) |
| `oportunidad.cerrada`, `oportunidad.creada`, `oportunidad.en_etapa_desde` | closed_at, created_at, stage_changed_at |
| `oportunidad.extra` | custom_fields |
| `oportunidad.actualizada` | `source_metadata.base_actualizada` |
| `oportunidad.borrada` | No se importa |
| `toque.id`, `toque.contacto_id`, `toque.oportunidad_id` | marca `t<id>`, contacto y negocio |
| `toque.tipo`, `toque.texto`, `toque.creado` | Todo menos tareas: `lead_notes` (memoria del contacto); con oportunidad, además `crm_lead_activities` (línea de tiempo) |
| `toque.vence`, `toque.hecho` | Tareas: `crm_tasks` due_date (zona de la organización) y status |
| `toque.hora`, `toque.duracion_min` | Turnos: `calendar_appointments` sin tipo de cita; hecho → completed, futuro → confirmed. Pasado sin marcar → tarea pendiente |
| `toque.avisado` | Interno (aviso de Windows ya mostrado) |
| `etiqueta.id`, `etiqueta.nombre` | `tags` de contacto y oportunidad (minúsculas, 40). Etiqueta sin uso: no tiene lugar |
| `etiqueta.tono` | No tiene lugar (color): aviso con cantidad de etiquetas |
| `contacto_etiqueta.contacto_id`, `contacto_etiqueta.etiqueta_id` | `contacts.tags` (contacto que ya existía: nota) |
| `oportunidad_etiqueta.oportunidad_id`, `oportunidad_etiqueta.etiqueta_id` | `crm_leads.tags` |
| `presupuesto.id`, `presupuesto.oportunidad_id`, `presupuesto.numero`, `presupuesto.emitido`, `presupuesto.vence`, `presupuesto.descuento_bp`, `presupuesto.notas`, `presupuesto.creado` | No hay presupuestos: nota de texto en el contacto, con el total |
| `presupuesto_item.id`, `presupuesto_item.presupuesto_id`, `presupuesto_item.orden`, `presupuesto_item.descripcion`, `presupuesto_item.cantidad_milesimas`, `presupuesto_item.precio_centavos` | Renglones de esa nota |
| `recibo.id`, `recibo.oportunidad_id`, `recibo.numero`, `recibo.fecha`, `recibo.concepto`, `recibo.monto_centavos`, `recibo.medio`, `recibo.creado` | No hay recibos: nota de texto en el contacto |
| `etapa_paso.oportunidad_id`, `etapa_paso.etapa_id`, `etapa_paso.desde` | `source_metadata.base_etapas`. No alimenta la conversión por etapa del tablero |
| `respuesta.id`, `respuesta.titulo`, `respuesta.texto` | `message_templates` (respuestas rápidas; `{nombre}` y `{turno}` funcionan igual) |
| `respuesta.orden` | No tiene lugar |
| `regla.id`, `regla.evento`, `regla.etapa_id`, `regla.texto`, `regla.dias`, `regla.activa` | No tiene lugar: se arma a mano como automatización |
| `lista.id`, `lista.sobre`, `lista.nombre`, `lista.filtros`, `lista.creada` | No tiene lugar (listas guardadas) |
| `ajuste.clave`, `ajuste.valor` | Solo `apariencia` → `organizations.settings.branding.tema`. El resto (contraseña, copias, avisos, link de reseña) no tiene lugar; en el informe sale solo la clave |

## Marca y tema (`--marca marca.json`)

Van a `organizations.settings.branding` de la organización destino (no a la marca de la instalación). Solo se llena lo vacío; `--pisar-marca` reemplaza.

| marca.json | Conectado |
|---|---|
| negocio | `app_name` |
| colores.acento | `accent_hex` (el acento del tema gana) |
| logo | bucket `brand-logos`, PNG/JPG hasta 512 KB (el logo del tema gana) |
| motivos_perdida | motivos de pérdida de los embudos importados |
| campos_extra.oportunidad | campos propios de los embudos nuevos |
| campos_extra.contacto / cuenta | No tiene lugar la definición; los valores sí se importan |
| palabras.oportunidad / contacto | vocabulario de los embudos nuevos |
| etapas, moneda, colores.primario, resto de palabras | No se usan: mandan los datos del `.sqlite` |

El logo de la pantalla de entrada es de la instalación: se carga a mano en el Conectado.

## Efectos secundarios: qué podría dispararse y cómo se evita

El importador escribe directo en la base, en una transacción: no pasa por los handlers de la app, así que no se emiten `contact.created` ni `lead.created`, y no salen webhooks ni automatizaciones por eventos.

| Camino | Cuándo | Cómo se evita |
|---|---|---|
| Triggers de Postgres sobre contactos, tareas, notas, embudos | al insertar | Ninguno manda ni encola (solo `updated_at` y guardas en UPDATE) |
| `trg_emit_event_on_lead_change` | al actualizar estado o dueño | Los INSERT no emiten |
| `trg_update_last_activity_at` (línea de tiempo) | al insertar historial | `last_activity_at` se restaura al final de la misma transacción |
| `fn_marcar_contato_como_cliente` (emite `contact.tag_added`) | al insertar un turno | Con la regla «cliente por la agenda» prendida y turnos en el Base: se niega a escribir |
| Automatizaciones (cumpleaños, recetas, por eventos, webhooks salientes) | crons `contact-birthdays`, `recetas`, `event-log-drain` | Con alguna prendida se niega a escribir |
| Flujos de seguimiento (silencio, cambio de etapa, falta) | `followup-flow-worker` | Con alguno activo se niega a escribir |
| Campañas | cron `campaigns` | Con una confirmada o enviando se niega a escribir |
| Recetas «sin novedad» y «dormido» al volver a prenderlas | cron `recetas` | `last_activity_at` queda vacío en lo importado |
| Pedido de reseña por ventas ganadas recientes | cron `review-requests` | Cada ganada nace con `review_requests.status = omitido` |
| Radar de riesgo: propuestas de retomar por oportunidades viejas | cron `risk-watcher` | Foto inicial en `crm_lead_risk_states`: no hay «cruce» nuevo |
| Recordatorios de turno | crons `agenda-reminder` y `recetas` | Turnos sin tipo de cita: ambos lo exigen |
| «Confirmá asistencia» por turnos pasados | `followup-flow-worker` | Lo pasado entra como `completed` o como tarea |
| Google Calendar | `agenda-google-push` | Turnos sin dueño: no se empujan |
| Foto de perfil pedida a WhatsApp para todos a la vez | cron `contact-avatars` | `avatar_updated_at` = hora de la importación |
| Tareas vencidas | — | Ningún cron las lee |
| Agente de IA | mensaje entrante (`job_queue`) | No se crean mensajes ni conversaciones; `ai_authorized_at` queda vacío |

Lo que sí va a pasar después, y es lo esperado:

- Las notas importadas son memoria del contacto: si el agente de IA está prendido y esa persona escribe, las puede usar.
- Una oportunidad importada que era reciente se enfría como cualquier otra y puede aparecer en el radar.
- Un turno futuro, cuando pase, va a pedir que confirmes asistencia.
- Al volver a prender una automatización de cumpleaños, saluda también a los importados.

## Límites

- **Un Base por organización.** Los ids `c`, `o`, `t` son los del archivo: dos Bases distintos en la misma organización se confunden.
- Una segunda copia más nueva suma lo nuevo; no actualiza lo ya importado ni borra lo borrado en el Base.
- Dos contactos del Base que comparten teléfono o mail entran como dos personas. El Conectado no admite el dato repetido: la segunda entra sin él y queda en su nota.
- Teléfonos sin código de país: se usa la regla del producto (10 dígitos con característica argentina o que empiezan con 0 → Argentina; 11 dígitos sin `+` → Brasil).
- El historial sin oportunidad queda en la memoria del contacto (panel de la conversación), no en la línea de tiempo de la ficha.
