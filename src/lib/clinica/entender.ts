/**
 * Entiende lo que escribe el paciente con reglas propias, sin IA: intención,
 * día, turno del día y hora. Todo trabaja sobre texto en minúsculas y sin tildes.
 */
export const normalizar = (t: string) =>
  t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[¿?¡!,;"“”*_]+/g, " ").replace(/\s+/g, " ").trim();

/** Abreviaturas y errores frecuentes, de la lista de la clínica. */
const EQUIVALE: Record<string, string> = Object.fromEntries(
  `que: q k ke qe | por que: xq pq xk | por: x | por favor: xfa xfavor porfa porfis | de: d | me: m | tambien: tmb tb tbn | cuando: cdo cuand kuando
  | cuanto: cto cuant kuanto cunto | despues: dsp dps | gracias: grax grcs | fin de semana: finde | como: cmo | donde: dnd dnde | esta: sta | estoy: toy | tratamiento: tratamieto | ok: oki okis okay | chau: chao chaito | hola: ola hla holi holis olaa wenas
  | quiero: kiero qiero quero kero | necesito: nesecito nesesito nececito nesito necsito | turno: tuno tunro turn turnito | cita: sita citas
  | doctora: doc doctor dtra dr | precio: presio presios | vale: bale | limpieza: limpiesa linpiesa | brackets: braket brakets braketts bracket braces brakes braquets
  | ortodoncista: ortodonsista | blanqueamiento: blanquiamiento blanqueo blankeamiento | hinchada: inchada inchado hinchado | hinchazon: inchason inchazon hinchason
  | encia: ensia encias ensias | endodoncia: endodonsia endodoncias | caries: carie caires karies | muela: muel | direccion: dire direcion | ubicacion: ubicasion ubi | horario: horaro orario
  | recepcion: resepcion resepsion | disponibilidad: disponivilidad | extraccion: extracion extraxion estraccion | nuestra: ntra`
    .split("|").flatMap((l) => { const [bien, mal] = l.split(":"); return mal.trim().split(/\s+/).map((m) => [m, bien.trim()]); }),
);
const PALABRAS = `turno turnos consulta doctora dentista odontologo horario horarios lunes miercoles jueves viernes sabado domingo manana limpieza precio precios
  cuesta direccion ubicacion urgencia cancelar reprogramar disponible disponibles disponibilidad espacio implante implantes ortodoncia blanqueamiento protesis
  tratamiento tratamientos recepcion secretaria tarjeta transferencia atienden agendar gracias quiero necesito cuando cuanto muela extraccion brackets
  hinchada caries persona`.split(/\s+/);
/** Palabras correctas que se parecen a una de las de arriba. */
const BIEN_ESCRITAS = new Set("preciso cuenta cuentan consultar consultas consulto atiende atender atiendan cuestan personal cuantos cuantas quieres quiere agenda agendas cancela cancelo despacio precisa urgencias tarjetas".split(" "));

/** ¿Se convierten una en otra con un solo error de tipeo? */
function unError(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const ra = a.slice(i), rb = b.slice(i);
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1) ||
    (ra.length > 1 && ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2));
}

/** Texto normalizado, sin abreviaturas ni errores de tipeo en las palabras que importan. */
export const corregir = (texto: string) =>
  normalizar(texto).replace(/([a-z])\1{2,}/g, "$1").split(" ").map((cruda) => {
    const p = cruda.replace(/^[.:]+|[.:]+$/g, "").replace(/^(hola|buenas|muela)[as]$/, "$1");
    if (Object.hasOwn(EQUIVALE, p)) return EQUIVALE[p];
    if (p.length < 5 || BIEN_ESCRITAS.has(p) || PALABRAS.includes(p)) return p;
    const parecidas = PALABRAS.filter((x) => unError(p, x));
    return parecidas.length === 1 ? parecidas[0] : p;
  }).join(" ");

/** Pregunta algo, aunque no sepamos qué. */
export const esPregunta = (texto: string) =>
  /[¿?]/.test(texto) ||
  /^((hola|buenas|buen dia|buenas tardes|buenos dias|y|pero|disculpa|perdon|una consulta|una pregunta) )*(a |con |de |para |por |en )?(que|cual|cuales|cuando|cuanto|cuantos|cuantas|como|donde|quien|quienes|tienen|tenes|hacen|atienden|aceptan|puedo|se puede|hay|trabajan|saben|pueden|podes|necesito saber|quiero saber|quisiera saber|queria saber)\b/.test(corregir(texto));

