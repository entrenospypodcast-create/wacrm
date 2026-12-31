import type { FlowNodeConfig, KeywordTriggerConfig } from "@/lib/flows/types";

type Nodo = FlowNodeConfig & { node_key: string };

/**
 * Menú de WhatsApp de la Clínica Odontológica San Fernando.
 * Datos tomados de su web pública; horario, el de la agenda de la plataforma.
 * Primera etapa: el bot toma el pedido y recepción confirma la hora.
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
      text: "¡Hola! 👋 Soy el asistente virtual de la Clínica Odontológica San Fernando. ¿En qué te ayudo?",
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
    config: { prompt_text: "¡Con gusto! ¿Cuál es el nombre y apellido del paciente?", var_key: "nombre", next_node_key: "turno_motivo" },
  },
  {
    node_key: "turno_motivo",
    node_type: "collect_input",
    config: {
      prompt_text: "¿Para qué tratamiento es? Por ejemplo: evaluación, limpieza u ortodoncia. No hace falta que des detalles médicos.",
      var_key: "motivo",
      next_node_key: "turno_fecha",
    },
  },
  {
    node_key: "turno_fecha",
    node_type: "collect_input",
    config: {
      prompt_text: "¿Qué día y a qué hora te queda mejor? Atendemos de lunes a viernes de 8:00 a 19:00 y los sábados de 8:00 a 13:00.",
      var_key: "preferencia",
      next_node_key: "turno_aviso",
    },
  },
  {
    node_key: "turno_aviso",
    node_type: "send_message",
    config: {
      text: "¡Gracias! Este es tu pedido:\n\n👤 {{vars.nombre}}\n🦷 {{vars.motivo}}\n📅 {{vars.preferencia}}\n\nTodavía no está confirmado: recepción te escribirá por aquí para acordar la hora.",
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
      "Hacemos:\n• Implantes\n• Ortodoncia\n• Blanqueamiento\n• Prótesis flexibles y de porcelana\n• Restauraciones y carillas\n• Limpieza de sarro\n• Cirugía de restos radiculares\n• Expansores infantiles\n\nLa primera evaluación tiene costo; recepción te informa el importe. El presupuesto se define después de la evaluación.\n\n💳 Efectivo, tarjetas de crédito, transferencia y créditos personales.",
    ),
  },
  {
    node_key: "urgencia",
    node_type: "send_message",
    config: {
      text: `🚨 Llama ahora a la clínica: ${TELEFONO}. También avisamos a recepción por aquí.\n\nSi tienes dificultad para respirar o tragar, un sangrado que no para, hinchazón que avanza o un golpe fuerte en la cabeza, ve de inmediato a urgencias del hospital más cercano.`,
      next_node_key: "urgencia_fin",
    },
  },
  { node_key: "urgencia_fin", node_type: "handoff", config: { note: "URGENCIA: contactar al paciente cuanto antes." } },
  {
    node_key: "persona_aviso",
    node_type: "send_message",
    config: { text: "Listo, avisamos a recepción. Te responderán por aquí en horario de atención. Puedes dejar tu consulta escrita.", next_node_key: "persona_fin" },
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
