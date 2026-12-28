// Datos FICTICIOS de la demo: 3 negocios inventados. Nada de esto existe: nombres, teléfonos (+54 9 11 5550 xxxx,
// rango de ficción) y mails (@ejemplo.test) son inventados. Todo vive en memoria del Supabase falso.
import { createHash } from "node:crypto";

export const uid = (...partes) => {
  const h = createHash("md5").update(partes.join(":")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export const USUARIO = { id: uid("usuario", "demo"), email: "demo@ejemplo.test", nombre: "Demo Operador" };

export const ORGS = [
  { id: uid("org", "nautica"), slug: "nautica-del-sur", nombre: "Náutica del Sur", rubro: "nautica" },
  { id: uid("org", "estetica"), slug: "estetica-brisa", nombre: "Estética Brisa", rubro: "estetica" },
  { id: uid("org", "ferreteria"), slug: "ferreteria-el-tornillo", nombre: "Ferretería El Tornillo", rubro: "ferreteria" },
];

const AHORA = Date.now();
const iso = (diasDesdeHoy, hora = 12, min = 0) => {
  const d = new Date(AHORA + diasDesdeHoy * 864e5);
  d.setUTCHours(hora + 3, min, 0, 0); // hora local Buenos Aires (UTC-3)
  return d.toISOString();
};
const haceMin = (m) => new Date(AHORA - m * 60000).toISOString();

// ---------------- contenido por rubro ----------------
const RUBROS = {
  nautica: {
    pipeline: "Venta de equipos y accesorios",
    etapas: ["Consulta", "Cotización enviada", "Visita al muelle", "Negociación", "Cerrado ganado", "Cerrado perdido"],
    tipos: [["Visita a la guardería náutica", 45], ["Entrega de equipo", 30]],
    productos: [
      ["NAU-001", "Ancla galvanizada 8 kg", "Cabos y fondeo", 8450000], ["NAU-002", "Chaleco salvavidas adulto", "Seguridad", 3290000],
      ["NAU-003", "Pintura antiincrustante 4 L", "Mantenimiento", 12800000], ["NAU-004", "Cabo de amarre 12 mm x 20 m", "Cabos y fondeo", 2150000],
      ["NAU-005", "Motor fuera de borda 15 HP", "Motores", 189000000], ["NAU-006", "Bocina de niebla a gas", "Seguridad", 1890000],
      ["NAU-007", "Defensa inflable 60 cm", "Accesorios", 2760000], ["NAU-008", "Batería marina 100 Ah", "Electricidad", 14500000],
    ],
    leads: ["Motor 15 HP para lancha", "Equipamiento de seguridad para velero", "Pintura y mantenimiento de casco", "Cabos y defensas para amarra", "Batería marina doble", "Ancla para fondeo en río", "Kit de chalecos para escuela de vela", "Bocina y señales"],
    saludo: ["Hola, ¿tienen motores fuera de borda de 15 HP?", "Buenas, necesito presupuesto de pintura antiincrustante", "Quería consultar por chalecos salvavidas para 6 personas"],
    respuesta: ["¡Hola! Sí, tenemos stock. ¿Para qué embarcación sería?", "Te paso el presupuesto en unos minutos, ¿lo querés con colocación?", "Perfecto, te espero en el local el sábado de 9 a 13."],
    plantillas: [["Saludo inicial", "¡Hola! Gracias por escribir a Náutica del Sur. ¿En qué te puedo ayudar?"], ["Horario del local", "Atendemos de lunes a sábado de 9 a 18 hs en el muelle norte."], ["Envío de cotización", "Te mando la cotización adjunta. Los precios son válidos por 7 días."], ["Retiro en el local", "Podés retirarlo en el local, presentando tu número de pedido."], ["Cierre amable", "¡Gracias por tu compra! Cualquier duda sobre el equipo, escribinos."]],
  },
  estetica: {
    pipeline: "Turnos y tratamientos",
    etapas: ["Consulta", "Turno agendado", "Primera sesión", "En tratamiento", "Fidelizada", "Perdida"],
    tipos: [["Limpieza facial profunda", 60], ["Depilación láser (zona chica)", 30]],
    productos: [
      ["EST-001", "Limpieza facial profunda", "Facial", 4800000], ["EST-002", "Depilación láser piernas completas", "Láser", 9500000],
      ["EST-003", "Masaje descontracturante 60'", "Corporal", 5200000], ["EST-004", "Peeling renovador", "Facial", 6300000],
      ["EST-005", "Pack 6 sesiones drenaje linfático", "Corporal", 24000000], ["EST-006", "Manicuría semipermanente", "Manos y pies", 2900000],
      ["EST-007", "Crema hidratante 50 ml", "Productos", 3150000], ["EST-008", "Diseño de cejas", "Facial", 2200000],
    ],
    leads: ["Pack de depilación láser", "Limpieza facial mensual", "Tratamiento anti-acné", "Drenaje linfático x6", "Peeling para evento", "Manicuría para casamiento", "Masajes mensuales", "Diseño de cejas y pestañas"],
    saludo: ["Hola! ¿Tienen turno para limpieza facial esta semana?", "Buenas tardes, quería info de la depilación láser", "Hola, ¿cuánto sale el pack de drenaje linfático?"],
    respuesta: ["¡Hola! Sí, tengo turnos el jueves a las 16 y el viernes a las 11. ¿Cuál te viene mejor?", "Claro, la primera sesión incluye una evaluación sin cargo.", "Te lo reservo. Recordá venir sin crema en la zona."],
    plantillas: [["Bienvenida", "¡Hola! Gracias por escribir a Estética Brisa. ¿Qué tratamiento te interesa?"], ["Recordatorio de turno", "Te recordamos tu turno de mañana. Si no podés venir, avisanos con 24 hs."], ["Cuidados posteriores", "Después de la sesión evitá el sol directo por 48 hs y usá protector."], ["Medios de pago", "Aceptamos efectivo, transferencia y todas las tarjetas."], ["Reseña", "¿Cómo te fue en tu turno? Tu opinión nos ayuda a mejorar."]],
  },
  ferreteria: {
    pipeline: "Pedidos y presupuestos",
    etapas: ["Pedido de presupuesto", "Presupuesto enviado", "Pendiente de pago", "Retiro / entrega", "Cerrado ganado", "Cerrado perdido"],
    tipos: [["Retiro en mostrador", 15], ["Visita para medición", 45]],
    productos: [
      ["FER-001", "Taladro percutor 650 W", "Herramientas eléctricas", 6890000], ["FER-002", "Juego de destornilladores x12", "Herramientas manuales", 1450000],
      ["FER-003", "Pintura látex interior 20 L", "Pinturas", 11900000], ["FER-004", "Caño de PVC 110 mm x 4 m", "Plomería", 1980000],
      ["FER-005", "Cable unipolar 2,5 mm x 100 m", "Electricidad", 7250000], ["FER-006", "Tornillos autoperforantes x500", "Bulonería", 890000],
      ["FER-007", "Amoladora angular 115 mm", "Herramientas eléctricas", 5400000], ["FER-008", "Cemento de albañilería 50 kg", "Construcción", 980000],
    ],
    leads: ["Materiales para ampliación de cocina", "Reposición de herramientas del taller", "Pintura para local comercial", "Instalación eléctrica de galpón", "Plomería baño completo", "Bulonería por mayor", "Amoladoras para cuadrilla", "Cemento y arena para obra"],
    saludo: ["Buen día, necesito presupuesto de materiales para una cocina", "Hola, ¿tienen taladro percutor en stock?", "Consulta: ¿hacen entrega de cemento a domicilio?"],
    respuesta: ["¡Buen día! Pasame la lista de materiales y te armo el presupuesto.", "Sí, quedan 3 unidades. ¿Querés que te lo separe?", "Sí, entregamos en la zona. El envío se coordina según el peso."],
    plantillas: [["Saludo", "¡Hola! Gracias por escribir a Ferretería El Tornillo. ¿Qué necesitás?"], ["Horarios", "Abrimos de lunes a viernes de 8 a 18 y sábados de 8 a 13."], ["Presupuesto enviado", "Te envío el presupuesto. Mantenemos precios por 5 días hábiles."], ["Retiro", "Tu pedido está listo para retirar en mostrador."], ["Envíos", "Hacemos entregas a domicilio con costo según zona y peso."]],
  },
};

const NOMBRES = [["Martina", "Quiroga"], ["Joaquín", "Sosa"], ["Lucía", "Benítez"], ["Facundo", "Ledesma"], ["Camila", "Arévalo"], ["Tomás", "Ibarra"], ["Valentina", "Cabrera"], ["Nicolás", "Paredes"], ["Agustina", "Molina"], ["Bruno", "Giménez"], ["Sofía", "Ferrero"], ["Matías", "Olivera"]];

function construir(org, idx) {
  const R = RUBROS[org.rubro];
  const t = {};
  const add = (tabla, fila) => (t[tabla] ??= []).push(fila);
  const id = (...p) => uid(org.slug, ...p);
  const O = org.id;

  // canal
  const canalId = id("canal", 1);
  add("channel_sessions", { id: canalId, organization_id: O, waha_session_name: `demo-${org.slug}`, engine: "NOWEB", status: "WORKING", phone_number: `+549115550${idx}001`, display_name: `${org.nombre} — WhatsApp`, provider: "waha", is_warmup_complete: true, consecutive_health_fails: 0, daily_message_limit: 500, metadata: {}, created_at: iso(-90), updated_at: iso(-1), last_health_check_at: haceMin(2), last_status_change_at: iso(-30) });

  // pipeline y etapas
  const pipe = id("pipeline", 1);
  add("crm_pipelines", { id: pipe, organization_id: O, name: R.pipeline, slug: "principal", description: null, is_default: true, is_archived: false, position: 0, vocabulary: {}, settings: {}, created_at: iso(-90), updated_at: iso(-90), is_client_pipeline: false });
  const colores = ["#64748b", "#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444"];
  const etapas = R.etapas.map((n, i) => ({ id: id("etapa", i), organization_id: O, pipeline_id: pipe, name: n, slug: n.toLowerCase().replace(/[^a-z]+/g, "-"), position: i, color: colores[i], is_won: i === 4, is_lost: i === 5, is_archived: false, expected_duration_hours: i < 4 ? 72 : null, created_at: iso(-90), updated_at: iso(-90), requires_human: false }));
  etapas.forEach((e) => add("crm_stages", e));

  // contactos
  const contactos = NOMBRES.map(([n, a], i) => {
    const nombre = `${n} ${a}`;
    return { id: id("contacto", i), organization_id: O, name: nombre, display_name: nombre, email: `${n}.${a}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") + "@ejemplo.test", phone_number: `+549115550${idx}${String(100 + i).padStart(3, "0")}`, is_blocked: false, is_anonymized: false, consent: { whatsapp: true }, tags: i % 3 === 0 ? ["cliente"] : i % 3 === 1 ? ["nuevo"] : [], source: i % 2 ? "whatsapp" : "manual", source_metadata: {}, created_at: iso(-60 + i * 4), updated_at: iso(-i), last_activity_at: haceMin(30 + i * 380), force_human: [2, 5, 7].includes(i), custom_fields: {}, locale: "es" };
  });
  contactos[3].referred_by_contact_id = contactos[0].id; contactos[4].referred_by_contact_id = contactos[0].id; contactos[6].referred_by_contact_id = contactos[1].id;
  contactos[9].last_activity_at = iso(-75); contactos[10].last_activity_at = iso(-110);
  contactos[5].birthdate = new Date(AHORA + 3 * 864e5).toISOString().replace(/^\d{4}/, "1990").slice(0, 10);
  contactos.forEach((c) => add("contacts", c));

  // leads
  const reparto = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 0, 1];
  R.leads.concat(R.leads.slice(0, 6).map((x) => x + " (2)")).forEach((titulo, i) => {
    const etapa = etapas[reparto[i % reparto.length]];
    add("crm_leads", { id: id("lead", i), organization_id: O, pipeline_id: pipe, stage_id: etapa.id, contact_id: contactos[i % contactos.length].id, title: titulo, description: null, status: etapa.is_won ? "won" : etapa.is_lost ? "lost" : "open", lost_reason: etapa.is_lost ? "Precio" : null, position_in_stage: i, value_cents: 4500000 + ((i * 7919) % 20) * 1100000, currency: "ARS", owner_user_id: USUARIO.id, assigned_at: iso(-10), last_activity_at: haceMin(60 + i * 700), expected_close_date: iso(3 + i, 12).slice(0, 10), closed_at: etapa.is_won || etapa.is_lost ? iso(-i) : null, source: i % 2 ? "whatsapp" : "manual", source_metadata: {}, custom_fields: {}, tags: [], created_at: iso(-30 + i * 2), updated_at: iso(-i), created_by_user_id: USUARIO.id, owner_kind: "user", stage_changed_at: iso(-i) });
  });

  // ventas cerradas de los últimos seis meses, con su paso por las etapas: es lo que dibujan Inicio, el resumen y el recorrido
  for (let i = 0; i < 26; i++) {
    const cierre = -((i * 13) % 170) - 1, entro = cierre - 6 - (i % 5) * 3, perdida = i % 4 === 3, llego = perdida ? i % 3 : 3;
    const lead = id("venta", i), destino = etapas[perdida ? 5 : 4];
    add("crm_leads", { id: lead, organization_id: O, pipeline_id: pipe, stage_id: destino.id, contact_id: contactos[i % contactos.length].id, title: `${R.leads[i % R.leads.length]} · ${i + 1}`, description: null, status: perdida ? "lost" : "won", lost_reason: perdida ? "Precio" : null, position_in_stage: 100 + i, value_cents: 9000000 + ((i * 7919) % 23) * 1700000, currency: "ARS", owner_user_id: USUARIO.id, assigned_at: iso(entro), last_activity_at: iso(cierre), expected_close_date: null, closed_at: iso(cierre), source: "whatsapp", source_metadata: {}, custom_fields: {}, tags: [], created_at: iso(entro), updated_at: iso(cierre), created_by_user_id: USUARIO.id, owner_kind: "user", stage_changed_at: iso(cierre) });
    const camino = [...etapas.slice(0, llego + 1), destino];
    camino.slice(1).forEach((e, k) => add("crm_lead_activities", { id: id("paso", i * 10 + k), organization_id: O, lead_id: lead, contact_id: contactos[i % contactos.length].id, source_module: "crm", type: "stage_changed", payload: { from_stage_id: camino[k].id, to_stage_id: e.id }, metadata: {}, performed_at: iso(entro + Math.round(((cierre - entro) * (k + 1)) / (camino.length - 1))), created_at: iso(cierre), performed_by_user_id: USUARIO.id, actor_kind: "user", actor_agent_id: null, reason: null, evidence: {} }));
  }

  // conversaciones + mensajes
  const estados = ["open", "open", "pending", "ai_handling", "open", "open", "open", "pending"];
  const sinDueno = new Set([2, 5, 7]);
  contactos.slice(0, 8).forEach((c, i) => {
    const conv = id("conv", i);
    const base = 60 + i * 190; // minutos desde ahora para el último mensaje
    const guion = [
      ["inbound", R.saludo[i % R.saludo.length]],
      ["outbound", R.respuesta[i % R.respuesta.length]],
      ["inbound", "Dale, perfecto. ¿Me confirmás el precio y la disponibilidad?"],
      ["outbound", "Claro, te lo confirmo ahora mismo. Un momento por favor."],
      ["inbound", i % 2 ? "Gracias, quedo atento 🙌" : "Ok, ¿puedo pasar hoy a la tarde?"],
    ];
    guion.forEach(([dir, body], j) => {
      const min = base + (guion.length - j) * 7;
      add("messages", { id: id("msg", i, j), organization_id: O, conversation_id: conv, channel_session_id: canalId, contact_id: c.id, external_id: `demo-${i}-${j}`, type: "text", direction: dir, status: dir === "inbound" ? "received" : "read", ack: 3, body, sent_via: dir === "inbound" ? null : j === 3 && i === 3 ? "ai" : "user", sent_by_user_id: dir === "outbound" ? USUARIO.id : null, sent_at: haceMin(min), delivered_at: haceMin(min), metadata: {}, created_at: haceMin(min), updated_at: haceMin(min) });
    });
    const ultimo = guion[guion.length - 1];
    add("conversations", { id: conv, organization_id: O, contact_id: c.id, channel_session_id: canalId, channel: "whatsapp", status: estados[i], status_changed_at: haceMin(base), assigned_to_user_id: sinDueno.has(i) ? null : USUARIO.id, assigned_at: haceMin(base + 30), last_inbound_at: haceMin(base), last_outbound_at: haceMin(base + 14), last_message_at: haceMin(base), last_message_preview: ultimo[1], unread_count_for_assignee: i % 3 === 0 ? 2 : 0, is_group: false, metadata: {}, created_at: haceMin(base + 400), updated_at: haceMin(base), tags: i === 0 ? ["urgente"] : i === 4 ? ["cliente"] : [], assignee_kind: i === 3 ? "ai" : "user", service_revision: 1, reply_context_revision: 1, sin_responder: ultimo[0] === "inbound" });
  });

  // tareas
  const tareas = [["Llamar para confirmar presupuesto", "high", "pending", 0], ["Enviar catálogo actualizado", "medium", "pending", 1], ["Seguimiento post-venta", "low", "pending", 3], ["Revisar stock antes de responder", "urgent", "in_progress", -1], ["Cobrar saldo pendiente", "high", "pending", -2], ["Confirmar visita del sábado", "medium", "done", -3], ["Actualizar lista de precios", "low", "pending", 7], ["Agendar demostración", "medium", "pending", 2]];
  tareas.forEach(([title, priority, status, d], i) => add("crm_tasks", { id: id("tarea", i), organization_id: O, title, description: null, due_date: iso(d, 15), priority, status, lead_id: id("lead", i), contact_id: contactos[i % contactos.length].id, assigned_to: USUARIO.id, created_by: USUARIO.id, created_at: iso(-8), updated_at: iso(-1) }));

  // agenda
  const tipos = R.tipos.map(([name, dur], i) => ({ id: id("tipo", i), organization_id: O, name, slug: name.toLowerCase().replace(/[^a-z]+/g, "-"), description: null, category: "general", duration_minutes: dur, buffer_before_minutes: 0, buffer_after_minutes: 10, minimum_notice_minutes: 60, slot_interval_minutes: 30, booking_window_days: 30, location_kind: "in_person", location_details: "En el local", requires_confirmation: false, is_active: true, reminder_enabled: true, reminder_minutes_before: 1440, position: i, default_owner_user_id: USUARIO.id, created_at: iso(-60), updated_at: iso(-60) }));
  tipos.forEach((x) => add("calendar_event_types", x));
  const citas = [[0, 10, 0, "confirmed"], [0, 15, 30, "pending"], [1, 11, 0, "confirmed"], [2, 16, 0, "pending"], [3, 9, 30, "confirmed"], [-1, 14, 0, "completed"], [-2, 12, 0, "no_show"], [5, 10, 0, "confirmed"]];
  citas.forEach(([d, h, m, status], i) => {
    const tp = tipos[i % tipos.length];
    const ini = iso(d, h, m);
    add("calendar_appointments", { id: id("cita", i), organization_id: O, event_type_id: tp.id, title: `${tp.name} — ${contactos[i].name}`, description: null, starts_at: ini, ends_at: new Date(Date.parse(ini) + tp.duration_minutes * 60000).toISOString(), time_zone: "America/Argentina/Buenos_Aires", status, owner_user_id: USUARIO.id, contact_id: contactos[i].id, conversation_id: id("conv", i), location_kind: "in_person", location_details: "En el local", created_by_kind: "user", created_by_user_id: USUARIO.id, source: "manual", revision: 1, created_at: iso(-3), updated_at: iso(-1) });
  });

  // productos, plantillas, listas, campañas
  R.productos.forEach(([codigo, nome, categoria, precio], i) => add("catalog_products", { id: id("prod", i), organization_id: O, codigo, nome, descricao: null, marca: null, categoria, preco_cents: precio, moeda: "ARS", custo_cents: Math.round(precio * 0.6), controla_estoque: true, quantidade: 3 + i * 4, ativo: true, origem: "manual", created_at: iso(-60), updated_at: iso(-5) }));
  R.plantillas.forEach(([title, body], i) => add("message_templates", { id: id("plantilla", i), organization_id: O, owner_user_id: i % 2 ? null : USUARIO.id, title, body, shortcut: `/${title.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "").slice(0, 8)}`, created_by_user_id: USUARIO.id, created_at: iso(-40), updated_at: iso(-10) }));
  const lista = id("lista", 1);
  add("smart_lists", { id: lista, organization_id: O, name: "Clientes recientes", filters: { tags: ["cliente"] }, created_by_user_id: USUARIO.id, created_at: iso(-20), updated_at: iso(-2) });
  add("smart_lists", { id: id("lista", 2), organization_id: O, name: "Contactos nuevos", filters: { tags: ["nuevo"] }, created_by_user_id: USUARIO.id, created_at: iso(-15), updated_at: iso(-2) });
  add("campaigns", { id: id("campana", 1), organization_id: O, name: "Novedades de fin de año", list_id: lista, channel_session_id: canalId, template_name: "novedades_fin_de_anio", template_language: "es", template_category: "MARKETING", template_values: {}, status: "borrador", total_recipients: 4, total_sent: 0, total_excluded: 0, total_error: 0, created_by_user_id: USUARIO.id, created_at: iso(-2), updated_at: iso(-2) });

  // agentes de IA
  const agente = id("agente", 1), version = id("agente-v", 1);
  add("ai_agents", { id: agente, organization_id: O, name: `Asistente de ${org.nombre}`, description: "Responde consultas frecuentes y pasa a una persona cuando hace falta.", is_active: true, is_default: true, model: "demo", system_prompt: "Sos el asistente del negocio. Respondé corto y amable.", config: {}, guardrails: {}, created_at: iso(-45), updated_at: iso(-3), created_by: USUARIO.id, published_version_id: version, priority: 0, kind: "mcp_agent", operation_mode: "live", operation_revision: 1 });
  add("ai_agent_versions", { id: version, organization_id: O, agent_id: agente, version_number: 1, system_prompt: "Sos el asistente del negocio. Respondé corto y amable.", provider: "anthropic", model: "modelo-demo", tool_ids: [], trigger_config: { events: ["message"], filters: { ignore_groups: true, ignore_self: true, keyword_regex: null, business_hours: null }, concurrency: "one_per_conversation" }, followup: { enabled: false, flow_pointer_ids: [] }, max_steps: 6, token_budget: 4000, cost_budget_cents: 50, history_message_window: 20, history_token_window: 4000, handoff_keywords: ["humano", "persona"], handoff_tool_enabled: true, status: "published", published_at: iso(-3), created_at: iso(-3), created_by: USUARIO.id });


  // disponibilidad del equipo
  add("attendant_availability", { id: id("disp", 1), organization_id: O, user_id: USUARIO.id, is_available: true, capacity: 5, schedule: { timezone: "America/Argentina/Buenos_Aires", windows: [1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, start: "09:00", end: d === 6 ? "13:00" : "18:00" })) }, last_heartbeat_at: haceMin(1), updated_at: haceMin(1) });

  // actividades del CRM
  const tiposAct = [["lead_created", "contact"], ["stage_changed", "user"], ["note", "user"], ["ai_turn", "ai"], ["appointment_scheduled", "user"], ["stage_changed", "system"], ["lead_edited", "user"], ["handoff_triggered", "ai"]];
  for (let i = 0; i < 24; i++) {
    const [type, actor] = tiposAct[i % tiposAct.length];
    add("crm_lead_activities", { id: id("act", i), organization_id: O, lead_id: id("lead", i % 8), contact_id: contactos[i % contactos.length].id, source_module: "crm", type, payload: type === "note" ? { text: "Cliente pidió que lo llamemos por la tarde." } : {}, metadata: {}, performed_at: haceMin(20 + i * 210), created_at: haceMin(20 + i * 210), performed_by_user_id: actor === "user" ? USUARIO.id : null, actor_kind: actor, actor_agent_id: actor === "ai" ? agente : null, reason: null, evidence: {} });
  }

  // corridas e invocaciones de IA (para Ejecuciones y Uso)
  for (let i = 0; i < 10; i++) {
    const ini = haceMin(15 + i * 480);
    add("ai_agent_runs", { id: id("run", i), organization_id: O, agent_id: agente, agent_version_id: version, conversation_id: id("conv", i % 8), contact_id: contactos[i % 8].id, channel_session_id: canalId, status: i === 4 ? "handoff" : i === 7 ? "failed" : "completed", error_code: i === 7 ? "provider_timeout" : null, tokens_in: 900 + i * 40, tokens_out: 180 + i * 9, cost_cents: 2.4 + i * 0.3, latency_ms: 1800 + i * 120, steps_count: 2 + (i % 3), tool_calls: [], is_dry_run: false, started_at: ini, completed_at: ini, created_at: ini });
    add("ai_invocations", { id: id("inv", i), organization_id: O, agent_id: agente, conversation_id: id("conv", i % 8), invocation_kind: "reply", model: "modelo-demo", prompt_tokens: 900 + i * 40, completion_tokens: 180 + i * 9, total_tokens: 1080 + i * 49, latency_ms: 1800 + i * 120, cost_cents: 2.4 + i * 0.3, finish_reason: "stop", citations: [], created_at: ini });
  }

  // clave de IA ficticia (sin secretos reales)
  const cred = id("cred", 1);
  const credBase = { id: cred, organization_id: O, provider: "anthropic", label: "Clave de la cuenta (demo)", api_key_last4: "demo", validated_at: iso(-10), validation_error: null, models_available: ["modelo-demo"], is_active: true, created_by: USUARIO.id, created_at: iso(-30), updated_at: iso(-10) };
  add("ai_provider_credentials", { ...credBase, api_key_encrypted: "", api_key_iv: "", api_key_tag: "" });
  add("ai_provider_credentials_safe", credBase);
  t.ai_agent_versions[0].credential_id = cred;

  // central de avisos y casos
  add("agent_inbox_items", { id: id("aviso", 1), organization_id: O, kind: "handoff_pending", severity: "warn", title: `${contactos[2].name} pidió hablar con una persona`, body: "La IA pasó la conversación: el cliente quiere confirmar precio y plazo.", ref_kind: "conversation", ref_id: id("conv", 2), status: "open", created_at: haceMin(95) });
  add("agent_inbox_items", { id: id("aviso", 2), organization_id: O, kind: "task_overdue", severity: "info", title: "Una tarea quedó vencida", body: "«Cobrar saldo pendiente» venció hace 2 días.", ref_kind: "task", ref_id: id("tarea", 4), status: "open", created_at: haceMin(600) });
  add("agent_cases", { id: id("caso", 1), organization_id: O, conversation_id: id("conv", 2), lead_id: id("lead", 2), agent_id: agente, status: "awaiting_human", title: "Cliente pide confirmar precio y plazo", summary: "Quiere saber disponibilidad y si puede retirar hoy.", blocker: "Falta confirmar stock con el depósito.", context_snapshot: {}, source: "agent", followup_attempts: 0, opened_at: haceMin(300), created_at: haceMin(300), updated_at: haceMin(120), kind: "question" });

  // conocimiento y memoria
  const fuente = id("fuente", 1);
  add("ai_knowledge_sources", { id: fuente, organization_id: O, agent_id: agente, source_type: "faq", source_metadata: {}, is_active: true, last_indexed_at: iso(-4), last_index_status: "ready", chunks_count: 12, created_at: iso(-20), updated_at: iso(-4), name: "Preguntas frecuentes", status: "ready", ingested_at: iso(-4) });
  t.ai_agent_versions[0].knowledge_source_ids = [fuente];
  add("org_memory_entries", { id: id("mem", 1), organization_id: O, title: "Horario de atención", body: "Atendemos de lunes a sábado. Los domingos solo por WhatsApp.", source: "manual", status: "published", created_by: USUARIO.id, created_at: iso(-12), updated_at: iso(-12) });
  add("org_memory_entries", { id: id("mem", 2), organization_id: O, title: "Medios de pago", body: "Efectivo, transferencia y tarjetas. Sin recargo en efectivo.", source: "manual", status: "published", created_by: USUARIO.id, created_at: iso(-11), updated_at: iso(-11) });

  // captación, webhooks, equipo, tokens, reseñas
  const hook = id("hook", 1);
  add("webhook_sources", { id: hook, organization_id: O, name: "Formulario de la web", path_token: `demo${idx}abcdef${idx}`, kind: "generic", default_pipeline_id: pipe, default_stage_id: etapas[0].id, field_map: {}, is_active: true, last_received_at: haceMin(300), created_by_user_id: USUARIO.id, created_at: iso(-30), updated_at: iso(-30) });
  add("capture_forms", { id: id("form", 1), organization_id: O, slug: `demo${idx}form0001`, kind: "form", name: "Pedí tu presupuesto", fields: [{ key: "name", label: "Nombre", required: true }, { key: "phone", label: "WhatsApp", required: true }], pipeline_id: pipe, stage_id: etapas[0].id, tags: ["web"], thanks_message: "¡Gracias! Te escribimos por WhatsApp.", consent_text: "Acepto que me contacten por WhatsApp.", webhook_source_id: hook, is_active: true, created_by_user_id: USUARIO.id, created_at: iso(-25), updated_at: iso(-25) });
  add("team_invites", { id: id("inv-eq", 1), organization_id: O, email: "nueva.persona@ejemplo.test", role: "agent", interface_settings: {}, invited_by: USUARIO.id, inviter_name: USUARIO.nombre, email_dispatched: true, created_at: iso(-2), last_sent_at: iso(-2), resend_count: 0, expires_at: iso(5), updated_at: iso(-2) });
  add("api_tokens", { id: id("tok", 1), organization_id: O, created_by: USUARIO.id, name: "Integración de la web", prefix: "dsk_demo", token_hash: "0".repeat(64), scopes: ["mcp:read"], last_used_at: haceMin(1500), expires_at: null, revoked_at: null, created_at: iso(-40), updated_at: iso(-40) });
  add("review_requests", { id: id("resena", 1), organization_id: O, lead_id: id("lead", 8), contact_id: contactos[8].id, due_at: iso(1), status: "pending", created_at: iso(-1) });

  // llamadas a modelos (Ejecuciones y Uso de IA) y auditoría
  for (let i = 0; i < 24; i++) {
    const f = haceMin(30 + i * 700);
    add("llm_calls", { id: id("llm", i), organization_id: O, contact_id: contactos[i % 8].id, purpose: i % 5 === 0 ? "comprension" : "atencion", provider: "demo", model: "modelo-demo", input_tokens: 900 + i * 31, output_tokens: 170 + i * 7, cache_read_tokens: 0, cache_write_tokens: 0, cost_cents: 2.1 + (i % 6) * 0.4, latency_ms: 1500 + (i % 7) * 230, created_at: f, status: i === 9 ? "error" : "ok", error_code: i === 9 ? "provider_timeout" : null, error_message: i === 9 ? "El proveedor tardó demasiado en responder." : null, http_status: i === 9 ? 504 : 200, origem_da_escolha: "padrao", agent_id: agente });
  }
  [["lead.created", "lead"], ["lead.stage_changed", "lead"], ["contact.updated", "contact"], ["api_token.created", "api_token"], ["agent.published", "ai_agent"], ["settings.updated", "organization"], ["team.invited", "team_invite"], ["lead.won", "lead"]].forEach(([action, resource_type], i) => add("api_audit_log", { id: id("aud", i), organization_id: O, actor_user_id: USUARIO.id, acting_as_platform_admin: false, actor_ip: "127.0.0.1", actor_user_agent: "Mozilla/5.0 (demo)", action, resource_type, resource_id: id("lead", i), request_id: `req-demo-${i}`, bypassed_rls: false, metadata: {}, created_at: haceMin(40 + i * 330) }));

  // memoria de la organización publicada
  add("org_memory_versions", { id: id("memv", 1), organization_id: O, version_number: 1, content: "Somos un negocio de barrio: tratamos de vos, respondemos corto y siempre ofrecemos pasar a una persona si el cliente lo pide. Horario: lunes a sábado.", created_by: USUARIO.id, created_at: iso(-12) });
  add("org_memory_pointers", { organization_id: O, version_id: id("memv", 1), updated_at: iso(-12) });

  return t;
}

export function crearDatos() {
  const db = {};
  db.organizations = ORGS.map((o) => ({ id: o.id, slug: o.slug, legal_name: o.nombre, display_name: o.nombre, status: "active", timezone: "America/Argentina/Buenos_Aires", locale: "es", settings: { meta_mes: { cents: 150000000, currency: "ARS" } }, onboarded_at: "2026-01-10T12:00:00Z", created_at: "2026-01-05T12:00:00Z", updated_at: "2026-01-05T12:00:00Z", currency: "ARS", rate_limit_rps: 10, ai_budget_cents: 5000, media_retention_days: 90, onboarding_state: {} }));
  db.user_organizations = ORGS.map((o) => ({ id: uid("uo", o.id), user_id: USUARIO.id, organization_id: o.id, role: "admin", accepted_at: "2026-01-05T12:00:00Z", revoked_at: null, interface_settings: {}, created_at: "2026-01-05T12:00:00Z" }));
  db.ai_provider_credentials_safe = [];
  db.calendar_selected_external_events = [];
  ORGS.forEach((o, i) => {
    for (const [tabla, filas] of Object.entries(construir(o, i + 1))) (db[tabla] ??= []).push(...filas);
  });
  return db;
}

// RPCs de lectura que usan las pantallas. Lo que no está acá responde 404 (y queda anotado en /__demo/resumen).
export const rpcs = (motor) => ({
  fn_support_context: () => null,
  fn_definir_marca_si_no_cambio: ({ p_org, p_marca }) => { const o = motor.db.organizations.find((x) => x.id === p_org); if (!o) return 0; o.settings = { ...o.settings, branding: p_marca }; return 1; },
  fn_is_platform_admin: () => false,
  fn_user_role_in_org: () => "admin",
  fn_agora: () => new Date().toISOString(),
  fn_user_org_ids: () => ORGS.map((o) => o.id),
  fn_vocabulario_de_tags: () => [
    { tag: "cliente", uso_em_contatos: 4, uso_em_leads: 3, uso_em_conversas: 2, em_regras: 1, cor: "#10b981", descricao: "Ya compró al menos una vez", no_vocabulario: true },
    { tag: "nuevo", uso_em_contatos: 4, uso_em_leads: 2, uso_em_conversas: 1, em_regras: 0, cor: "#3b82f6", descricao: "Primera consulta", no_vocabulario: true },
    { tag: "urgente", uso_em_contatos: 0, uso_em_leads: 2, uso_em_conversas: 1, em_regras: 0, cor: "#ef4444", descricao: null, no_vocabulario: false },
  ],
  fn_gasto_de_ia_do_mes: () => 0,
  fn_admin_ai_budget_warning_count: () => 0,
  emit_event: () => null,
  fn_tags_de_conversa_em_uso: () => [],
  fn_atrito_metrics: () => null,
  fn_agenda_ocupacao_google_do_dono: () => [],
  fn_agenda_conexoes_google_do_dono: () => [],
  fn_google_coverage: () => false,
  fn_tablero_metrics: ({ p_org }) => {
    const leads = motor.filas("crm_leads").filter((l) => l.organization_id === p_org);
    const etapas = motor.filas("crm_stages").filter((e) => e.organization_id === p_org).sort((a, b) => a.position - b.position);
    const ganados = leads.filter((l) => l.status === "won");
    const origen = new Map(); for (const l of leads) origen.set(l.source, (origen.get(l.source) ?? 0) + 1);
    return {
      por_origen: [...origen].map(([source, count]) => ({ source, count })),
      etapas: etapas.map((e, i) => ({ stage_id: e.id, stage_name: e.name, pipeline_id: e.pipeline_id, position: e.position, alcanzaron: Math.max(2, 14 - i * 2) })),
      ventas: { ganados: ganados.length + 6, monto_ars_cents: ganados.reduce((a, l) => a + l.value_cents, 0) + 61000000, ganados_otra_moneda: 0 },
      primera_respuesta_segundos: 142,
      por_usuario: [{ user_id: USUARIO.id, nuevos: leads.length, ganados: ganados.length + 6, monto_ars_cents: 91000000, perdidos: 3, primera_respuesta_segundos: 142 }],
    };
  },
  fn_attendant_metrics: ({ p_org }) => {
    const leads = motor.filas("crm_leads").filter((l) => l.organization_id === p_org);
    const etapas = motor.filas("crm_stages").filter((e) => e.organization_id === p_org).sort((a, b) => a.position - b.position);
    return {
      funnel: etapas.map((e) => ({ stage_id: e.id, stage_name: e.name, position: e.position, count: leads.filter((l) => l.stage_id === e.id).length })),
      attendants: [{ user_id: USUARIO.id, won: leads.filter((l) => l.status === "won").length + 6, lost: leads.filter((l) => l.status === "lost").length + 2, conversations_handled: 38, avg_first_response_seconds: 142 }],
    };
  },
  fn_activity_report: ({ p_org }) => {
    const items = motor.filas("crm_lead_activities").filter((a) => a.organization_id === p_org).sort((a, b) => (a.performed_at < b.performed_at ? 1 : -1));
    const cuenta = (clave) => { const m = new Map(); for (const a of items) m.set(clave(a), (m.get(clave(a)) ?? 0) + 1); return m; };
    const lead = (id) => motor.filas("crm_leads").find((l) => l.id === id);
    const cont = (id) => motor.filas("contacts").find((c) => c.id === id);
    return {
      total: items.length,
      by_actor: [...cuenta((a) => `${a.actor_kind}|${a.performed_by_user_id ?? ""}|${a.actor_agent_id ?? ""}`)].map(([k, count]) => { const [actor_kind, u, g] = k.split("|"); return { actor_kind, user_id: u || null, agent_id: g || null, count }; }),
      by_type: [...cuenta((a) => a.type)].map(([type, count]) => ({ type, count })),
      daily: [...cuenta((a) => a.performed_at.slice(0, 10))].map(([date, count]) => ({ date, count })).sort((a, b) => (a.date < b.date ? -1 : 1)),
      items: items.slice(0, 50).map((a) => ({ id: a.id, type: a.type, performed_at: a.performed_at, actor_kind: a.actor_kind, user_id: a.performed_by_user_id, agent_id: a.actor_agent_id, reason: a.reason, lead_id: a.lead_id, lead_title: lead(a.lead_id)?.title ?? null, contact_id: a.contact_id, contact_display_name: cont(a.contact_id)?.display_name ?? null, contact_name: cont(a.contact_id)?.name ?? null, contact_phone: cont(a.contact_id)?.phone_number ?? null })),
      items_truncated: false,
    };
  },
});

// Campos calculados que PostgREST expone (funciones `f(tabla)` del esquema).
export const calculados = () => ({
  conversations: {
    // espejo de public.comando_da_conversa (migración 0203)
    comando_da_conversa: (c, motor) => {
      const ct = motor.filas("contacts").find((x) => x.id === c.contact_id);
      if (c.assigned_to_user_id) return "humano";
      if (["closed", "archived", "resolved"].includes(c.status)) return "encerrada";
      if (ct?.force_human || ct?.is_blocked || (c.bot_silenced_until && c.bot_silenced_until > new Date().toISOString())) return "aguardando";
      return "automatico";
    },
  },
});

// IDs deterministas de objetos de detalle, para capturar pantallas internas (tablero, contacto, lead, conversación).
export const idsDe = (org) => ({
  pipeline: uid(org.slug, "pipeline", 1), contacto: uid(org.slug, "contacto", 0), lead: uid(org.slug, "lead", 2),
  conversacion: uid(org.slug, "conv", 0), agente: uid(org.slug, "agente", 1),
});