/** «Hola, ¿tienen estacionamiento?» no es solo un saludo; «hola, ¿qué tal?» sí. */
export const saludaYPregunta = (texto: string) => {
  const resto = corregir(texto).replace(/^((hola|holis|buenas|buenos|buen|dias?|tardes|noches|que tal|como (estas?|estan|andas|va)|todo bien|disculpa|perdon) ?)+/, "");
  return resto.split(" ").length > 1 && (/[¿?]/.test(texto) || esPregunta(resto));
};

export type Intencion =
  | "frecuente" | "disponibilidad" | "profesional" | "telefono"
  | "urgencia_grave" | "urgencia" | "dolor" | "baja" | "queja" | "robot" | "persona"
  | "pagos" | "cancelar" | "reprogramar" | "mi_turno" | "medicacion" | "miedo" | "sin_tiempo"
  | "caro" | "pensarlo" | "solo_consulta" | "precio" | "turno" | "horarios" | "ubicacion"
  | "tratamientos" | "despedida" | "gracias" | "menu" | "saludo" | "ok";

const DIENTE = "(diente|dientes|muela|muelas|boca|cara|mandibula|labio|encia|encias)";
/** En orden: la primera que coincide gana. Lo más delicado va antes. */
const REGLAS: [Intencion, RegExp][] = [
  ["urgencia_grave", /\b(no puedo|no puede|dificultad|me cuesta|le cuesta|cuesta|problemas?) (\w+ ){0,3}(respirar|tragar)|\b(me|se) (estoy |esta )?ahog|sangr\w* (\w+ ){0,3}(no para|no se detiene|no deja|abundante|much[oa]|sin parar)|(no para|no deja) de sangrar|much[oa] sangr|(hinch|inflam)\w* (\w+ ){0,4}(cara|cuello|garganta|ojo)|(cara|cuello|garganta) (\w+ ){0,3}(hinch|inflam)|golpe (\w+ ){0,3}cabeza/],
  ["urgencia", new RegExp(`\\b(urgencia|urgente|emergencia)\\b|dolor (\\w+ ){0,2}(fuerte|intenso|insoportable|terrible|horrible)|(much|muchisim)o dolor|\\b(me|le) duele (\\w+ ){0,3}(mucho|muchisimo|demasiado|fuerte)|no (aguanto|soporto|puedo dormir)|\\b(tengo|esta|tiene) (\\w+ ){0,3}(hinchad|inflamad|infectad)|\\b(infeccion|pus|flemon|absceso)\\b|hinchazon|estoy (\\w+ )?(hinchad|inflamad)|encias? (\\w+ )?(hinchad|inflamad)|golpee|\\b(me|le) sangran?\\b|estoy sangrando|\\bsangrado\\b|\\btraumatismo\\b|(me cai|se cayo|un golpe|accidente)|(salio|aflojo|cayo) (\\w+ ){0,2}${DIENTE}`)],
  ["baja", /no (quiero|deseo) (\w+ ){0,2}(mensajes|publicidad|promociones)|no me (escriban|manden|envien|escribas|contacten)|dej(en|a) de (escribir|mandar|enviar)|darme? de baja|\bstop\b/],
  ["queja", /\b(queja|quejarme|reclamo|reclamar|denuncia|estafa|pesim[oa]|maltrat\w+)\b|mala (atencion|experiencia)|me atendieron mal|muy mal(a)? (servicio|atencion)/],
  ["robot", /\b(sos|eres|es|estoy hablando con|hablo con) (un |una |el |la )?(robot|bot|maquina|persona|humano|ia|inteligencia)\b/],
  // Pedir una persona va antes que lo que quiera hacer con ella.
  ["persona", /\b(hablar|comunic\w+|pasame) (\w+ ){0,4}(persona|alguien|humano|recepcion|secretaria|doctora?|dra?|encargad[oa]|asesora?|operadora?)\b|atencion al cliente|\b(necesito|quiero) (un |una )?(persona|humano|operadora?)\b|atender (\w+ )?(alguien|una persona)\b/],
  ["pagos", /\bpagar\b|\bpor partes\b|\bgiros?\b|\b(tarjetas?|debito|transferencia|efectivo|cuotas|financ\w+|credito|qr)\b|(forma|medio|metodo|alternativa)s? de pago|como (se )?(pago|paga|abono)/],
  ["reprogramar", /\b(reprogram|reagend)\w*|(cambiar|mover|pasar|postergar|correr|adelantar) (\w+ ){0,3}(turno|cita|consulta|hora|horario|fecha|dia)\b|\b(puedo|quiero|necesito|podria) (\w+ )?cambiar\w* (para|al|a)\b|\b(quiero|puedo|necesito) pasar\w* para\b|\b(necesito|quiero|prefiero) otr[oa] (horario|hora|dia|fecha)|(quiero|puedo|prefiero) (ir|pasar) (\w+ ){0,3}(otro dia|en vez)|\ben vez del?\b|no puedo (ir )?a es[ae] hora|me cambiaron (el|los) horarios?/],
  ["cancelar", /\b(cancelar|cancelo|cancela|cancelen|anular|suspender)\b|no (voy a |vamos a )?(poder|puedo|podre|podemos) (ir|asistir|llegar)\b|me surgio (un|una) \w+|dar de baja (\w+ )?(turno|cita)/],
  ["mi_turno", /(cuando|a que hora|que dia) (\w+ ){0,2}(es|era|tengo|tenia) (\w+ ){0,2}(turno|cita|consulta)|\b(mi|mis) (turnos?|citas?)\b|(tengo|tenia) (un |una )?(turno|cita) (agendad|para|manana|hoy|el)|confirm\w+ (mi |el )?(turno|cita)|ya tengo (un |una )?(turno|cita)|\bmi horario\b|(llego|recibi) (\w+ ){0,2}confirmacion|\brecuerdan (\w+ )?(turno|cita)/],
  ["persona", /\b(atienda|atiendan) (\w+ ){0,2}(persona|alguien|humano)\b|\b(hablar|comunic\w+|pasame|contactar\w*) (\w+ ){0,4}(persona|alguien|humano|recepcion|secretaria|doctora?|dra?|encargad[oa]|asesora?|operadora?)\b|\b(recepcion|secretaria|asesora?|operadora?|encargad[oa])\b|necesito ayuda|^(una )?(persona|humano)( real)?$|no quiero (\w+ ){0,4}(bot|robot|maquina)|alguien (\w+ ){0,3}(atender|atienda|atienden?|ayude)|me atiende (una )?persona|\bme (\w+ )?(llamar|llamen)\b|llamenme/],
  ["medicacion", /\b(que|cual) (\w+ ){0,3}(tomar|tomo|remedios?|medicamentos?|pastillas?)\b|\b(antibiotico|ibuprofeno|paracetamol|amoxicilina|analgesico|remedio casero|receta)\b/],
  ["miedo", /\b(miedo|panico|terror|fobia|nervios[oa]?|ansiedad|asusta)\b/],
  ["sin_tiempo", /no tengo tiempo|trabajo todo el dia|sin tiempo|muy ocupad[oa]/],
  ["caro", /\b(caro|carisim[oa]|costos[oa])\b|\b(esta|es|muy|re) cara\b|no (me )?alcanza|no tengo (plata|dinero)|mucha plata/],
  ["pensarlo", /\bpensarlo\b|(voy a|tengo que|dejame|quiero) pensar|despues te aviso|te aviso (despues|luego)|mas adelante|otro momento/],
  ["solo_consulta", /\bme (pueden|podes|puede|podrian|podrias) ayudar\b|\b(solo|solamente|nomas) (\w+ ){0,2}(consult\w+|pregunt\w+|averigu\w+)|(tengo|queria hacer|hacer|hacerte|quisiera hacer) una (consulta|pregunta|duda)$|^una (consulta|pregunta)$|^(informacion|info)$|(quiero|quisiera|necesito) (mas )?(informacion|info)$/],
  ["precio", /\bes (muy |re )?caro\b|lista de precios|cuanto (\w+ ){0,3}(saldria|pagar)\b|\bcaro\b|\b(precios?|costos?|cuesta|cuestan|cobran|valor|presupuesto|promo\w*|descuentos?|tarifas?|aranceles?)\b|cuanto (\w+ ){0,3}(sale|salen|salir|esta|es|vale|valen)\b/],
  ["profesional", /\b(quien|quienes) (\w+ ){0,3}(atienden?|es|son|hacen?)\b|\bcon quien\b|\b(que|cual|cuales) (doctora|doctoras|doctores|dra|dentista|profesional)\w*\b|como se llama (\w+ ){0,2}(doctora|dra|dentista)/],
  ["disponibilidad", /\b(disponib\w*|cupos?|huecos?)\b|\b(hay|tienen|tenes) hora\b|\b(hay|tienen|tenes|tiene|tendran|tendrian|tendras|queda|quedan|habra|habria) (\w+ ){0,4}(lugar|lugares|espacios?|libres?|turnos?|citas?|fechas?)\b|\b(que|cual|cuales) (\w+ ){0,2}(dias?|horas?|fechas?) (\w+ ){0,3}(hay|tienen|tenes|tiene|quedan?|puedo|podria|podemos|pueden|libres?|me (dan|das))\b|\b(horarios?|dias?|horas?) (\w+ )?libres?\b|\bcuando (\w+ ){0,2}(puedo|podria|podemos|pueden|puede|podrian|hay|tienen|tenes|seria)\b|\bpara cuando\b|(semana que viene|proxima semana|esta semana|fin de semana) (\w+ ){0,2}(tienen|hay|puede|se puede)/],
  ["turno", /\b(turnos?|citas?|agendar\w*|agenda|agendame|reservar\w*|reserva)\b|\b(consultar|consulta|consultas|atender|atenderme|atienda|atiendan|revis\w+|ver|verme|vea|control|visita|visitar) (\w+ ){0,3}(doctora|dra|dentista|odontolog[oa])\b|\bque me (vean?|revisen?|atiendan?)\b|\b\buna hora( con| para|$)|\b(quiero|quisiera|necesito|necesita|busco|me gustaria) (\w+ )?(ir|atenderme|revisarme|dentista|odontolog[oa]|una consulta|un control|una revision|un chequeo)\b/],
  ["dolor", /\b(me|le) (duele|duelen|molesta)|^duelen? (\w+ ){0,2}(dientes?|muelas?|boca|encias?|raiz)|^dolor\b|(rompio|quebro|partio) (\w+ ){0,2}(dientes?|muelas?)|dolor de noche|\bcon (mucho )?dolor\b|\btengo (un |una )?(dolor|molestia|caries)|\bdolor de (muela|diente)/],
  ["ubicacion", /\b(direccion|ubicacion|ubicad[oa]s?|mapas?|maps)\b|en que (parte|zona|ciudad|barrio)|\b(estan|quedan|queda) en (?!horario)\w+|donde (\w+ ){0,2}(queda|quedan|estan|esta|es|son|atienden|encuentran)|como (\w+ )?(llego|llegar)/],
  ["horarios", /\b(horarios?|abren|cierran|abiertos?|cerrados?)\b|a que hora|hasta que hora|\b(que|cuales) dias? (\w+ ){0,3}(atienden?|abren?|trabajan?|estan)\b|\bcuando (atienden?|trabajan?|estan)\b|(atienden?|trabajan?|estan) (\w+ ){0,3}(hoy|lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|feriados?|semana|todos los dias|ahora|tarde|manana|noche)\b|dias de atencion|estan atendiendo/],
  ["telefono", /\b(telefono|celular|linea baja)\b|\b(que|cual|un) (\w+ ){0,2}numero\b|para llamar/],
  ["tratamientos", /\b(tratamientos?|servicios?|especialidades)\b|que (hacen|ofrecen|realizan)/],
  ["despedida", /^(\w+ ){0,3}(chau|adios|hasta luego|nos vemos|hasta pronto)\b|no gracias$/],
  ["gracias", /\bgracias\b/],
  ["menu", /^(menu|inicio|opciones|empezar|volver|volver al menu)$/],
  ["saludo", /^(hola|holis|hey|saludos|buenas|buen dia|buenos dias|que tal|como (estas?|estan|andas?|andan|va)|mba.?eichapa)\b/],
  ["ok", /^(ok|esta bien|okey|dale|listo|bueno|perfecto|genial|bien|entendido|de acuerdo|ya|👍|🙏|😊)( .{0,12})?$/u],
];

