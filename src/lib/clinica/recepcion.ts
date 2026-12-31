import { fechaLegible, type HoraLibre, type ResultadoReserva } from "./agenda";
import { CONSULTA, EDAD_MINIMA, leerPregunta, leerTratamiento, porAveriguar, precioDe, QUIEN_INFORMA, type Catalogo } from "./catalogo";
import {
  afirma, corregir, diasDeLaSemana, diaSemana, esMenorDe, esPregunta, hablaDeUnChico, nombraSemana, leerDia, leerFranja, leerHora, leDuele, leerIntencion, niega, partes, pideOtras, quiereHacerse, saludaYPregunta,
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
  | "cual_turno" | "confirma_cancelar" | "datos_turno" | "ofrece_recepcion" | "dolor"
  /** Se le preguntó de qué tratamiento quiere el precio, o un detalle del que nombró. */
  | "precio_de" | "charla";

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
  /** Los próximos días con lugar, para ofrecerlos al preguntar el día. */
  dias?: string[];
  /** Pregunta que el bot no supo contestar y se ofreció pasar a recepción. */
  consulta?: string;
  /** Las últimas horas ofrecidas, para «la primera» o «la última». */
  ofrecidas?: string[];
  /** Se acaba de ofrecer un turno: un «dale» es que sí. */
  ofrecio?: boolean;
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
const MAPA = "https://maps.app.goo.gl/io7jboSPJLZv9Ldn9";
const HORARIO = "Atendemos de lunes a viernes de 8:00 a 19:00 y los sábados de 8:00 a 13:00. Los domingos está cerrado y en feriados puede cambiar.";
const PEDIR = "Pedir un turno";
const RECEPCION = "Hablar con recepción";
const MANANA = "Por la mañana";
const TARDE = "Por la tarde";
const OPCIONES_DOLOR = ["Es muy intenso", "Hinchazón o sangrado", PEDIR];
/** Preguntas que, sin respuesta cargada, van a recepción aunque nombren otra cosa. */
const SIEMPRE_RECEPCION = ["Promociones", "Duración", "Profesionales", "Especialistas", "Recordatorios"];
/** Lo que se puede contestar junto con otra cosa del mismo mensaje. */
const JUNTABLES: Intencion[] = ["pagos", "precio", "horarios", "ubicacion", "profesional", "telefono"];
const PASOS_DE_TURNO: Paso[] = ["tratamiento", "dia", "franja", "hora", "mismo", "nombre"];
/** Se responden sin perder la pregunta que estaba pendiente. */
const INFORMATIVAS: Intencion[] = ["pagos", "miedo", "caro", "precio", "horarios", "ubicacion", "tratamientos", "medicacion", "robot", "solo_consulta", "profesional", "telefono", "frecuente"];

export const enProcesoDeTurno = (e: Estado) => PASOS_DE_TURNO.includes(e.paso);
const enFranja = (hora: string, f?: Franja) => !f || f === "cualquiera" || (f === "manana") === hora < "12:00";
const cuando = (t: HoraLibre) => `${fechaLegible(t.fecha)}, ${t.hora}`;
const lista = (horas: string[]) => horas.map((h) => `• ${h}`).join("\n");

/** WhatsApp admite hasta diez opciones por lista: si hay más horas, siguen en otro mensaje. */
const MAX_LISTA = 10;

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
  const ofrecido = e.ofrecio;
  delete e.ofrecio;
  const r: Resultado = { estado: e, respuestas: [] };
  const variar = (...xs: string[]) => xs[(e.n! - 1) % xs.length];
  const decir = (t: string, botones?: string[]) => void r.respuestas.push(botones ? { texto: t, botones } : { texto: t });
  const avisar = (t: string) => void (r.aviso = r.aviso ? `${r.aviso} ${t}` : t);
  const nombrePila = () => (e.nombre ? `, ${e.nombre.split(" ")[0]}` : "");
  const limpiarTurno = () => {
    for (const k of ["accion", "interes", "motivo", "fecha", "franja", "pedida", "hora", "vistas", "dias", "consulta", "ofrecidas", "nombreListo", "turnos", "turno"] as const) delete e[k];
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
        return decir(variar("¡Claro que sí! 😊 Con mucho gusto te ayudamos a coordinar tu turno. ¿Para qué consulta o tratamiento necesitás venir?", "¡Con mucho gusto! 😊 Contame, ¿para qué tratamiento o consulta es el turno?"), ["Consulta general", "Limpieza dental", "Control ortodoncia"]);
      case "dia":
        return decir(variar("Perfecto. ¿Qué día te quedaría cómodo venir?", "¡Genial! ¿Qué día te vendría bien?"), e.dias?.map((d) => fechaLegible(d, "corto")));
      case "franja":
        return decir(variar("¿Preferís venir por la mañana o por la tarde?", "¿Te queda mejor a la mañana o a la tarde?"), [MANANA, TARDE]);
      case "mismo":
        return decir(`¿El turno es para ${e.nombre}?`, ["Sí", "Es otra persona"]);
      case "nombre":
        return decir(variar("¡Perfecto! ¿Me compartís tu nombre y apellido para registrar el turno?", "¡Buenísimo! ¿Me decís el nombre y apellido de quien se va a atender?"));
      case "dolor":
        return decir("¿El dolor es muy intenso, o tenés hinchazón o sangrado?", OPCIONES_DOLOR);
      case "confirma_cancelar":
        return decir(`¿Querés que cancele el turno del ${cuando(e.turno!)}?`, ["Sí, cancelar", "No, dejarlo"]);
      case "ofrece_recepcion":
        return decir("¿Querés que te comunique con recepción?", ["Sí, por favor", "No, gracias"]);
    }
  };

  /** Vuelve a la pregunta pendiente después de contestar otra cosa, sin repetir la exclamación. */
  const retomar = () => {
    if (e.paso === "hora") return decir("Volviendo a tu turno: ¿cuál de los horarios te queda mejor?");
    preguntar();
    const ultima = r.respuestas.at(-1)!;
    ultima.texto = ultima.texto.replace(/^(Perfecto\.|¡[^!]+!( 😊)?) /, "");
  };
  const mostrarDias = (dias: string[]) => {
    const pedidos = diasDeLaSemana(texto, s.hoy, dias);
    const lineas = (pedidos.length ? pedidos : dias).slice(0, 6).map((d) => `• ${fechaLegible(d)}`).join("\n");
    decir(pedidos.length ? `¡Sí! 😊 Tenemos lugar estos días:\n\n${lineas}` : `Para esos días no me queda lugar. Lo más próximo es:\n\n${lineas}`);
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
      const deEsaSemana = diasDeLaSemana(texto, s.hoy, dias);
      e.dias = (deEsaSemana.length ? deEsaSemana : dias).slice(0, 3);
      if (leerIntencion(texto) === "disponibilidad" || nombraSemana(texto)) {
        mostrarDias(dias);
        decir("¿Cuál te queda mejor?", e.dias.map((d) => fechaLegible(d, "corto")));
      } else preguntar();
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
        const horas = (f: Franja) => delDia.filter((h) => enFranja(h, f)).join(", ");
        decir(`${variar("¡Genial! 😊 ", "¡Dale! ")}Para el ${fechaLegible(e.fecha).toLowerCase()} tenemos libres estos horarios:\n\n☀️ Por la mañana: ${horas("manana")}\n\n🌙 Por la tarde: ${horas("tarde")}\n\nEscribime la hora que te quede mejor, o decime si preferís por la mañana o por la tarde.`, [MANANA, TARDE]);
        return r;
      }
      let aviso = "";
      let candidatas = delDia;
      if (e.pedida) {
        aviso = `A las ${e.pedida} no tengo lugar. `;
        const mitad: Franja = e.pedida < "12:00" ? "manana" : "tarde";
        candidatas = delDia.filter((h) => enFranja(h, mitad));
        if (candidatas.length === 0) candidatas = delDia;
        delete e.pedida;
      } else {
        candidatas = delDia.filter((h) => enFranja(h, e.franja));
        if (candidatas.length === 0) {
          aviso = `Para ese día ya no me queda lugar ${e.franja === "tarde" ? "a la tarde" : "a la mañana"}. `;
          candidatas = delDia;
        }
        let nuevas = candidatas.filter((h) => !e.vistas?.includes(h));
        if (nuevas.length === 0) nuevas = delDia.filter((h) => !e.vistas?.includes(h));
        if (nuevas.length === 0) {
          e.paso = "dia";
          delete e.fecha;
          delete e.franja;
          delete e.vistas;
          decir("Esos eran todos los horarios libres de ese día. ¿Querés que miremos otro día?");
          return r;
        }
        candidatas = nuevas;
      }
      e.vistas = [...(e.vistas ?? []), ...candidatas];
      e.ofrecidas = candidatas;
      e.paso = "hora";
      decir(`${aviso || variar("¡Genial! 😊 ", "¡Dale! ")}Para el ${fechaLegible(e.fecha).toLowerCase()} ${candidatas.length === 1 ? "tengo este horario" : "tenemos libres estos horarios"}:\n\n${lista(candidatas)}\n\n${candidatas.length === 1 ? "¿Te sirve?" : "¿Cuál te queda mejor?"}`, candidatas.slice(0, MAX_LISTA));
      for (let n = MAX_LISTA; n < candidatas.length; n += MAX_LISTA) decir(`Para elegir desde las ${candidatas[n]}, tocá acá:`, candidatas.slice(n, n + MAX_LISTA));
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
    const ficha = `📅 Fecha: ${fechaLegible(t.fecha)}\n🕒 Hora: ${t.hora}\n👤 Paciente: ${t.nombre}\n🦷 Motivo: ${e.interes ?? t.tratamiento}\n📍 ${DIRECCION}\n🗺️ ${MAPA}`;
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
    decir(`¡Por supuesto! 😊 Podemos buscar otro horario que te quede mejor. Tu turno del ${cuando(e.turno!)} sigue guardado hasta que elijas el nuevo.`);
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
      decir(`${turnos ? "No encuentro un turno sacado desde este número. " : accion === "cancelar" ? "¡Claro! No hay problema. 😊 " : "¡Por supuesto! 😊 "}Para localizarlo y ayudarte, ¿me confirmás el nombre del paciente y el día y la hora del turno?`);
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
  const informar = (i: Intencion, dicho = texto): void => {
    const t = leerTratamiento(dicho, s.catalogo);
    if (t && t.agenda !== CONSULTA && !t.aclarar) e.interes = t.nombre;
    r.estadoCrm ??= enProcesoDeTurno(e) ? undefined : e.interes ? "Interesado" : "Consulta identificada";
    const ofrecer = enProcesoDeTurno(e) ? undefined : [PEDIR, RECEPCION];
    switch (i) {
      case "frecuente":
        return decir(leerPregunta(dicho, s.catalogo)?.respuesta ?? "", ofrecer);
      case "profesional":
        return decir("Los turnos que se piden por acá son con la Dra. Morínigo 😊.", ofrecer);
      case "telefono":
        return decir(`📞 Podés llamar a la clínica al ${TELEFONO_CLINICA}. También te puedo ayudar por acá.`, ofrecer);
      case "horarios":
        if (ofrecer) e.ofrecio = true;
        return decir(`¡Claro! 😊 ${HORARIO}${ofrecer ? " ¿Querés que también revisemos la disponibilidad de turnos?" : ""}`, ofrecer);
      case "ubicacion":
        return decir(`¡Por supuesto! 😊 📍 Estamos en ${DIRECCION}.\n\n🗺️ Cómo llegar: ${MAPA}\n\n🕗 ${HORARIO}`, ofrecer);
      case "pagos": {
        const otra = /\b(qr|giros?|cuantas cuotas|sin interes(es)?|tigo money|billetera)\b/.exec(corregir(dicho))?.[0];
        if (otra) avisar(`Pregunta del paciente: ${dicho.trim().slice(0, 120)}`);
        return decir(`¡Claro! 😊 Podés pagar en efectivo, con tarjeta de débito o crédito, por transferencia bancaria o con un plan de pagos en cuotas. También hay créditos personales.${otra ? ` Lo que me preguntás puntualmente te lo informa ${QUIEN_INFORMA}.` : ""} 💳`, ofrecer);
      }
      case "miedo":
        return decir("Te entiendo perfectamente ❤️. A muchas personas les pasa lo mismo, y queremos que te sientas tranquilo/a desde el primer momento. Podés empezar con una consulta y contarle al profesional lo que te preocupa, con calma.", ofrecer);
      case "caro":
        return decir("Te entiendo. Si querés, podemos consultar las alternativas de pago disponibles en la clínica. Trabajamos con efectivo, tarjetas de débito y crédito, transferencia y planes de pago en cuotas.", ofrecer);
      case "robot":
        return decir("Soy la recepcionista virtual de la clínica 😊. Te puedo ayudar con turnos y consultas, y si preferís hablar con una persona, te paso con recepción.", ofrecer);
      case "medicacion":
        return decir("Eso te lo tiene que indicar un profesional después de revisarte: por acá no puedo recomendarte medicamentos ni remedios. Si el dolor es fuerte, avisame y te paso enseguida con recepción.", ofrecer);
      case "solo_consulta":
        return decir("¡Claro que sí! 😊 Preguntame todo lo que necesites.");
      case "precio": {
        const de = t ?? s.catalogo.tratamientos.find((x) => x.nombre === e.interes);
        const precio = de && precioDe(de, s.catalogo);
        if (!de && s.catalogo.precios.length && !porAveriguar(dicho) && !enProcesoDeTurno(e)) {
          e.paso = "precio_de";
          return decir("¡Claro! 😊 Decime qué tratamiento te interesa y te comparto la información que tenemos disponible.");
        }
        if (precio && !enProcesoDeTurno(e)) e.ofrecio = true;
        if (precio) return decir(`¡Claro! 😊 El costo de ${de.nombre.toLowerCase()} es de ${precio}.${enProcesoDeTurno(e) ? "" : " ¿Querés que te ayude a coordinar una consulta?"}`, ofrecer);
        if (enProcesoDeTurno(e)) {
          avisar(`Quiere saber un precio${de ? `: ${de.nombre}` : ""}.`);
          return decir(`El costo${de ? ` de ${de.nombre.toLowerCase()}` : ""} te lo informa ${QUIEN_INFORMA}.`);
        }
        e.paso = "ofrece_recepcion";
        return decir(`Los costos te los informa ${QUIEN_INFORMA} 😊. ¿Querés que te comunique con la secretaria, o preferís pedir un turno?`, [RECEPCION, PEDIR]);
      }
      default: {
        if (t?.respuesta && !enProcesoDeTurno(e) && !/\b(que es|que son|como es|en que consiste|para que sirve|explic\w+)\b/.test(corregir(dicho))) {
          if (t.charla) {
            e.paso = "charla";
            e.motivo = t.agenda ?? CONSULTA;
          } else if (!t.aclarar) e.ofrecio = true;
          const tecnica = /\b(laser|invisalign|alineador(es)?|retenedor(es)?|profunda|invisibles?|removibles?|fijas?)\b/.exec(corregir(dicho))?.[0];
          if (tecnica) avisar(`Pregunta del paciente: ${dicho.trim().slice(0, 120)}`);
          return decir(tecnica ? t.respuesta.replace(/ (¿[^¿]*)$/, ` Si trabajamos puntualmente con eso («${tecnica}»), te lo confirma recepción. $1`) : t.respuesta, t.charla ? t.botones : t.botones ?? ofrecer);
        }
        if (t) return decir(`${t.descripcion}\n\nEl profesional te explica en la consulta si es lo indicado para vos.`, ofrecer);
        const otro = porAveriguar(dicho);
        if (otro && enProcesoDeTurno(e)) avisar(`Pregunta del paciente: ${dicho.trim().slice(0, 120)}`);
        if (otro) return decir(`Sobre ${otro}, prefiero que te lo confirme recepción para darte la información correcta. También podés venir a una consulta y el profesional te orienta.`, ofrecer);
        const nombres = s.catalogo.tratamientos.filter((x) => x.agenda !== CONSULTA && x.agenda !== "Control de ortodoncia" && !x.soloEvaluar).map((x) => `• ${x.nombre}`);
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

  /** «¿Qué días tienen lugar?» sin haber dicho para qué: contesta y sigue con el pedido. */
  const disponibilidad = async (): Promise<Resultado> => {
    let dias: string[];
    try {
      dias = [...new Set((await s.libres(CONSULTA)).map((l) => l.fecha))];
    } catch {
      return fallaAgenda();
    }
    e.accion ??= "pedir";
    if (!dias.length) return avanzar();
    r.estadoCrm = "Pendiente de agendamiento";
    anotar();
    if (e.fecha === "cualquiera") delete e.fecha;
    if (e.fecha && dias.includes(e.fecha)) decir(`¡Sí! 😊 Para el ${fechaLegible(e.fecha).toLowerCase()} tenemos lugar.`);
    else if (e.fecha) {
      decir(`Para el ${fechaLegible(e.fecha).toLowerCase()} no tenemos lugar. Lo más próximo es:\n\n${dias.slice(0, 4).map((d) => `• ${fechaLegible(d)}`).join("\n")}`);
      delete e.fecha;
    } else mostrarDias(dias);
    e.paso = "tratamiento";
    decir("¿Para qué sería el turno?", ["Consulta general", "Limpieza dental", "Control ortodoncia"]);
    return r;
  };
  const urgencia = (grave: boolean) => {
    decir(grave
      ? `🚨 Por lo que me contás, andá ahora mismo a urgencias del hospital más cercano, no esperes una respuesta por acá. También podés llamar a la clínica: ${TELEFONO_CLINICA}. Ya le aviso a recepción.`
      : `Lamento que estés pasando por esto. Ya le aviso a recepción para que lo vean cuanto antes. Lo más rápido es que llames a la clínica: ${TELEFONO_CLINICA}.\n\nSi te cuesta respirar o tragar, el sangrado no para o se te hincha la cara o el cuello, andá de inmediato a urgencias del hospital más cercano.`);
    return derivar(grave ? "🚨 URGENCIA GRAVE: contactar YA al paciente." : "🚨 URGENCIA: contactar al paciente cuanto antes.");
  };
  const pasarAPersona = (aviso = "Pidió hablar con una persona.") => {
    decir(variar(
      "¡Por supuesto! 😊 Vamos a derivar tu conversación a nuestro equipo de recepción para que puedan ayudarte personalmente. Si querés, ya podés dejar escrito lo que necesitás.",
      "¡Claro que sí! 😊 Le paso tu consulta a recepción para que te ayuden personalmente. Te van a responder por acá en horario de atención.",
    ));
    return derivar(aviso);
  };
  /** Pregunta sin respuesta autorizada: la contesta recepción. */
  const preguntarARecepcion = (reservada = false) => {
    const pregunta = texto.trim().slice(0, 120);
    if (enProcesoDeTurno(e)) {
      decir(reservada ? `Eso te lo informa ${QUIEN_INFORMA}. Ya le dejo anotada tu pregunta 😊.` : "Esa pregunta te la responde recepción, así te damos la información correcta. Ya se la dejo anotada 😊.");
      r.aviso = `Pregunta del paciente: ${pregunta}`;
      retomar();
      return r;
    }
    e.consulta = pregunta;
    e.paso = "ofrece_recepcion";
    decir(reservada ? `Eso te lo informa ${QUIEN_INFORMA} 😊. ¿Querés que le pase tu pregunta a la secretaria?` : "Esa consulta prefiero que te la responda recepción, así te damos la información correcta. ¿Querés que les pase tu pregunta?", ["Sí, por favor", "No, gracias"]);
    return r;
  };
  const noEntendi = () => {
    e.fallos = (e.fallos ?? 0) + 1;
    if (e.fallos >= 3) return pasarAPersona("El bot no entendió la consulta: leer los últimos mensajes.");
    if (esPregunta(texto)) return preguntarARecepcion();
    if (e.fallos === 2) {
      decir("Disculpá, no estoy logrando entenderte 😔. ¿Querés que te pase con recepción para que te ayuden personalmente?", ["Sí, por favor", "No, gracias"]);
      if (e.paso === "libre") {
        e.consulta = texto.trim().slice(0, 120);
        e.paso = "ofrece_recepcion";
      }
      return r;
    }
    decir(variar("Disculpá, no llegué a entenderte bien.", "Perdón, creo que no te entendí."));
    if (e.paso === "libre") decir("Te puedo ayudar con turnos, precios, tratamientos, horarios o la ubicación. ¿Qué necesitás?", [PEDIR, RECEPCION]);
    else if (e.paso === "dia") decir("¿Qué día te gustaría venir? Podés decirme, por ejemplo, «el viernes», «el 15» o «qué días tienen lugar».", e.dias?.map((d) => fechaLegible(d, "corto")));
    else if (e.paso === "hora") decir("¿Qué horario te queda mejor? Podés tocar uno de los de arriba o decirme si querés ver otros.");
    else if (e.paso === "cual_turno") decir("¿Cuál de los turnos es? Decime el día.");
    else preguntar();
    return r;
  };

  const saludar = () => {
    if (primera && r.respuestas[0] && !r.respuestas[0].texto.startsWith("¡Hola")) r.respuestas[0].texto = `¡Hola! 😊 ${r.respuestas[0].texto.replace(/^(.{0,30}?) 😊/, "$1")}`;
    return r;
  };

  const conDolor = () => {
    e.paso = "dolor";
    decir("Lamento que estés pasando por eso ❤️. ¿El dolor es muy intenso o tenés también hinchazón o sangrado? Vamos a dar prioridad a tu consulta y comunicar tu situación a recepción.", OPCIONES_DOLOR);
    r.estadoCrm = "Consulta identificada";
    r.aviso = "Paciente con dolor: darle prioridad.";
    return r;
  };

  // ---------- Qué hacer con este mensaje ----------
  let i = leerIntencion(texto);
  // En medio de un pedido, «otro horario» o «cambiar para el lunes» es sobre lo que está eligiendo.
  if (i === "reprogramar" && enProcesoDeTurno(e) && !/\b(turno|cita)\b/.test(corregir(texto))) {
    i = null;
    if (e.motivo && !(e.paso === "hora" && pideOtras(texto))) {
      for (const k of ["fecha", "hora", "pedida", "vistas"] as const) delete e[k];
      anotar();
      return avanzar();
    }
  }
  // El dolor va antes que el turno o el precio que pida en el mismo mensaje.
  if ((i === "turno" || i === "disponibilidad" || i === "precio") && !enProcesoDeTurno(e) && e.paso !== "dolor" && e.paso !== "charla" && leDuele(texto)) {
    const interes = e.interes;
    limpiarTurno();
    if (i === "precio") e.interes = interes;
    else anotar();
    conDolor();
    return saludar();
  }
  const frecuente = !i || ["precio", "profesional", "telefono", "tratamientos", "horarios", "solo_consulta", "disponibilidad", "mi_turno"].includes(i) ? leerPregunta(texto, s.catalogo) : null;
  const sinRespuesta = Boolean(frecuente && !frecuente.respuesta && (!i || SIEMPRE_RECEPCION.includes(frecuente.nombre)));
  // «¿Cuánto sale la limpieza para niños?» sigue siendo un precio, y «¿hay turno para mi nene?», un turno.
  if (frecuente?.respuesta && (frecuente.nombre === "Promociones" || (i !== "precio" && i !== "disponibilidad"))) i = "frecuente";
  if (i === "urgencia_grave" || i === "urgencia") return urgencia(i === "urgencia_grave");

  if (esMenorDe(EDAD_MINIMA, texto) && i !== "persona" && i !== "queja" && i !== "baja" && i !== "cancelar" && i !== "mi_turno") {
    const conTurno = enProcesoDeTurno(e);
    limpiarTurno();
    decir(`Atendemos a partir de los ${EDAD_MINIMA} años, así que por ahora no podemos darle un turno acá.${i === "dolor" || leDuele(texto) ? " Si tiene dolor, conviene que lo vea cuanto antes un odontopediatra o un centro de salud." : " Para su edad, lo ideal es un odontopediatra."}${conTurno ? " No dejé ningún turno guardado." : ""}`, [RECEPCION]);
    return saludar();
  }

  // Lo que se estaba preguntando va antes que las palabras clave.
  const cortesia = /^((muchas )?gracias( por \w+( \w+)?)?|ok|okey|dale|listo|perfecto|genial|bueno|esta bien|chau|adios|nos vemos|hasta luego)$/.test(corregir(texto));
  if (e.paso === "nombre" && !esPregunta(texto) && !cortesia) {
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
  const pendiente = e.consulta ? `Pregunta del paciente: ${e.consulta}` : `Quiere saber un precio${e.interes ? `: ${e.interes}` : ""}.`;
  if (i === "persona") return pasarAPersona(e.paso === "ofrece_recepcion" ? pendiente : undefined);
  // Se le acaba de ofrecer recepción porque no se lo entendió dos veces.
  if (enProcesoDeTurno(e) && e.fallos === 2 && afirma(texto)) return pasarAPersona("El bot no entendió la consulta: leer los últimos mensajes.");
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
    if (i === "cancelar" && enProcesoDeTurno(e) && /\bno (voy a |vamos a )?p(ued|od)/.test(corregir(texto))) {
      for (const k of ["fecha", "hora", "pedida", "franja", "vistas"] as const) delete e[k];
      return avanzar();
    }
    if (i === "cancelar" && enProcesoDeTurno(e) && !/\b(mi|el|un) (turno|cita)/i.test(texto)) {
      limpiarTurno();
      decir("No hay problema, lo dejamos acá 😊. Cuando quieras retomarlo, escribime.");
      return { ...r, estadoCrm: "Interesado" };
    }
    return buscarTurnos(i);
  }
  if (i === "mi_turno" && !sinRespuesta) return buscarTurnos(undefined);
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
    if (afirma(texto)) return pasarAPersona(pendiente);
    if (niega(texto)) {
      e.paso = "libre";
      decir("¡Está bien! 😊 Si necesitás algo más, acá estoy.");
      return r;
    }
    e.paso = "libre";
    delete e.consulta;
  }
  // Varias preguntas en un mensaje: se contestan todas, y el turno al final.
  if (!enProcesoDeTurno(e) && i !== "dolor" && e.paso !== "dolor" && e.paso !== "charla") {
    const pedidos = partes(texto).flatMap((p): { p: string; x: Intencion | "recepcion" }[] => {
      const f = leerPregunta(p, s.catalogo), x = leerIntencion(p);
      if (f?.respuesta) return [{ p, x: "frecuente" }];
      if (f && (!x || SIEMPRE_RECEPCION.includes(f.nombre))) return [{ p, x: "recepcion" }];
      if (x === "turno" || x === "disponibilidad") return [{ p, x: "turno" }];
      return x && JUNTABLES.includes(x) ? [{ p, x }] : [];
    }).filter((a, n, todos) => a.x === "frecuente" || a.x === "recepcion" || todos.findIndex((b) => b.x === a.x) === n);
    if (new Set(pedidos.map((a) => a.x)).size > 1) {
      const nombrado = leerTratamiento(texto, s.catalogo);
      const interes = nombrado && !nombrado.aclarar && nombrado.agenda !== CONSULTA ? nombrado.nombre : e.interes;
      limpiarTurno();
      e.interes = interes;
      const conTurno = pedidos.some((a) => a.x === "turno");
      if (conTurno) Object.assign(e, { accion: "pedir", paso: "tratamiento" });
      // El precio va último porque puede terminar en una pregunta.
      for (const { p, x } of [...pedidos.filter((a) => a.x !== "precio"), ...pedidos.filter((a) => a.x === "precio")]) {
        if (x === "turno") continue;
        if (x === "recepcion") {
          decir(`Sobre «${p.slice(0, 60)}», te informa la secretaria. Ya se lo dejo anotado 😊.`);
          avisar(`Pregunta del paciente: ${p.slice(0, 120)}`);
        } else informar(x, p);
      }
      r.respuestas.forEach((x, n) => {
        if (n > 0) x.texto = x.texto.replace(/^¡(Claro|Por supuesto)! 😊 /, "");
        if (n < r.respuestas.length - 1) delete x.botones;
      });
      if (conTurno) {
        anotar(true);
        if (!e.motivo && interes) e.motivo = s.catalogo.tratamientos.find((t) => t.nombre === interes)?.agenda ?? CONSULTA;
        await avanzar();
      }
      return saludar();
    }
  }
  if (sinRespuesta) {
    preguntarARecepcion(["Promociones", "Especialistas"].includes(frecuente!.nombre));
    return saludar();
  }
  if (e.paso === "precio_de") {
    e.paso = "libre";
    if (leerTratamiento(texto, s.catalogo) || porAveriguar(texto)) {
      informar("precio");
      return r;
    }
  }
  if (e.paso === "charla") {
    // Contesta un detalle («hace un año», «tradicionales», «no me duele») y se sigue con el turno.
    const de = s.catalogo.tratamientos.find((t) => t.nombre === e.interes);
    if (de?.charla === "dolor" && !/^no\b/.test(corregir(texto)) && (afirma(texto) || i === "dolor")) i = "dolor";
    else if (!i || i === "ok" || i === "turno" || leerTratamiento(texto, s.catalogo) === de || /^no me (duele|molesta)/.test(corregir(texto))) return avanzar();
    delete e.motivo;
    e.paso = "libre";
  }
  if (e.paso === "dolor") {
    const t = corregir(texto);
    if (i === "turno" || leerDia(texto, s.hoy) || niega(texto) || /\b(poco|leve|soportable|a veces)\b/.test(t)) {
      e.motivo = CONSULTA;
      anotar();
      return avanzar();
    }
    if (afirma(texto) || /\b(fuerte|intenso|hincha\w*|sangr\w+|inflam\w+|las dos|ambas)\b/.test(t)) return urgencia(false);
    e.paso = "libre";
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
  // «¿Qué horarios tienen?» con el día ya elegido son las horas libres de ese día.
  if (enProcesoDeTurno(e) && e.fecha && e.motivo && ["franja", "hora", "nombre", "mismo"].includes(e.paso) && (i === "disponibilidad" || (i === "horarios" && e.paso !== "nombre" && e.paso !== "mismo")) && !(e.paso === "hora" && pideOtras(texto) && !/\bdias?\b/.test(corregir(texto))) && !leerDia(texto, s.hoy)) {
    delete e.hora;
    if (/\bdias?\b/.test(corregir(texto)) || nombraSemana(texto)) for (const k of ["fecha", "franja", "pedida"] as const) delete e[k];
    else e.franja = leerFranja(texto) ?? e.franja ?? "cualquiera";
    delete e.vistas;
    return avanzar();
  }
  // Una consulta en medio del pedido se contesta y se retoma la pregunta.
  const quiereOtras = e.paso === "hora" && pideOtras(texto) && !leerHora(texto);
  if (enProcesoDeTurno(e) && !quiereOtras && i && INFORMATIVAS.includes(i) && !(e.paso === "tratamiento" && i === "tratamientos")) {
    informar(i);
    retomar();
    return r;
  }
  if (enProcesoDeTurno(e) && i === "dolor") return conDolor();
  if (enProcesoDeTurno(e) && i === "saludo" && !leerDia(texto, s.hoy) && !leerTratamiento(texto, s.catalogo) && !esPregunta(texto.replace(/[¿?]/g, ""))) {
    decir("¡Hola! 😊 Sigamos con tu turno.");
    retomar();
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
    if (!entendio && (i === "disponibilidad" || nombraSemana(texto)) && (e.paso === "dia" || e.paso === "tratamiento")) {
      if (e.motivo) return avanzar();
      return disponibilidad();
    }
    if (entendio && e.paso !== "nombre" && e.paso !== "mismo") {
      e.fallos = 0;
      return avanzar();
    }
    if (entendio && (leerDia(texto, s.hoy) || leerHora(texto))) return avanzar();
    if (e.paso === "tratamiento" && /^(es |ser[ií]a )?para (m[ií]|mis?|un|una|el|la|[eé]l|ella|nosotros)(?![a-zá-ú])/i.test(texto.trim())) {
      decir(`${hablaDeUnChico(texto) ? `¡Perfecto! 😊 Te cuento que atendemos a partir de los ${EDAD_MINIMA} años.` : "¡Perfecto! 😊"} ¿Y qué necesita: una consulta general, una limpieza u otro tratamiento?`, ["Consulta general", "Limpieza dental", "Control ortodoncia"]);
      return r;
    }
    if (e.paso === "tratamiento" && !i && texto.trim().length > 2 && texto.length <= 80 && !niega(texto) && !esPregunta(texto)) {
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
    if (i === "gracias" || i === "ok") {
      if (i === "gracias") decir("¡A vos! 😊");
      retomar();
      return r;
    }
    if (porAveriguar(texto)) {
      informar("tratamientos");
      retomar();
      return r;
    }
    return noEntendi();
  }

  // ---------- Conversación libre ----------
  e.fallos = i || leerTratamiento(texto, s.catalogo) || porAveriguar(texto) ? 0 : e.fallos;
  const nombraTratamiento = leerTratamiento(texto, s.catalogo) || porAveriguar(texto);
  if (i === "disponibilidad" && !nombraTratamiento && !e.interes) {
    limpiarTurno();
    await disponibilidad();
    return saludar();
  }
  const soloSaluda = i === "saludo" && !nombraTratamiento && !saludaYPregunta(texto);
  if (i === "turno" || i === "disponibilidad" || (nombraTratamiento && quiereHacerse(texto) && (!leerTratamiento(texto, s.catalogo)?.respuesta || leerDia(texto, s.hoy) || leerHora(texto)) && (!i || i === "saludo" || i === "tratamientos"))) {
    const interes = nombraTratamiento ? undefined : e.interes;
    limpiarTurno();
    e.accion = "pedir";
    if (interes) {
      // Ya había preguntado por ese tratamiento: no se lo volvemos a pedir.
      e.interes = interes;
      e.motivo = s.catalogo.tratamientos.find((t) => t.nombre === interes)?.agenda ?? CONSULTA;
      decir(`¡Claro que sí! 😊 Busquemos un turno por ${interes.toLowerCase()}.`);
    }
    if (hablaDeUnChico(texto)) decir(`Te cuento que atendemos a partir de los ${EDAD_MINIMA} años 😊.`);
    anotar(true);
    // «Quiero que me vea la doctora»: es una consulta, no hace falta preguntar para qué.
    if (!e.motivo && /\b(doctora|dra|dentista|odontolog[oa]|revis\w+|chequeo|que me (vean?|atiendan?)|una consulta)\b/.test(corregir(texto))) e.motivo = CONSULTA;
    await avanzar();
    return saludar();
  }
  if (i === "dolor") {
    conDolor();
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
  if (soloSaluda || (primera && !i && !esPregunta(texto))) {
    decir(primera
      ? "¡Hola! 😊 ¡Bienvenido/a a Clínica Odontológica San Fernando! Es un gusto saludarte. Contame, ¿en qué podemos ayudarte?"
      : variar(`¡Hola de nuevo${nombrePila()}! 😊 ¿En qué te puedo ayudar?`, `¡Hola${nombrePila()}! Contame, ¿qué necesitás? 😊`));
    r.estadoCrm = "En conversación";
    return r;
  }
  if (i === "gracias" || i === "despedida") {
    decir(variar(`¡A vos${nombrePila()}! 😊 Cualquier cosa que necesites, escribinos.`, "¡Con mucho gusto! 😊 Que tengas un lindo día."));
    return r;
  }
  if (ofrecido && (i === "ok" || afirma(texto))) {
    if (!e.interes) return disponibilidad();
    e.motivo = s.catalogo.tratamientos.find((t) => t.nombre === e.interes)?.agenda ?? CONSULTA;
    return avanzar();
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
  noEntendi();
  return saludar();
}

export const SEGUIMIENTO = "¡Hola! 😊 Queríamos saber si todavía te gustaría coordinar tu turno. Estamos para ayudarte.";
