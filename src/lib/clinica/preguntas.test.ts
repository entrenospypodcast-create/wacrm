import { expect, it } from "vitest";
import { leerIntencion } from "./entender";

/** Frases reales y parecidas: si se cambia una regla, ninguna debe dejar de entenderse. */
const FRASES: Record<string, string[]> = {
  disponibilidad: ["que dias tienen espacio", "qué días tienen lugar?", "hay lugar esta semana?", "tenes turno para mañana", "que dia puedo ir", "cuando puedo ir", "cuándo tienen libre", "para cuando hay", "q dias hay", "tienen turnos disponibles", "hay turno hoy?", "que fechas tienen", "queda algún lugar?", "la semana que viene tienen lugar?", "horarios disponibles", "que horas hay", "tienen disponiblidad?", "hay cupo", "cuando me pueden atender"],
  horarios: ["que dias atienden", "qué días abren", "atienden los sabados?", "atienden hoy", "que horarios tienen", "a que hora abren", "hasta que hora estan", "trabajan los domingos", "q dias atienden", "atienden de lunes a viernes?", "horario de atencion", "a que hora cierran", "que dias trabaja la doctora", "atieden los sabados"],
  turno: ["quiero consultar con la doctorea", "quiero un turno", "quisiera agendar", "necesito que me vea la doctora", "que me revise un dentista", "quiero una consulta", "necesito ir al dentista", "me quiero atender con la dra", "quiero reservar", "necesito un tunro", "quiero ver a la doctora", "quiero ir", "agendame por favor", "quiero sacar turno xfa", "me gustaria una revision", "quiero que me atienda la doctora"],
  precio: ["cuanto cuesta", "precio de limpieza", "cuanto sale la consulta", "cto sale", "que precio tiene", "cuánto cobran", "presio de implantes", "tienen promo?"],
  ubicacion: ["donde quedan", "la direccion", "dónde están ubicados", "como llego", "me pasas la ubicacion", "donde es", "direcion"],
  pagos: ["aceptan tarjeta", "puedo pagar en cuotas", "como se paga", "se puede pagar con qr", "tienen financiacion"],
  profesional: ["quien atiende", "con quien es el turno", "que doctora atiende", "como se llama la doctora"],
  telefono: ["cual es el telefono", "me pasas un numero para llamar", "que numero tienen"],
  persona: ["quiero hablar con la doctora", "pasame con recepcion", "quiero hablar con alguien", "que me atienda una persona"],
  tratamientos: ["que tratamientos hacen", "que servicios tienen", "que hacen"],
  reprogramar: ["puedo cambiar el turno", "quiero mover mi cita", "necesito cambiar la hora"],
  cancelar: ["quiero cancelar mi turno", "no voy a poder ir", "no puedo ir mañana"],
  mi_turno: ["cuando es mi turno", "a que hora tengo el turno", "quiero confirmar mi turno"],
  dolor: ["me duele la muela", "tengo dolor de muela"],
  urgencia: ["me duele mucho", "tengo la encia hinchada", "es urgente"],
  solo_consulta: ["tengo una consulta", "quiero hacer una pregunta", "quiero informacion"],
};
it("entiende las preguntas como las escribe la gente", () => {
  const mal = Object.entries(FRASES).flatMap(([i, xs]) => xs.filter((x) => leerIntencion(x) !== i).map((x) => `${x} → ${leerIntencion(x)} (${i})`));
  expect(mal).toEqual([]);
});