export function leerIntencion(texto: string): Intencion | null {
  const t = corregir(texto);
  const niegaUrgencia = /no es (una |tan )?(urgencia|urgente|emergencia)|\b(sin|no tengo|no hay|ni) (\w+ )?(dolor|hinchazon|sangrado|infeccion)/.test(t);
  for (const [i, r] of REGLAS) {
    if (i === "caro" && /[¿?]/.test(texto)) continue; // «¿es muy caro?» pregunta el precio
    if (i === "caro" && /\bes (muy |re )?caro\b/.test(t)) continue;
    if (i === "pagos" && /cuanto (\w+ ){0,3}pagar/.test(t)) continue;
    if (niegaUrgencia && (i === "urgencia" || i === "dolor")) continue;
    if (r.test(t)) return i;
  }
  return null;
}

/** Dice que le duele, aunque también pida otra cosa. */
export const leDuele = (texto: string) => /\b(me|le) duelen?\b|\bdolor\b/.test(corregir(texto)) && !/\b(sin|no tengo|no es|no hay) (\w+ )?dolor\b|\bno (me|le) duele/.test(corregir(texto));

/** El mensaje separado en sus pedidos: «¿cuánto sale? y quiero un turno» son dos. */
export const partes = (texto: string) =>
  texto.split(/[,.;¿?¡!\n]+|\s(?:y|e|tambi[eé]n|adem[aá]s)\s/i).map((p) => p.trim()).filter(Boolean);

