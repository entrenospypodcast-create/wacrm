import { fechaLegible, type HoraLibre, type ResultadoReserva } from "./agenda";
import { CONSULTA, leerTratamiento, porAveriguar, precioDe, type Catalogo } from "./catalogo";
import {
  afirma, diaSemana, leerDia, leerFranja, leerHora, leerIntencion, niega, pideOtras, quiereHacerse,
  type Franja, type Intencion,
} from "./entender";
import { TELEFONO_CLINICA } from "./instrucciones";
import { leerNombre } from "./nombre";

/**
 * Recepcionista por reglas de la Clínica San Fernando: sin IA ni servicios
 * externos. `conversar` recibe el estado guardado y un mensaje, y devuelve qué
 * contestar. Lo que toca la agenda pasa por `Servicios`; ningún turno se da por
 * hecho sin su respuesta.
 */
export type Paso =
  | "libre" | "tratamiento" | "dia" | "franja" | "hora" | "mismo" | "nombre"
  | "cual_turno" | "confirma_cancelar" | "datos_turno" | "ofrece_recepcion" | "dolor";

export interface Turno extends HoraLibre { tratamiento: string; confirmado?: boolean }

export interface Estado {
  paso: Paso;
  saludado?: boolean;
  accion?: "pedir" | "cancelar" | "reprogramar";
  /** Tratamiento que nombró el paciente, y tipo de turno con que se agenda. */
  interes?: string;
  motivo?: string;
  fecha?: string;
  franja?: Franja;
  pedida?: string;
  hora?: string;
  vistas?: string[];
  /** Las últimas horas ofrecidas, para «la primera» o «la última». */
  ofrecidas?: string[];
  nombre?: string;
  /** El nombre se dio o confirmó en este mismo pedido. */
  nombreListo?: boolean;
  turnos?: Turno[];
  turno?: Turno;
  fallos?: number;
  /** Cuenta respuestas, para alternar las frases. */
  n?: number;
  seguimiento?: boolean;
}

export type EstadoCrm =
  | "En conversación" | "Consulta identificada" | "Interesado" | "Pendiente de agendamiento" | "Turno solicitado"
  | "Turno confirmado" | "Turno cancelado" | "Turno reprogramado" | "Derivado a recepción" | "No interesado";

export interface Respuesta { texto: string; botones?: string[] }
export interface Resultado {
  estado: Estado;
  respuestas: Respuesta[];
  estadoCrm?: EstadoCrm;
  /** Aviso interno para recepción. */
  aviso?: string;
  /** El bot deja de contestar: sigue una persona. */
  derivar?: boolean;
  baja?: boolean;
  /** Turno recién creado, cancelado o cambiado, para la ficha del contacto. */
  turno?: string;
}
export interface Servicios {
  hoy: string;
  catalogo: Catalogo;
  /** La clínica decidió que el turno del bot queda confirmado sin recepción. */
  confirmaSolo?: boolean;
  libres(tratamiento: string): Promise<HoraLibre[]>;
  reservar(t: HoraLibre & { tratamiento: string; nombre: string }): Promise<ResultadoReserva>;
  misTurnos(): Promise<Turno[]>;
  cancelar(t: HoraLibre): Promise<boolean>;
  reprogramar(viejo: HoraLibre, nuevo: HoraLibre): Promise<"ok" | "ocupado" | "no_existe">;
}

export const DIRECCION = "Ruta 2 Mcal. Estigarribia, entre 28 de Febrero y 1ra Junta Municipal, Fernando de la Mora";
const HORARIO = "Atendemos de lunes a viernes de 8:00 a 19:00 y los sábados de 8:00 a 13:00. Los domingos está cerrado y en feriados puede cambiar.";
const PEDIR = "Pedir un turno";
const RECEPCION = "Hablar con recepción";
const MANANA = "Por la mañana";
const TARDE = "Por la tarde";
const PASOS_DE_TURNO: Paso[] = ["tratamiento", "dia", "franja", "hora", "mismo", "nombre"];
/** Se responden sin perder la pregunta que estaba pendiente. */
const INFORMATIVAS: Intencion[] = ["pagos", "miedo", "caro", "precio", "horarios", "ubicacion", "tratamientos", "medicacion", "robot", "solo_consulta"];

export const enProcesoDeTurno = (e: Estado) => PASOS_DE_TURNO.includes(e.paso);
const enFranja = (hora: string, f?: Franja) => !f || f === "cualquiera" || (f === "manana") === hora < "12:00";
const cuando = (t: HoraLibre) => `${fechaLegible(t.fecha)}, ${t.hora}`;
const lista = (horas: string[]) => horas.map((h) => `• ${h}`).join("\n");
const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

