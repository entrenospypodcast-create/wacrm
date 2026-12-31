/**
 * Entiende lo que escribe el paciente con reglas propias, sin IA: intención,
 * día, turno del día y hora. Todo trabaja sobre texto en minúsculas y sin tildes.
 */
export const normalizar = (t: string) =>
  t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[¿?¡!,;"“”*_]+/g, " ").replace(/\s+/g, " ").trim();

export type Intencion =
  | "urgencia_grave" | "urgencia" | "dolor" | "baja" | "queja" | "robot" | "persona"
  | "pagos" | "cancelar" | "reprogramar" | "mi_turno" | "medicacion" | "miedo" | "sin_tiempo"
  | "caro" | "pensarlo" | "solo_consulta" | "precio" | "turno" | "horarios" | "ubicacion"
  | "tratamientos" | "despedida" | "gracias" | "menu" | "saludo" | "ok";

const DIENTE = "(diente|dientes|muela|muelas|boca|cara|mandibula|labio|encia|encias)";
/** En orden: la primera que coincide gana. Lo más delicado va antes. */
const REGLAS: [Intencion, RegExp][] = [
  ["urgencia_grave", /\b(no puedo|no puede|dificultad|me cuesta|le cuesta|cuesta|problemas?) (\w+ ){0,3}(respirar|tragar)|\b(me|se) (estoy |esta )?ahog|sangr\w* (\w+ ){0,3}(no para|no se detiene|no deja|abundante|much[oa]|sin parar)|(no para|no deja) de sangrar|much[oa] sangr|(hinch|inflam)\w* (\w+ ){0,4}(cara|cuello|garganta|ojo)|(cara|cuello|garganta) (\w+ ){0,3}(hinch|inflam)|golpe (\w+ ){0,3}cabeza/],
  ["urgencia", new RegExp(`\\b(urgencia|urgente|emergencia)\\b|dolor (\\w+ ){0,2}(fuerte|intenso|insoportable|terrible|horrible)|(much|muchisim)o dolor|\\b(me|le) duele (\\w+ ){0,3}(mucho|muchisimo|demasiado|fuerte)|no (aguanto|soporto|puedo dormir)|\\b(tengo|esta|tiene) (\\w+ ){0,3}(hinchad|inflamad|infectad)|\\b(infeccion|pus|flemon|absceso)\\b|\\b(me|le) sangra|estoy sangrando|(me cai|se cayo|un golpe|accidente)|(rompio|quebro|partio|salio|aflojo) (\\w+ ){0,2}${DIENTE}`)],
  ["baja", /no (quiero|deseo) (\w+ ){0,2}(mensajes|publicidad|promociones)|no me (escriban|manden|envien|escribas|contacten)|dej(en|a) de (escribir|mandar|enviar)|darme? de baja|\bstop\b/],
  ["queja", /\b(queja|quejarme|reclamo|reclamar|denuncia|estafa|pesim[oa]|maltrat\w+)\b|mala (atencion|experiencia)|me atendieron mal|muy mal(a)? (servicio|atencion)/],
  ["robot", /\b(sos|eres|es|estoy hablando con|hablo con) (un |una |el |la )?(robot|bot|maquina|persona|humano|ia|inteligencia)\b/],
  ["pagos", /\b(tarjetas?|transferencia|efectivo|cuotas|financ\w+|credito|qr)\b|(forma|medio|metodo|alternativa)s? de pago|como (se )?(pago|paga|abono)/],
  ["reprogramar", /\b(reprogram|reagend)\w*|(cambiar|mover|pasar|postergar|correr|adelantar) (\w+ ){0,3}(turno|cita|consulta|hora|fecha|dia)\b/],
  ["cancelar", /\b(cancelar|cancelo|cancela|cancelen|anular|suspender)\b|no (voy a |vamos a )?(poder|puedo|podre|podemos) (ir|asistir|llegar)\b/],
  ["mi_turno", /(cuando|a que hora|que dia) (\w+ ){0,2}(es|era|tengo|tenia) (\w+ ){0,2}(turno|cita|consulta)|\b(mi|mis) (turnos?|citas?)\b|(tengo|tenia) (un |una )?(turno|cita) (agendad|para|manana|hoy|el)|confirm\w+ (mi |el )?(turno|cita)/],
  ["persona", /\b(hablar|comunic\w+|pasame|pasar|atienda|atiendan|contactar\w*) (\w+ ){0,4}(persona|alguien|humano|recepcion|secretaria|doctora?|dra?|encargad[oa]|asesora?|operadora?)\b|\b(recepcion|secretaria|asesora?|operadora?|encargad[oa])\b|necesito ayuda|^(una )?persona$/],
  ["medicacion", /\b(que|cual) (\w+ ){0,3}(tomar|tomo|remedios?|medicamentos?|pastillas?)\b|\b(antibiotico|ibuprofeno|paracetamol|amoxicilina|analgesico|remedio casero|receta)\b/],
  ["miedo", /\b(miedo|panico|terror|fobia|nervios[oa]?|ansiedad|asusta)\b/],
  ["sin_tiempo", /no tengo tiempo|trabajo todo el dia|sin tiempo|muy ocupad[oa]/],
  ["caro", /\b(caro|carisim[oa]|costos[oa])\b|\b(esta|es|muy|re) cara\b|no (me )?alcanza|no tengo (plata|dinero)|mucha plata/],
  ["pensarlo", /\bpensarlo\b|(voy a|tengo que|dejame|quiero) pensar|despues te aviso|te aviso (despues|luego)|mas adelante|otro momento/],
  ["solo_consulta", /\b(solo|solamente|nomas) (\w+ ){0,2}(consult\w+|pregunt\w+|averigu\w+)|(tengo|queria hacer|hacer|hacerte|quisiera hacer) una (consulta|pregunta|duda)$|^una (consulta|pregunta)$|^(informacion|info)$|(quiero|quisiera|necesito) (mas )?(informacion|info)$/],
  ["precio", /\b(precios?|costos?|cuesta|cuestan|cobran|valor|presupuesto|promo\w*|descuentos?|tarifas?|aranceles?)\b|cuanto (\w+ ){0,2}(sale|salen|esta|es|vale)/],
  ["turno", /\b(turnos?|citas?|agendar\w*|agenda|agendame|reservar\w*|reserva)\b|horarios? (\w+ )?(libres?|disponibles?)|disponibilidad/],
  ["dolor", /\b(me|le) (duele|duelen|molesta)|\btengo (un |una )?(dolor|molestia|caries)|\bdolor de (muela|diente)/],
  ["ubicacion", /\b(direccion|ubicacion|ubicad[oa]s?|mapa)\b|donde (\w+ ){0,2}(queda|quedan|estan|esta|es|son|atienden)|como llego/],
  ["horarios", /\b(horarios?|abren|cierran|abierto|cerrado)\b|a que hora|hasta que hora|(atienden|trabajan) (\w+ ){0,2}(hoy|sabados?|domingos?|feriados?)/],
  ["tratamientos", /\b(tratamientos?|servicios?|especialidades)\b|que (hacen|ofrecen|realizan)/],
  ["despedida", /^(\w+ ){0,3}(chau|adios|hasta luego|nos vemos|hasta pronto)\b|no gracias$/],
  ["gracias", /\bgracias\b/],
  ["menu", /^(menu|inicio|opciones|empezar|volver|volver al menu)$/],
  ["saludo", /^(hola|holis|buenas|buen dia|buenos dias|que tal|mba.?eichapa)\b/],
  ["ok", /^(ok|okey|dale|listo|bueno|perfecto|genial|bien|entendido|de acuerdo|ya|👍|🙏|😊)( .{0,12})?$/u],
];

export function leerIntencion(texto: string): Intencion | null {
  const t = normalizar(texto);
  const niegaUrgencia = /no es (una |tan )?(urgencia|urgente|emergencia)|\b(sin|no tengo) dolor/.test(t);
  for (const [i, r] of REGLAS) {
    if (niegaUrgencia && (i === "urgencia" || i === "dolor")) continue;
    if (r.test(t)) return i;
  }
  return null;
}

/** «Quiero una limpieza» pide turno; «quiero saber de la limpieza», no. */
export const quiereHacerse = (texto: string) =>
  /\b(quiero|quisiera|necesito|me gustaria|para)\b/.test(normalizar(texto)) &&
  !/\b(saber|info|informacion|consultar|preguntar|averiguar|que es|como es)\b/.test(normalizar(texto));

export const afirma = (texto: string) =>
  /^(si|sip|claro|dale|ok|okey|bueno|por favor|correcto|exacto|obvio|de una|perfecto|esta bien|me sirve|confirmo)\b/.test(normalizar(texto));
export const niega = (texto: string) => /^(no|nop|mejor no|todavia no|ninguno|dejalo)\b/.test(normalizar(texto));
export const pideOtras = (texto: string) =>
  /\b(otr[oa]s?) (hora|horas|horario|horarios|opcion|opciones|dia|dias|fecha)|mas (horas|horarios|opciones|tarde|temprano)|\bningun[oa]?\b|no (me|puedo) (\w+ )?(sirven?|quedan?|a es[ae]s?)/.test(normalizar(texto));

const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const POR_LA_MANANA = /\b(por|a|en|de) la manana\b|\bde manana\b|\bmanana temprano\b/g;
const DA_IGUAL = /\bcualquier(a)?\b|lo antes posible|cuanto antes|lo mas pronto|me da igual|el que sea|indistinto|primer\w* (\w+ )?(libre|disponible)/;

export const sumarDias = (fecha: string, n: number) =>
  new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const diaSemana = (fecha: string) => new Date(`${fecha}T00:00:00Z`).getUTCDay();
/** Paraguay usa UTC-3 todo el año. */
export const relojParaguay = (ahora: Date) => {
  const d = new Date(ahora.getTime() - 3 * 36e5).toISOString();
  return { fecha: d.slice(0, 10), hora: Number(d.slice(11, 13)) };
};

/** Fecha AAAA-MM-DD, "cualquiera" o `null` si no nombró un día. */
export function leerDia(texto: string, hoy: string): string | null {
  const t = normalizar(texto).replace(/\bmanana temprano\b/, "manana").replace(POR_LA_MANANA, " ");
  const armar = (dia: number, mes?: number): string | null => {
    for (let i = 0; i < 13; i++) {
      const m = Number(hoy.slice(5, 7)) - 1 + i;
      const d = new Date(Date.UTC(Number(hoy.slice(0, 4)), m, dia));
      const f = d.toISOString().slice(0, 10);
      if (d.getUTCDate() === dia && f >= hoy && (mes === undefined || d.getUTCMonth() === mes)) return f;
    }
    return null;
  };
  const conMes = new RegExp(`\\b(\\d{1,2}) (?:de )?(${MESES.join("|")})\\b`).exec(t);
  if (conMes) return armar(Number(conMes[1]), MESES.indexOf(conMes[2]));
  const barra = /\b(\d{1,2})[/-](\d{1,2})\b/.exec(t);
  if (barra) return armar(Number(barra[1]), Number(barra[2]) - 1);
  const semana = DIAS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(t));
  const numero = /\b(?:el|dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo) (\d{1,2})\b(?![:.]\d)/.exec(t);
  if (numero && Number(numero[1]) >= 1 && Number(numero[1]) <= 31) return armar(Number(numero[1]));
  if (/\bpasado manana\b/.test(t)) return sumarDias(hoy, 2);
  if (/\bmanana\b/.test(t)) return sumarDias(hoy, 1);
  if (/\bhoy\b/.test(t)) return hoy;
  if (semana >= 0) return sumarDias(hoy, ((semana - diaSemana(hoy) + 6) % 7) + 1);
  return DA_IGUAL.test(t) || /\b(esta|la proxima) semana\b/.test(t) ? "cualquiera" : null;
}