const CHICO = "(hij[oa]s?|hijit[oa]s?|nen[ea]s?|nin[oa]s?|bebes?|niet[oa]s?|nietit[oa]s?|sobrin[oa]s?|hermanit[oa]s?|criaturas?)";
export const hablaDeUnChico = (texto: string) => new RegExp(`\\b${CHICO}\\b`).test(corregir(texto));
/** El paciente del que habla no llega a la edad mínima: «mi hija de 5 años», «tiene 8 meses». */
export function esMenorDe(minima: number, texto: string): boolean {
  const t = corregir(texto).replace(new RegExp(`\\b(${NUMEROS.slice(1).join("|")})(?= (anos?|anitos|meses|mes)\\b)`, "g"), (n) => String(NUMEROS.indexOf(n)));
  const m = new RegExp(`\\b${CHICO}\\b(?:(?! hace ).)*? (\\d{1,2}) (anos?|anitos|mes|meses)\\b`).exec(t)?.slice(2) ?? /\b(?:tiene|cumplio|de) (\d{1,2}) (anos?|anitos|mes|meses)$/.exec(t)?.slice(1);
  if (m) return m[1].startsWith("mes") || Number(m[0]) < minima;
  return /\b(mi|un|una|el|la) bebe\b/.test(t);
}

/** «Quiero una limpieza» pide turno; «quiero saber de la limpieza», no. */
export const quiereHacerse = (texto: string) =>
  /\b(quiero|quisiera|necesito|me gustaria|para)\b/.test(corregir(texto).replace("para dormir", "")) &&
  !/\b(saber|info|informacion|consultar|preguntar|averiguar|que es|como es)\b/.test(normalizar(texto));