/** Hasta tres, repartidas: la primera, una del medio y la última. */
function repartir<T>(xs: T[]): T[] {
  return xs.length <= 3 ? xs : [xs[0], xs[Math.floor((xs.length - 1) / 2)], xs[xs.length - 1]];
}

function elegirPorOrden(texto: string, horas: string[] = []): string | null {
  const t = texto.toLowerCase();
  if (/\b(primer[ao]?|cualquiera|la que sea)\b/.test(t)) return horas[0] ?? null;
  if (/\bsegund[ao]\b|\bdel medio\b/.test(t)) return horas[1] ?? null;
  if (/\btercer[ao]?\b/.test(t)) return horas[2] ?? null;
  return /[uú]ltim[ao]\b/.test(t) ? horas.at(-1) ?? null : null;
}

export async function conversar(previo: Estado | null, texto: string, s: Servicios): Promise<Resultado> {
  const e: Estado = { ...(previo ?? { paso: "libre" }) };
  const primera = !e.saludado;
  e.saludado = true;
  e.n = (e.n ?? 0) + 1;
  delete e.seguimiento;
  const r: Resultado = { estado: e, respuestas: [] };
  const variar = (...xs: string[]) => xs[(e.n! - 1) % xs.length];
  const decir = (t: string, botones?: string[]) => void r.respuestas.push(botones ? { texto: t, botones } : { texto: t });
  const nombrePila = () => (e.nombre ? `, ${e.nombre.split(" ")[0]}` : "");
  const limpiarTurno = () => {
    for (const k of ["accion", "interes", "motivo", "fecha", "franja", "pedida", "hora", "vistas", "ofrecidas", "nombreListo", "turnos", "turno"] as const) delete e[k];
    e.paso = "libre";
  };
  const derivar = (aviso: string, estadoCrm: EstadoCrm = "Derivado a recepción") => {
    limpiarTurno();
    Object.assign(r, { derivar: true, aviso, estadoCrm });
    return r;
  };
  const fallaAgenda = () => {
    const pedido = [e.interes ?? e.motivo, e.fecha && fechaLegible(e.fecha), e.hora ?? e.pedida, e.nombre].filter(Boolean).join(", ");
    decir("Disculpá, tuvimos un inconveniente al registrar el turno. Voy a dejar tu solicitud pendiente para que recepción pueda ayudarte.");
    return derivar(`La agenda no respondió. Coordinar turno: ${pedido || "sin datos todavía"}`, "Pendiente de agendamiento");
  };

  // ---------- Pedir un turno: completa lo que falta, de a una pregunta ----------
  const preguntar = () => {
    switch (e.paso) {
      case "tratamiento":
        return decir(variar("¡Claro que sí! 😊 ¿Para qué tipo de consulta o tratamiento necesitás un turno?", "¡Con mucho gusto! 😊 Contame, ¿para qué tratamiento o consulta es el turno?"), ["Consulta general", "Limpieza dental", "Control ortodoncia"]);
      case "dia":
        return decir(variar("Perfecto. ¿Qué día te quedaría cómodo venir?", "¡Genial! ¿Qué día te vendría bien?"));
      case "franja":
        return decir(variar("¿Preferís venir por la mañana o por la tarde?", "¿Te queda mejor a la mañana o a la tarde?"), [MANANA, TARDE]);
      case "mismo":
        return decir(`¿El turno es para ${e.nombre}?`, ["Sí", "Es otra persona"]);
      case "nombre":
        return decir(variar("¡Perfecto! ¿Me compartís tu nombre y apellido para registrar el turno?", "¡Buenísimo! ¿Me decís el nombre y apellido de quien se va a atender?"));
      case "dolor":
        return decir("¿Es un dolor muy fuerte, o preferís que busquemos un turno?", ["Es muy fuerte", PEDIR]);
      case "confirma_cancelar":
        return decir(`¿Querés que cancele el turno del ${cuando(e.turno!)}?`, ["Sí, cancelar", "No, dejarlo"]);
      case "ofrece_recepcion":
        return decir("¿Querés que te comunique con recepción?", ["Sí, por favor", "No, gracias"]);
    }
  };

  const avanzar = async (): Promise<Resultado> => {
    e.accion ??= "pedir";
    if (e.accion === "pedir") r.estadoCrm = "Pendiente de agendamiento";
    if (!e.motivo) {
      e.paso = "tratamiento";
      preguntar();
      return r;
    }
    let libres: HoraLibre[];
    try {
      libres = await s.libres(e.motivo);
    } catch {
      return fallaAgenda();
    }
    const dias = [...new Set(libres.map((l) => l.fecha))];
    if (dias.length === 0) {
      decir("Por ahora no encuentro horarios libres en la agenda. Le paso tu pedido a recepción para que te busque un lugar.");
      return derivar(`Sin horarios libres para ${e.interes ?? e.motivo}.`, "Pendiente de agendamiento");
    }
    if (!e.fecha) {
      e.paso = "dia";
      preguntar();
      return r;
    }
    if (e.fecha === "cualquiera") e.fecha = dias[0];
    if (!dias.includes(e.fecha)) {
      const pedido = e.fecha;
      const cerca = [...dias].sort((a, b) => Math.abs(Date.parse(a) - Date.parse(pedido)) - Math.abs(Date.parse(b) - Date.parse(pedido))).slice(0, 3).sort();
      const motivo = diaSemana(pedido) === 0
        ? "Los domingos la clínica está cerrada."
        : pedido > dias[dias.length - 1] ? `Por acá puedo ver la agenda hasta el ${fechaLegible(dias[dias.length - 1]).toLowerCase()}.` : `Para el ${fechaLegible(pedido).toLowerCase()} no nos quedan horarios.`;
      delete e.fecha;
      delete e.hora;
      e.paso = "dia";
      decir(`${motivo} Lo más cercano que tengo es esto, ¿te sirve alguno?`, cerca.map((d) => fechaLegible(d, "corto")));
      return r;
    }
    const delDia = libres.filter((l) => l.fecha === e.fecha).map((l) => l.hora);
    if (e.pedida && delDia.includes(e.pedida)) e.hora = e.pedida;
    const hayManana = delDia.some((h) => enFranja(h, "manana"));
    const hayTarde = delDia.some((h) => enFranja(h, "tarde"));
    if (!e.hora) {
      if (!e.franja && !e.pedida && hayManana && hayTarde && delDia.length > 3) {
        e.paso = "franja";
        preguntar();
        return r;
      }
      let aviso = "";
      let candidatas = delDia;
      if (e.pedida) {
        aviso = `A las ${e.pedida} no tengo lugar. `;
        const m = minutos(e.pedida);
        candidatas = [...delDia].sort((a, b) => Math.abs(minutos(a) - m) - Math.abs(minutos(b) - m)).slice(0, 3).sort();
        delete e.pedida;
      } else {
        candidatas = delDia.filter((h) => enFranja(h, e.franja));
        if (candidatas.length === 0) {
          aviso = `Para ese día ya no me queda lugar ${e.franja === "tarde" ? "a la tarde" : "a la mañana"}. `;
          candidatas = delDia;
        }
        const nuevas = candidatas.filter((h) => !e.vistas?.includes(h));
        if (nuevas.length === 0) {
          e.paso = "dia";
          delete e.fecha;
          delete e.franja;
          delete e.vistas;
          decir("Esos eran todos los horarios libres de ese día. ¿Querés que miremos otro día?");
          return r;
        }
        candidatas = repartir(nuevas);
      }
      e.vistas = [...(e.vistas ?? []), ...candidatas];
      e.ofrecidas = candidatas;
      e.paso = "hora";
      decir(`${aviso || variar("¡Genial! 😊 ", "¡Dale! ")}Para el ${fechaLegible(e.fecha).toLowerCase()} ${candidatas.length === 1 ? "tengo este horario" : "tenemos estas opciones"}:\n\n${lista(candidatas)}\n\n${candidatas.length === 1 ? "¿Te sirve?" : "¿Cuál te queda mejor?"}`, candidatas);
      return r;
    }
    if (e.accion === "reprogramar") return cambiar();
    if (!e.nombre || !e.nombreListo) {
      e.paso = e.nombre ? "mismo" : "nombre";
      preguntar();
      return r;
    }
    return registrar();
  };

  const ocupado = async () => {
    decir("¡Uy! Ese horario se acaba de ocupar 😕. Busquemos otro que te quede cómodo.");
    delete e.hora;
    delete e.pedida;
    delete e.vistas;
    return avanzar();
  };

  const registrar = async (): Promise<Resultado> => {
    const t = { fecha: e.fecha!, hora: e.hora!, tratamiento: e.motivo!, nombre: e.nombre! };
    let resultado: ResultadoReserva;
    try {
      resultado = await s.reservar(t);
    } catch {
      return fallaAgenda();
    }
    if (resultado === "ocupado") return ocupado();
    if (resultado === "limite") {
      decir("Veo que ya tenés dos turnos pendientes desde este número. Le paso tu pedido a recepción para que lo revise y te ayude.");
      return derivar(`Quiere un tercer turno: ${cuando(t)}, ${t.nombre}.`);
    }
    const ficha = `📅 Fecha: ${fechaLegible(t.fecha)}\n🕒 Hora: ${t.hora}\n👤 Paciente: ${t.nombre}\n🦷 Motivo: ${e.interes ?? t.tratamiento}\n📍 ${DIRECCION}`;
    decir(s.confirmaSolo
      ? `¡Listo! 😊 Tu turno quedó confirmado.\n\n${ficha}\n\n¡Te esperamos!`
      : `¡Listo! 😊 Ya te guardamos este horario:\n\n${ficha}\n\nRecepción te lo confirma por acá. ¡Gracias por elegirnos!`);
    r.aviso = `Turno nuevo${s.confirmaSolo ? "" : " SIN confirmar"}: ${cuando(t)}, ${t.nombre}, ${e.interes ?? t.tratamiento}.`;
    r.estadoCrm = s.confirmaSolo ? "Turno confirmado" : "Turno solicitado";
    r.turno = cuando(t);
    limpiarTurno();
    return r;
  };

  // ---------- Turnos ya dados ----------
  const cambiar = async (): Promise<Resultado> => {
    const nuevo = { fecha: e.fecha!, hora: e.hora! };
    let resultado: string;
    try {
      resultado = await s.reprogramar(e.turno!, nuevo);
    } catch {
      return fallaAgenda();
    }
    if (resultado === "ocupado") return ocupado();
    if (resultado !== "ok") {
      decir("No pude encontrar tu turno anterior para cambiarlo. Le paso tu pedido a recepción para que lo resuelva.");
      return derivar(`Quiere cambiar su turno del ${cuando(e.turno!)} al ${cuando(nuevo)}.`);
    }
    decir(`¡Listo! 😊 Cambiamos tu turno.\n\n📅 Fecha: ${fechaLegible(nuevo.fecha)}\n🕒 Hora: ${nuevo.hora}\n📍 ${DIRECCION}\n\n${s.confirmaSolo ? "¡Te esperamos!" : "Recepción te confirma el nuevo horario por acá."}`);
    r.aviso = `Turno cambiado: era ${cuando(e.turno!)}, ahora ${cuando(nuevo)}.`;
    r.estadoCrm = "Turno reprogramado";
    r.turno = cuando(nuevo);
    limpiarTurno();
    return r;
  };

  const seguirConTurno = async (): Promise<Resultado> => {
    if (e.accion === "cancelar") {
      e.paso = "confirma_cancelar";
      preguntar();
      return r;
    }
    e.motivo = e.turno!.tratamiento;
    decir(`Encontré tu turno del ${cuando(e.turno!)}. Lo mantengo hasta que elijas el nuevo.`);
    return avanzar();
  };

  const buscarTurnos = async (accion: "cancelar" | "reprogramar" | undefined): Promise<Resultado> => {
    const fecha = accion === "reprogramar" ? undefined : leerDia(texto, s.hoy);
    limpiarTurno();
    let turnos: Turno[] | null = null;
    try {
      turnos = await s.misTurnos();
    } catch {
      // La agenda no responde o todavía no permite cambios: lo resuelve recepción.
    }
    if (!turnos?.length) {
      e.paso = "datos_turno";
      e.accion = accion;
      decir(`${turnos ? "No encuentro un turno sacado desde este número. " : "¡Claro! Te ayudo con eso. "}Para que recepción lo ubique, ¿me escribís el nombre del paciente y el día y la hora del turno?`);
      return r;
    }
    if (!accion) {
      decir(`${turnos.length === 1 ? "Este es tu turno" : "Estos son tus turnos"} 😊\n\n${turnos.map((t) => `📅 ${cuando(t)}\n🦷 ${t.tratamiento}${t.confirmado ? "" : "\n⏳ Recepción todavía lo tiene que confirmar"}`).join("\n\n")}\n\n📍 ${DIRECCION}`, ["Cambiar turno", "Cancelar turno"]);
      return r;
    }
    e.accion = accion;
    const elegido = turnos.length === 1 ? turnos[0] : turnos.find((t) => t.fecha === fecha);
    if (elegido) {
      e.turno = elegido;
      return seguirConTurno();
    }
    e.turnos = turnos;
    e.paso = "cual_turno";
    decir(`Encontré estos turnos:\n\n${turnos.map((t) => `📅 ${cuando(t)}`).join("\n")}\n\n¿Cuál querés ${accion === "cancelar" ? "cancelar" : "cambiar"}?`, turnos.slice(0, 3).map((t) => `${t.fecha.slice(8)}/${t.fecha.slice(5, 7)} ${t.hora}`));
    return r;
  };

  // ---------- Consultas que no cambian nada ----------
  const informar = (i: Intencion): void => {
    const t = leerTratamiento(texto, s.catalogo);
    if (t && t.agenda !== CONSULTA) e.interes = t.nombre;
    r.estadoCrm ??= enProcesoDeTurno(e) ? undefined : e.interes ? "Interesado" : "Consulta identificada";
    const ofrecer = enProcesoDeTurno(e) ? undefined : [PEDIR, RECEPCION];
    switch (i) {
      case "horarios":
        return decir(`🕗 ${HORARIO}`, ofrecer);
      case "ubicacion":
        return decir(`📍 Estamos en ${DIRECCION}.\n\n🕗 ${HORARIO}`, ofrecer);
      case "pagos":
        return decir("Podés pagar en efectivo, con tarjeta de crédito, por transferencia o con créditos personales. 💳", ofrecer);
      case "miedo":
        return decir("Te entiendo perfectamente ❤️. A muchas personas les pasa lo mismo, y queremos que te sientas tranquilo/a desde el primer momento. Podés empezar con una consulta y contarle al profesional lo que te preocupa, con calma.", ofrecer);
      case "caro":
        return decir("Te entiendo. Si querés, podemos consultar las alternativas de pago disponibles en la clínica. Trabajamos con efectivo, tarjetas de crédito, transferencia y créditos personales.", ofrecer);
      case "robot":
        return decir("Soy la recepcionista virtual de la clínica 😊. Te puedo ayudar con turnos y consultas, y si preferís hablar con una persona, te paso con recepción.", ofrecer);
      case "medicacion":
        return decir("Eso te lo tiene que indicar un profesional después de revisarte: por acá no puedo recomendarte medicamentos ni remedios. Si el dolor es fuerte, avisame y te paso enseguida con recepción.", ofrecer);
      case "solo_consulta":
        return decir("¡Claro que sí! 😊 Preguntame todo lo que necesites.");
      case "precio": {
        const precio = t && precioDe(t, s.catalogo);
        if (precio) return decir(`¡Claro! 😊 El costo de ${t.nombre.toLowerCase()} es de ${precio}.${enProcesoDeTurno(e) ? "" : " ¿Querés que te ayude a coordinar una consulta?"}`, ofrecer);
        if (enProcesoDeTurno(e)) return decir("El costo te lo confirma recepción, así te damos la información correcta.");
        e.paso = "ofrece_recepcion";
        return decir("Para darte una información correcta, prefiero que nuestro equipo de recepción te confirme el costo. ¿Querés que te comuniquemos con ellos?", ["Sí, por favor", "No, gracias"]);
      }
      default: {
        if (t) return decir(`${t.descripcion}\n\nEl profesional te explica en la consulta si es lo indicado para vos.`, ofrecer);
        const otro = porAveriguar(texto);
        if (otro) return decir(`Sobre ${otro}, prefiero que te lo confirme recepción para darte la información correcta. También podés venir a una consulta y el profesional te orienta.`, ofrecer);
        const nombres = s.catalogo.tratamientos.filter((x) => x.agenda !== CONSULTA && x.agenda !== "Control de ortodoncia").map((x) => `• ${x.nombre}`);
        return decir(`En la clínica realizamos:\n\n${nombres.join("\n")}\n\n¿Sobre cuál te gustaría saber más?`);
      }
    }
  };

  /** Toma del mensaje todo lo que ya dijo, para no volver a preguntarlo. */
  const anotar = (respondeTratamiento = false) => {
    const t = leerTratamiento(texto, s.catalogo);
    if (t && (respondeTratamiento || !e.motivo)) {
      e.motivo = t.agenda ?? CONSULTA;
      e.interes = t.nombre;
    } else if (!e.motivo && porAveriguar(texto)) {
      e.motivo = CONSULTA;
      e.interes = porAveriguar(texto)!;
    }
    // Si se preguntó «¿mañana o tarde?», «mañana» no es el día siguiente.
    const dia = e.paso === "franja" && leerFranja(texto, true) === "manana" ? null : leerDia(texto, s.hoy);
    if (dia && dia !== e.fecha) {
      e.fecha = dia;
      delete e.hora;
      delete e.vistas;
    }
    const hora = leerHora(texto, e.paso === "hora" || e.paso === "franja") ?? (e.paso === "hora" ? elegirPorOrden(texto, e.ofrecidas) : null);
    if (hora) {
      e.pedida = hora;
      delete e.hora;
    }
    const franja = leerFranja(texto, e.paso === "franja");
    if (franja && !hora && franja !== e.franja) {
      e.franja = franja;
      delete e.vistas;
    }
    return Boolean(t || dia || hora || franja);
  };

  const urgencia = (grave: boolean) => {
    decir(grave
      ? `🚨 Por lo que me contás, andá ahora mismo a urgencias del hospital más cercano, no esperes una respuesta por acá. También podés llamar a la clínica: ${TELEFONO_CLINICA}. Ya le aviso a recepción.`
      : `Lamento que estés pasando por esto. Ya le aviso a recepción para que lo vean cuanto antes. Lo más rápido es que llames a la clínica: ${TELEFONO_CLINICA}.\n\nSi te cuesta respirar o tragar, el sangrado no para o se te hincha la cara o el cuello, andá de inmediato a urgencias del hospital más cercano.`);
    return derivar(grave ? "🚨 URGENCIA GRAVE: contactar YA al paciente." : "🚨 URGENCIA: contactar al paciente cuanto antes.");
  };
  const pasarAPersona = (aviso = "Pidió hablar con una persona.") => {
    decir(variar(
      "¡Por supuesto! 😊 Voy a derivar tu consulta a nuestro equipo de recepción para que puedan ayudarte personalmente. Si querés, ya podés dejar escrito lo que necesitás.",
      "¡Claro que sí! 😊 Le paso tu consulta a recepción para que te ayuden personalmente. Te van a responder por acá en horario de atención.",
    ));
    return derivar(aviso);
  };
  const noEntendi = () => {
    e.fallos = (e.fallos ?? 0) + 1;
    if (e.fallos >= 3) return pasarAPersona("El bot no entendió la consulta: leer los últimos mensajes.");
    decir(variar("Disculpá, no llegué a entenderte bien.", "Perdón, creo que no te entendí."));
    if (e.paso === "libre") decir("Te puedo ayudar con turnos, precios, tratamientos, horarios o la ubicación. ¿Qué necesitás?", [PEDIR, RECEPCION]);
    else if (e.paso === "dia") decir("¿Qué día te gustaría venir? Por ejemplo: «el viernes» o «el 15».");
    else if (e.paso === "hora") decir("¿Qué horario te queda mejor? Podés tocar uno de los de arriba o decirme si querés ver otros.");
    else if (e.paso === "cual_turno") decir("¿Cuál de los turnos es? Decime el día.");
    else preguntar();
    return r;
  };

  // ---------- Qué hacer con este mensaje ----------
  const i = leerIntencion(texto);
  if (i === "urgencia_grave" || i === "urgencia") return urgencia(i === "urgencia_grave");

  // Lo que se estaba preguntando va antes que las palabras clave.
  if (e.paso === "nombre") {
    const nombre = leerNombre(texto);
    if (nombre) {
      e.nombre = nombre;
      e.nombreListo = true;
      e.fallos = 0;
      return registrar();
    }
  }
  if (e.paso === "datos_turno" && i !== "persona" && i !== "menu" && i !== "turno") {
    decir("¡Gracias! 😊 Ya le paso los datos a recepción para que lo revisen y te respondan por acá. Tu turno sigue igual hasta que te confirmen.");
    return derivar(e.accion === "cancelar" ? "Quiere CANCELAR un turno: ver sus datos en el chat." : e.accion === "reprogramar" ? "Quiere CAMBIAR un turno: ver sus datos en el chat." : "Consulta por su turno: ver sus datos en el chat.");
  }

  if (i === "baja") {
    decir("Entendido. Dejo anotado que no querés recibir mensajes de seguimiento ni promociones. Si algún día necesitás algo, escribinos cuando quieras.");
    limpiarTurno();
    return { ...r, baja: true, estadoCrm: "No interesado", aviso: "Pidió no recibir más mensajes." };
  }
  if (i === "queja") {
    decir("Lamento mucho lo que pasó, y gracias por contárnoslo. Le paso tu mensaje a recepción para que lo atiendan personalmente. Si querés, dejá escrito acá lo que ocurrió.");
    return derivar("RECLAMO: responder personalmente.");
  }
  if (i === "persona") return pasarAPersona();
  if (i === "menu") {
    limpiarTurno();
    decir("¡Dale! 😊 ¿En qué te puedo ayudar?", [PEDIR, "Ver tratamientos", RECEPCION]);
    return r;
  }

  if (e.paso === "confirma_cancelar") {
    if (afirma(texto) || /cancel/i.test(texto) && !niega(texto)) {
      const t = e.turno!;
      let hecho = false;
      try {
        hecho = await s.cancelar(t);
      } catch {
        // Se avisa abajo, sin afirmar que se canceló.
      }
      if (!hecho) {
        decir("No pude completar la cancelación desde acá. Le paso tu pedido a recepción para que lo resuelva y te confirme.");
        return derivar(`Quiere CANCELAR su turno del ${cuando(t)}: no se pudo desde el bot.`);
      }
      decir(`Listo, tu turno del ${cuando(t)} quedó cancelado. Cuando quieras, te ayudo a buscar otro.`, [PEDIR]);
      limpiarTurno();
      return { ...r, estadoCrm: "Turno cancelado", turno: `Cancelado: ${cuando(t)}`, aviso: `Turno CANCELADO por el paciente: ${cuando(t)}.` };
    }
    if (niega(texto)) {
      decir("¡Perfecto! Tu turno queda como estaba. 😊");
      limpiarTurno();
      return r;
    }
  }
  if (i === "reprogramar" || i === "cancelar") {
    // «Cancelar» en medio de un pedido es dejarlo, no anular un turno ya dado.
    if (i === "cancelar" && enProcesoDeTurno(e) && !/\b(mi|el|un) (turno|cita)/i.test(texto)) {
      limpiarTurno();
      decir("No hay problema, lo dejamos acá 😊. Cuando quieras retomarlo, escribime.");
      return { ...r, estadoCrm: "Interesado" };
    }
    return buscarTurnos(i);
  }
  if (i === "mi_turno") return buscarTurnos(undefined);
  if (e.paso === "cual_turno") {
    const dia = leerDia(texto, s.hoy);
    const hora = leerHora(texto);
    const elegido = e.turnos?.find((t) => t.fecha === dia && (!hora || t.hora === hora)) ?? e.turnos?.find((t) => hora && t.hora === hora);
    if (elegido) {
      e.turno = elegido;
      delete e.turnos;
      return seguirConTurno();
    }
  }
  if (e.paso === "ofrece_recepcion") {
    if (afirma(texto)) return pasarAPersona(`Quiere saber un precio${e.interes ? `: ${e.interes}` : ""}.`);
    if (niega(texto)) {
      e.paso = "libre";
      decir("¡Está bien! 😊 Si necesitás algo más, acá estoy.");
      return r;
    }
    e.paso = "libre";
  }
  if (e.paso === "dolor") {
    if (/fuerte/i.test(texto)) return urgencia(false);
    if (i !== "turno" && !afirma(texto) && !leerDia(texto, s.hoy)) e.paso = "libre";
    else {
      e.motivo = CONSULTA;
      anotar();
      return avanzar();
    }
  }

  if (i === "pensarlo") {
    limpiarTurno();
    decir("¡Por supuesto! 😊 No hay ningún problema. Cuando quieras, estamos para ayudarte.");
    return { ...r, estadoCrm: "Interesado" };
  }
  if (i === "sin_tiempo") {
    anotar();
    e.paso = "franja";
    e.accion ??= "pedir";
    decir("¡No te preocupes! Podemos buscar un horario que se adapte mejor a tu rutina. ¿Te resulta más cómodo por la mañana o por la tarde?", [MANANA, TARDE]);
    return r;
  }
  if (e.paso === "mismo") {
    if (afirma(texto)) {
      e.nombreListo = true;
      return registrar();
    }
    if (niega(texto) || /otra/i.test(texto)) {
      delete e.nombre;
      e.paso = "nombre";
      preguntar();
      return r;
    }
  }
  // Una consulta en medio del pedido se contesta y se retoma la pregunta.
  const quiereOtras = e.paso === "hora" && pideOtras(texto) && !leerHora(texto);
  if (enProcesoDeTurno(e) && !quiereOtras && i && INFORMATIVAS.includes(i) && !(e.paso === "tratamiento" && i === "tratamientos")) {
    informar(i);
    if (e.paso === "hora") decir("Volviendo a tu turno: ¿cuál de los horarios te queda mejor?");
    else preguntar();
    return r;
  }
  if (enProcesoDeTurno(e)) {
    e.fallos ??= 0;
    if (quiereOtras) {
      if (/\b(d[ií]as?|fecha)(?![a-zá-ú])/i.test(texto) && !leerDia(texto, s.hoy)) {
        for (const k of ["fecha", "franja", "vistas", "hora"] as const) delete e[k];
      } else anotar();
      return avanzar();
    }
    if (e.paso === "hora" && e.vistas?.length === 1 && afirma(texto)) {
      e.pedida = e.vistas[0];
      return avanzar();
    }
    const entendio = anotar(e.paso === "tratamiento");
    if (entendio && e.paso !== "nombre" && e.paso !== "mismo") {
      e.fallos = 0;
      return avanzar();
    }
    if (entendio && (leerDia(texto, s.hoy) || leerHora(texto))) return avanzar();
    if (e.paso === "tratamiento" && /^(es |ser[ií]a )?para (m[ií]|mis?|un|una|el|la|[eé]l|ella|nosotros)(?![a-zá-ú])/i.test(texto.trim())) {
      decir("¡Perfecto! 😊 ¿Y qué necesita: una consulta general, una limpieza u otro tratamiento?", ["Consulta general", "Limpieza dental", "Control ortodoncia"]);
      return r;
    }
    if (e.paso === "tratamiento" && !i && texto.trim().length > 2 && texto.length <= 80 && !niega(texto)) {
      // Un motivo que no está en la lista: se agenda como consulta y queda anotado.
      e.interes = texto.trim().slice(0, 60);
      e.motivo = CONSULTA;
      return avanzar();
    }
    if (niega(texto) || i === "despedida") {
      limpiarTurno();
      decir("No hay problema, lo dejamos acá 😊. Cuando quieras retomarlo, escribime.");
      return { ...r, estadoCrm: "Interesado" };
    }
    if (e.paso === "nombre" && !e.fallos) {
      e.fallos = 1;
      decir("¡Perfecto! 😊 Para anotarte bien en la agenda, ¿me escribís el nombre y apellido completos? Por ejemplo: María González.");
      return r;
    }
    if (i === "turno") {
      preguntar();
      return r;
    }
    return noEntendi();
  }

  // ---------- Conversación libre ----------
  e.fallos = i || leerTratamiento(texto, s.catalogo) || porAveriguar(texto) ? 0 : e.fallos;
  const saludar = () => {
    if (primera && r.respuestas[0] && !r.respuestas[0].texto.startsWith("¡Hola")) r.respuestas[0].texto = `¡Hola! 😊 ${r.respuestas[0].texto}`;
    return r;
  };
  const nombraTratamiento = leerTratamiento(texto, s.catalogo) || porAveriguar(texto);
  const soloSaluda = i === "saludo" && !nombraTratamiento;
  if (i === "turno" || (nombraTratamiento && quiereHacerse(texto) && (!i || i === "saludo" || i === "tratamientos"))) {
    const interes = nombraTratamiento ? undefined : e.interes;
    limpiarTurno();
    e.accion = "pedir";
    if (interes) {
      // Ya había preguntado por ese tratamiento: no se lo volvemos a pedir.
      e.interes = interes;
      e.motivo = s.catalogo.tratamientos.find((t) => t.nombre === interes)?.agenda ?? CONSULTA;
      decir(`¡Claro que sí! 😊 Busquemos un turno por ${interes.toLowerCase()}.`);
    }
    anotar(true);
    await avanzar();
    return saludar();
  }
  if (i === "dolor") {
    e.paso = "dolor";
    decir("Lamento que estés con molestias 😔. Para saber cómo ayudarte mejor: ¿es un dolor muy fuerte, o preferís que busquemos un turno para que te revisen?", ["Es muy fuerte", PEDIR]);
    r.estadoCrm = "Consulta identificada";
    return saludar();
  }
  if (i && INFORMATIVAS.includes(i)) {
    informar(i);
    return saludar();
  }
  if (nombraTratamiento) {
    informar("tratamientos");
    return saludar();
  }
  if (soloSaluda || (primera && !i)) {
    decir(primera
      ? "¡Hola! 😊 ¡Bienvenido/a a Clínica Odontológica San Fernando! Es un gusto saludarte. ¿En qué podemos ayudarte hoy?"
      : variar(`¡Hola de nuevo${nombrePila()}! 😊 ¿En qué te puedo ayudar?`, `¡Hola${nombrePila()}! Contame, ¿qué necesitás? 😊`));
    r.estadoCrm = "En conversación";
    return r;
  }
  if (i === "gracias" || i === "despedida") {
    decir(variar(`¡A vos${nombrePila()}! 😊 Cualquier cosa que necesites, escribinos.`, "¡Con mucho gusto! 😊 Que tengas un lindo día."));
    return r;
  }
  if (i === "ok") return r;
  if (afirma(texto) && e.interes) {
    anotar();
    e.motivo = s.catalogo.tratamientos.find((t) => t.nombre === e.interes)?.agenda ?? CONSULTA;
    return avanzar();
  }
  if (niega(texto)) {
    decir("¡Está bien! 😊 Si necesitás algo más, acá estoy.");
    return r;
  }
  if (leerDia(texto, s.hoy) || leerHora(texto)) {
    // «¿Tienen lugar el viernes?»
    e.accion = "pedir";
    anotar();
    return avanzar();
  }
  return noEntendi();
}

export const SEGUIMIENTO = "¡Hola! 😊 Queríamos saber si todavía te gustaría coordinar tu turno. Estamos para ayudarte.";
