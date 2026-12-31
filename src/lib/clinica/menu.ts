import type { FlowNodeConfig, KeywordTriggerConfig } from "@/lib/flows/types";

type Nodo = FlowNodeConfig & { node_key: string };

/**
 * Menú de WhatsApp de la Clínica Odontológica San Fernando.
 * Datos tomados de su web pública; horario, el de la agenda de la plataforma.
 * El bot ofrece las horas libres de la agenda y reserva sin confirmar; recepción
 * confirma. Si la agenda no responde, pide el día por texto (turno_fecha).
 */
const TELEFONO = "0981 281 852";

const volver = (text: string) => ({
  text,
  buttons: [
    { reply_id: "ir_turno", title: "🦷 Pedir turno", next_node_key: "turno_nombre" },
    { reply_id: "ir_persona", title: "👤 Hablar", next_node_key: "persona_aviso" },
    { reply_id: "ir_menu", title: "↩️ Menú", next_node_key: "menu" },
  ],
});

const nodes: Nodo[] = [
  { node_key: "start", node_type: "start", config: { next_node_key: "menu" } },
  {
    node_key: "menu",
    node_type: "send_list",
    config: {
      text: "¡Hola! 😊 ¡Te damos la bienvenida a Clínica Odontológica San Fernando! Soy la asistente virtual. ¿En qué podemos ayudarte hoy?",
      button_label: "Ver opciones",
      footer_text: "Respuestas automáticas",
      sections: [
        {
          title: "Opciones",
          rows: [
            { reply_id: "turno", title: "🦷 Pedir turno", description: "Recepción te confirma la hora", next_node_key: "turno_nombre" },
            { reply_id: "ubicacion", title: "📍 Horario y ubicación", next_node_key: "ubicacion" },
            { reply_id: "tratamientos", title: "💬 Tratamientos", description: "Qué hacemos, precios y formas de pago", next_node_key: "tratamientos" },
            { reply_id: "urgencia", title: "🚨 Tengo una urgencia", next_node_key: "urgencia" },
            { reply_id: "persona", title: "👤 Hablar con alguien", next_node_key: "persona_aviso" },
          ],
        },
      ],
    },
  },
  {
    node_key: "turno_nombre",
    node_type: "collect_input",
    config: { prompt_text: "¡Claro que sí! 😊 Con mucho gusto te ayudo a coordinar tu turno. ¿Me decís el nombre y apellido de la persona que se va a atender?", var_key: "nombre", pedir_nombre_de_nuevo: "¡Perfecto! 😊 Para anotarte bien en la agenda, ¿me escribís el nombre y apellido completos? Por ejemplo: María González.", next_node_key: "turno_motivo" },
  },
  {
    node_key: "turno_motivo",
    node_type: "send_list",
    config: {
      text: "¡Gracias! ¿Es para una consulta general o para algún tratamiento en particular?",
      button_label: "Elegir motivo",
      sections: [
        {
          title: "Motivo",
          rows: [
            { reply_id: "ag:t:consulta", title: "Consulta y evaluación", description: "Primera vez, dolor u otro tratamiento", next_node_key: "turno_dia" },
            { reply_id: "ag:t:limpieza", title: "Limpieza y profilaxis", next_node_key: "turno_dia" },
            { reply_id: "ag:t:ortodoncia", title: "Control de ortodoncia", description: "Si ya te atendés con nosotros", next_node_key: "turno_dia" },
            { reply_id: "motivo_persona", title: "👤 Hablar con alguien", next_node_key: "persona_aviso" },
          ],
        },
      ],
    },
  },
  {
    node_key: "turno_dia",
    node_type: "send_list",
    config: {
      text: "Perfecto 😊 ¿Qué día te quedaría mejor para venir? Estos son los que tienen horarios libres:",
      button_label: "Ver días",
      sections: [
        {
          title: "Días",
          rows: [{ reply_id: "dia_persona", title: "👤 Otra fecha", description: "La coordinás con recepción", next_node_key: "persona_aviso" }],
        },
      ],
      agenda: { tipo: "dias", al_elegir_dia: "turno_hora", al_elegir_hora: "turno_reservar", sin_opciones: "turno_fecha" },
    },
  },
  {
    node_key: "turno_hora",
    node_type: "send_list",
    config: {
      text: "¡Genial! Para el {{vars.fecha_texto}}, ¿qué horario te queda más cómodo?",
      button_label: "Ver horas",
      sections: [{ title: "Horas", rows: [{ reply_id: "hora_otro_dia", title: "📅 Elegir otro día", next_node_key: "turno_dia" }] }],
      agenda: { tipo: "horas", al_elegir_dia: "turno_hora", al_elegir_hora: "turno_reservar", sin_opciones: "turno_dia" },
    },
  },
  {
    node_key: "turno_reservar",
    node_type: "condition",
    config: { reservar_agenda: true, subject: "var", subject_key: "agenda_resultado", operator: "equals", value: "ok", true_next: "turno_ok", false_next: "turno_no" },
  },
  {
    node_key: "turno_ok",
    node_type: "send_message",
    config: {
      text: "¡Listo! 😊 Te guardamos este horario en Clínica Odontológica San Fernando:\n\n👤 {{vars.nombre}}\n🦷 {{vars.motivo}}\n📅 {{vars.fecha_texto}}, {{vars.agenda_hora}}\n\nEl turno todavía no está confirmado. Recepción te va a escribir por acá para confirmártelo.",
      next_node_key: "turno_ok_fin",
    },
  },
  { node_key: "turno_ok_fin", node_type: "handoff", config: { note: "Turno reservado por WhatsApp SIN confirmar: ya está en la agenda. Confirmar con el paciente." } },
  {
    node_key: "turno_no",
    node_type: "condition",
    config: { subject: "var", subject_key: "agenda_resultado", operator: "equals", value: "ocupado", true_next: "turno_ocupado", false_next: "turno_revisar" },
  },
  {
    node_key: "turno_ocupado",
    node_type: "send_message",
    config: { text: "¡Uy! Ese horario se acaba de ocupar 😕. Busquemos otro que te quede cómodo.", next_node_key: "turno_dia" },
  },
  {
    node_key: "turno_revisar",
    node_type: "send_message",
    config: {
      text: "No pude completar la reserva desde acá. Le paso tu consulta a recepción para que revise la agenda y te escriba para coordinar tu turno.",
      next_node_key: "turno_revisar_fin",
    },
  },
  { node_key: "turno_revisar_fin", node_type: "handoff", config: { note: "El bot no pudo reservar (el paciente ya tiene dos turnos o falló la agenda). Revisar la agenda antes de agendar." } },
  {
    node_key: "turno_fecha",
    node_type: "collect_input",
    config: {
      prompt_text: "¿Qué día y en qué horario te quedaría mejor venir? Atendemos de lunes a viernes de 8:00 a 19:00 y los sábados de 8:00 a 13:00.",
      var_key: "preferencia",
      next_node_key: "turno_aviso",
    },
  },
  {
    node_key: "turno_aviso",
    node_type: "send_message",
    config: {
      text: "¡Gracias, {{vars.nombre}}! 😊 Ya le paso tu solicitud de turno a recepción:\n\n👤 {{vars.nombre}}\n🦷 {{vars.motivo}}\n📅 {{vars.preferencia}}\n\nEl turno todavía no está confirmado. Te van a escribir por acá para coordinar el horario.",
      next_node_key: "turno_fin",
    },
  },
  { node_key: "turno_fin", node_type: "handoff", config: { note: "Pedido de turno por WhatsApp: revisar la agenda y confirmar la hora con el paciente." } },
  {
    node_key: "ubicacion",
    node_type: "send_buttons",
    config: volver(
      "📍 Ruta 2 Mcal. Estigarribia, entre 28 de Febrero y 1ra Junta Municipal, Fernando de la Mora.\n\n🕗 Lunes a viernes: 8:00 a 19:00\n🕗 Sábados: 8:00 a 13:00\nDomingos: cerrado\n\nEn feriados el horario puede cambiar.",
    ),
  },
  {
    node_key: "tratamientos",
    node_type: "send_buttons",
    config: volver(
      "¡Claro! 😊 En la clínica realizamos:\n• Implantes\n• Ortodoncia\n• Blanqueamiento\n• Prótesis flexibles y de porcelana\n• Restauraciones y carillas\n• Limpieza de sarro\n• Cirugía de restos radiculares\n• Expansores infantiles\n\nLa primera evaluación tiene costo y recepción te puede informar el importe. Como cada caso es distinto, el presupuesto se define después de evaluarte.\n\n💳 Efectivo, tarjetas de crédito, transferencia y créditos personales.",
    ),
  },
  {
    node_key: "urgencia",
    node_type: "send_message",
    config: {
      text: `🚨 Llamá ahora a la clínica: ${TELEFONO}. También le aviso a recepción por acá.\n\nSi tenés dificultad para respirar o tragar, un sangrado que no para, hinchazón que avanza o un golpe fuerte en la cabeza, andá de inmediato a urgencias del hospital más cercano.`,
      next_node_key: "urgencia_fin",
    },
  },
  { node_key: "urgencia_fin", node_type: "handoff", config: { note: "URGENCIA: contactar al paciente cuanto antes." } },
  {
    node_key: "persona_aviso",
    node_type: "send_message",
    config: { text: "¡Claro que sí! 😊 Le paso tu consulta a nuestro equipo de recepción para que te ayude personalmente. Te van a responder por acá en horario de atención; si querés, ya podés dejar escrita tu consulta.", next_node_key: "persona_fin" },
  },
  { node_key: "persona_fin", node_type: "handoff", config: { note: "El paciente pidió hablar con una persona." } },
];

const trigger_config: KeywordTriggerConfig = {
  keywords: ["hola", "buenas", "buenos d", "buen d", "menu", "menú", "turno", "agendar", "consulta", "urgencia", "precio", "horario"],
  match_type: "contains",
};

export const MENU_CLINICA = {
  name: "Clínica San Fernando – Menú principal",
  description: "Menú de WhatsApp: turnos, horario, tratamientos, urgencias y recepción.",
  trigger_type: "keyword" as const,
  trigger_config,
  entry_node_id: "start",
  nodes,
};