export const afirma = (texto: string) =>
  /^(si|sip|claro|dale|ok|okey|bueno|listo|genial|buenisimo|de acuerdo|por favor|correcto|exacto|obvio|de una|perfecto|esta bien|me sirve|confirmo)\b/.test(corregir(texto));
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
  const t = corregir(texto).replace(/\bmanana temprano\b/, "manana").replace(POR_LA_MANANA, " ");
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
  return DA_IGUAL.test(t) || /\besta semana\b/.test(t) ? "cualquiera" : null;
}

/** De una lista de días, los de la semana que nombró; todos si no nombró ninguna. */
export function diasDeLaSemana(texto: string, hoy: string, dias: string[]): string[] {
  const t = corregir(texto);
  const lunes = sumarDias(hoy, 8 - (diaSemana(hoy) || 7));
  if (/\bfin(es)? de semana\b/.test(t)) return dias.filter((d) => diaSemana(d) === 6);
  if (/semana que viene|(proxima|otra) semana/.test(t)) return dias.filter((d) => d >= lunes && d < sumarDias(lunes, 7));
  if (/\besta semana\b/.test(t)) return dias.filter((d) => d < lunes);
  return dias;
}
export const nombraSemana = (texto: string) => /semana que viene|(proxima|otra|fin de|fines de) semana/.test(corregir(texto));

export type Franja = "manana" | "tarde" | "cualquiera";
/** `preguntada`: ya se le preguntó mañana o tarde, así que «mañana» es eso. */
export function leerFranja(texto: string, preguntada = false): Franja | null {
  const t = corregir(texto).replace(/\bmas tarde\b/g, " ");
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