export type Franja = "manana" | "tarde" | "cualquiera";
/** `preguntada`: ya se le preguntó mañana o tarde, así que «mañana» es eso. */
export function leerFranja(texto: string, preguntada = false): Franja | null {
  const t = normalizar(texto).replace(/\bmas tarde\b/g, " ");
  if (/\b(tarde|tardecita|siesta|despues del trabajo|despues de almorzar)\b/.test(t)) return "tarde";
  if (new RegExp(POR_LA_MANANA.source).test(t) || /\b(temprano|tempranito)\b/.test(t)) return "manana";
  if (!preguntada) return null;
  if (/\bmanana\b/.test(t)) return "manana";
  return DA_IGUAL.test(t) || /\b(los|las) dos\b/.test(t) ? "cualquiera" : null;
}

const NUMEROS = ["", "una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"];
/** HH:MM. `suelta`: se está eligiendo hora, así que vale un número solo. */
export function leerHora(texto: string, suelta = false): string | null {
  let t = normalizar(texto).replace(new RegExp(`\\b(${NUMEROS.slice(1).join("|")})\\b`, "g"), (n) => String(NUMEROS.indexOf(n)));
  t = t.replace(/\b(\d{1,2}) y media\b/, "$1:30").replace(/\b(\d{1,2}) y cuarto\b/, "$1:15");
  const m = /\b(\d{1,2})[:.](\d{2})\b/.exec(t) ?? /\b(?:las?|tipo|tipo las) (\d{1,2})\b/.exec(t) ??
    /\b(\d{1,2}) ?(?:hs?|horas?|am|pm)\b/.exec(t) ?? (suelta ? /^(?:el |la |de )?(\d{1,2})$/.exec(t) : null);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h < 12 && (h < 7 || /\bpm\b|\btarde\b/.test(t))) h += 12;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
