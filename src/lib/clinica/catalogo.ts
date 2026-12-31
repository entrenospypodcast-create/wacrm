import { corregir, normalizar } from "./entender";

/**
 * Tratamientos y precios que la recepcionista puede informar. La clínica los
 * edita en el CRM (Agentes de IA → base de conocimiento) con estos documentos:
 *   «Precios»:      Limpieza: 150.000 Gs (hasta 31/03/2027)
 *   «Tratamientos»: Endodoncia: Se limpia el interior del diente…
 *   «Preguntas»:    Niños: Sí, atendemos desde los 3 años.
 */
export interface Tratamiento {
  nombre: string;
  descripcion: string;
  busca: RegExp;
  /** Tipo de turno con que se agenda; el resto, como consulta. */
  agenda?: string;
  /** Lo que se contesta cuando lo nombra o dice que lo quiere. */
  respuesta?: string;
  botones?: string[];
  /** La respuesta termina con una pregunta: sobre qué. */
  charla?: "detalle" | "dolor";
  /** No está confirmado que se haga: se ofrece evaluarlo, y no se nombra en la lista de tratamientos. */
  soloEvaluar?: boolean;
  /** Palabra con varios sentidos: se pregunta a cuál se refiere y no cuenta como tratamiento elegido. */
  aclarar?: boolean;
}
export interface Catalogo {
  tratamientos: Tratamiento[];
  precios: { nombre: string; precio: string }[];
  preguntas?: { nombre: string; respuesta: string }[];
}

export const CONSULTA = "Consulta y evaluación";
const T = (nombre: string, busca: RegExp, descripcion: string, agenda?: string, mas: Partial<Tratamiento> = {}): Tratamiento => ({ nombre, busca, descripcion, agenda, ...mas });
const COSTO_O_TURNO = ["Consultar precios", "Pedir un turno"];

const BASE: Tratamiento[] = [
  T("Control de ortodoncia", /(control|ajuste|cambio|revision) (\w+ ){0,3}(ortodoncia|brackets?|aparatos?)|cambi\w+ (\w+ )?(gomitas|ligas)/, "Es el control periódico de un tratamiento de ortodoncia que ya empezaste con nosotros.", "Control de ortodoncia"),
  T("Limpieza dental", /\b(limpieza|sarro|profilaxis|limpiar\w*)\b/, "Se retira el sarro y la placa que el cepillado no alcanza a sacar.", "Limpieza y profilaxis",
    { respuesta: "¡Por supuesto! 😊 Podemos ayudarte con una consulta para limpieza dental. ¿Hace cuánto tiempo fue tu última limpieza?", charla: "detalle" }),
  T("Expansores infantiles", /\bexpansor(es)?\b/, "Son aparatos que se usan en niños para ayudar a ganar espacio en el paladar durante el crecimiento."),
  T("Extracción", /\bextracci\w+|\bextraer\w*|\bsac(ar|arme|arle|an|o) (\w+ ){0,3}(muel\w*|dientes?)|\bmuelas? del? juicio|\bcordal(es)?\b|\bsacarl[ao]\b/, "Primero el profesional revisa tu caso y te dice si hace falta.", undefined,
    { respuesta: "Entiendo 😊. Podemos ayudarte a coordinar una evaluación odontológica para revisar tu caso. ¿La muela te está causando dolor actualmente?", botones: ["Sí, me duele", "No me duele"], charla: "dolor", soloEvaluar: true }),
  T("Ortodoncia", /\b(ortodonci\w+|brackets?|frenillos|frenos|aparatos?|enderezar|alinear|alineador(es)?|invisalign|retenedor(es)?|corregir (\w+ )?dientes)\b|dientes? (\w+ )?separad\w+|dientes? (\w+ )?(torcid|chuec)\w+|(arreglar|acomodar)\w* (\w+ )?(mis|los) dientes/, "Ayuda a acomodar los dientes y a mejorar la mordida.", undefined,
    { respuesta: "¡Claro que sí! 😊 Podemos orientarte sobre ortodoncia. ¿Estás buscando brackets tradicionales u otro tipo de tratamiento?", charla: "detalle" }),
  T("Blanqueamiento", /\bblanque\w+|\baclarar\w*|dientes (\w+ )?(blancos|amarillos)|sonrisa (\w+ )?blanca/, "Aclara el tono de los dientes. El resultado cambia de una persona a otra.", undefined,
    { respuesta: "¡Qué bien! 😊 Tenemos información sobre blanqueamiento dental. ¿Querés conocer los costos o preferís coordinar una consulta para recibir orientación profesional?", botones: COSTO_O_TURNO }),
  T("Prótesis", /\b(protesis|dentaduras?|postiz[oa]s?|coronas?)\b|dientes? falsos?|faltan todos/, "Reemplazan dientes que faltan. Trabajamos con prótesis flexibles y de porcelana.", undefined,
    { respuesta: "¡Claro! 😊 Trabajamos con prótesis flexibles y de porcelana. Lo ideal es una evaluación para ver qué opción es adecuada para tu caso. ¿Querés consultar los precios o agendar una visita?", botones: COSTO_O_TURNO }),
  T("Placa", /\bplaca\b(?! (para dormir|de descanso|nocturna))/, "", undefined,
    { respuesta: "¡Claro! 😊 ¿Te referís a una placa para dormir, a una prótesis o a sacar la placa de los dientes con una limpieza?", botones: ["Placa para dormir", "Prótesis dental", "Limpieza dental"], soloEvaluar: true, aclarar: true }),
  T("Restauraciones y carillas", /\b(restauracion(es)?|carillas?|caries|empaste|arregl\w+|reparar\w*|tapar\w*|picad[oa]s?|rot[oa]s?|agujero)\b|falta un pedazo|(rompio|partio|quebro|rompi|parti) (\w+ ){0,2}(diente|muela)/, "Las restauraciones reparan un diente dañado, y las carillas son láminas finas que cubren el frente del diente.", undefined,
    { respuesta: "Entiendo 😊. Podemos ayudarte a coordinar una evaluación para revisar ese diente y orientarte sobre las opciones de tratamiento." }),
  T("Implantes", /\bimplantes?\b|(me|le) faltan? (\w+ )?(dientes?|muelas?)|reemplazar (\w+ )?(muela|diente)|dientes? (fijo|nuevo|artificial)|perdi (\w+ )?(dientes?|muelas?)/, "Un implante reemplaza la raíz de un diente que falta y sirve de base para colocar encima el diente nuevo.", undefined,
    { respuesta: "¡Claro! 😊 Podemos orientarte sobre implantes dentales. Lo ideal es una evaluación para determinar qué opciones son adecuadas para tu caso. ¿Querés consultar los precios o agendar una visita?", botones: COSTO_O_TURNO }),
  T("Cirugía de restos radiculares", /\b(restos? radicular(es)?|raices)\b/, "Se retira la raíz que quedó de un diente roto o gastado."),
  T("Consulta odontológica", /\b(consulta|evaluacion|revision|chequeo|control|revisar\w*|general|primera vez)\b/, "El profesional te revisa, escucha qué necesitás y te explica las opciones para tu caso.", CONSULTA),
];
const POR_AVERIGUAR = /\b(endodoncia|conductos?|nervio|placa (para dormir|de descanso|nocturna)|bruxismo|botox|periodoncia|pediatric\w+|odontopediatr\w+|radiografias?)\b/;

/** Nombra algo dental que no está en la lista: no afirmar que se hace ni que no. */
export const porAveriguar = (texto: string) => POR_AVERIGUAR.exec(corregir(texto))?.[0] ?? null;

const lineas = (contenido: string) =>
  contenido.split("\n").map((l) => /^\s*[-•*]?\s*([^:]{2,60}):\s*(.{1,300}?)\s*$/.exec(l)).filter((m) => m !== null)
    .map((m) => ({ nombre: m[1].trim(), valor: m[2] }));
const literal = (s: string) => normalizar(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function armarCatalogo(documentos: { title: string; content: string }[], hoy: string): Catalogo {
  const de = (titulo: string) => documentos.filter((d) => normalizar(d.title).startsWith(titulo)).flatMap((d) => lineas(d.content));
  const tratamientos = [...BASE];
  for (const { nombre, valor } of de("tratamientos")) {
    const i = tratamientos.findIndex((x) => normalizar(x.nombre) === normalizar(nombre));
    if (i >= 0) tratamientos[i] = { ...tratamientos[i], descripcion: valor };
    else tratamientos.unshift(T(nombre, new RegExp(`(^|\\W)${literal(nombre)}(\\W|$)`), valor));
  }
  const precios = de("precios").flatMap(({ nombre, valor }) => {
    const hasta = /\s*\(?\b(?:hasta|vigente hasta)(?: el)? (\d{1,2})\/(\d{1,2})\/(\d{4})\)?/i.exec(valor);
    if (hasta && `${hasta[3]}-${hasta[2].padStart(2, "0")}-${hasta[1].padStart(2, "0")}` < hoy) return [];
    return [{ nombre, precio: valor.replace(hasta?.[0] ?? "", "").trim() }];
  });
  const preguntas = de("preguntas").map(({ nombre, valor }) => ({ nombre, respuesta: valor }));
  return { tratamientos, precios, preguntas };
}

export const leerTratamiento = (texto: string, c: Catalogo) => {
  const t = corregir(texto);
  return c.tratamientos.find((x) => x.busca.test(t)) ?? null;
};

export function precioDe(t: Tratamiento, c: Catalogo): string | null {
  const n = normalizar(t.nombre);
  return (c.precios.find((p) => normalizar(p.nombre) === n) ?? c.precios.find((p) => leerTratamiento(p.nombre, c)?.nombre === t.nombre))?.precio ?? null;
}

/** Precios, promociones, especialistas y detalles de pago: decisión de la clínica (31/12/2026), el bot no los informa. */
export const QUIEN_INFORMA = "la secretaria, o la Dra. Luz Morínigo en la consulta";
export const EDAD_MINIMA = 12;
const POR_EDAD = `Atendemos pacientes a partir de los ${EDAD_MINIMA} años 😊.`;
/** Lo que la clínica ya confirmó (31/12/2026). El documento «Preguntas» del CRM lo reemplaza. */
const CONFIRMADAS: Record<string, string> = {
  "Niños": POR_EDAD,
  "Edad": POR_EDAD,
  "Seguro": "Por el momento no trabajamos con seguros. Podés pagar en efectivo, con tarjeta de débito o crédito, por transferencia o en cuotas 😊.",
  "Factura": "Sí, entregamos factura 😊.",
  "Profesionales": "Sí, además de la Dra. Morínigo atienden otros profesionales en la clínica 😊. Sobre quiénes son y su especialidad te informa " + QUIEN_INFORMA + ". Los turnos que se piden por acá son con la Dra. Morínigo.",
};

/** Preguntas frecuentes de la lista de la clínica. La respuesta la escribe la clínica; sin ella, contesta recepción. */
const PREGUNTAS: [string, RegExp][] = [
  ["Primera consulta", /que (\w+ ){0,3}(llevar|traer)\b/],
  ["Documentación", /\b(cedula|documentos?|documentacion)\b/],
  ["Edad", /desde que edad|a partir de que edad|que edad/],
  ["Niños", /\b(ninos?|ninas?|chicos|infantil(es)?|nen[ea]s?|bebes?|criaturas?|menores|odontopediatr\w+|pediatric\w+)\b/],
  ["Embarazo", /\bembaraz\w+/],
  ["Radiografías", /\b(radiografias?|rayos x|panoramica)\b/],
  ["Recordatorios", /\brecuerdan\b|\brecordatorios?\b/],
  ["Especialistas", /\bespecialistas?\b|\b(hay|tienen|tenes) (\w+ )?(ortodoncista|cirujan[oa]|endodoncista)|\bcirujan[oa]\b|quien (realiza|hace|pone|coloca)\b|elegir (\w+ )?(doctora?|profesional|dentista)|mism[oa] (profesional|doctora?|dentista)/],
  ["Profesionales", /quienes son (\w+ ){0,2}doctor\w*|\botr[oa]s? (doctor\w*|profesional\w*|dentistas?|odontolog\w+)|mas (doctor\w+|profesionales|dentistas)|(que|cuales|cuantos) (\w+ ){0,2}(odontolog[oa]s?|doctor[ae]s|dentistas|profesionales)/],
  ["Seguro", /(?<!\b(estoy|muy|es|casi) )\bseguros?\b(?! que|$)|\b(con|acepta\w*|tienen|mi|algun) (\w+ )?seguros?\b|\b(prepaga|ips|obra social|convenios?|coberturas?)\b|planes dentales/],
  ["Duración", /cuanto (\w+ )?(dura|tarda|demora)\b|cuanto tiempo (\w+ )?(dura|lleva|tarda|demora)/],
  ["Acompañantes", /\bacompana\w+|ir con (mi|alguien)/],
  ["Sesiones", /cuantas (sesiones|veces|visitas|consultas)/],
  ["Dolor del tratamiento", /^(?!.*\b(me|le) duele).*\b(duele|doloroso|va a doler|anestesia)\b/],
  ["Cuidados", /\bcuidados?\b|despues (del|de la|de) (tratamiento|extraccion|limpieza|atenderme)/],
  ["Promociones", /\b(promo\w*|descuentos?|ofertas?|combos?)\b/],
  ["Volver a consultar", /volver a consultar/],
  ["Factura", /\b(factur\w+|comprobante|recibo)\b/],
  ["Otro número", /otro numero/],
  ["Redes sociales", /\b(instagram|facebook|tiktok|redes|pagina web)\b/],
  ["Estacionamiento", /\bestaciona\w*|\bparking\b/],
  ["Demora", /(cuanto|mucho) (\w+ ){0,3}(esperar|espera)\b/],
];

/** Pregunta frecuente que reconoce y, si la clínica la escribió, su respuesta. */
export function leerPregunta(texto: string, c: Catalogo): { nombre: string; respuesta?: string } | null {
  const t = corregir(texto);
  const conocida = PREGUNTAS.find(([, r]) => r.test(t))?.[0];
  const escrita = c.preguntas?.find((p) => (conocida ? normalizar(p.nombre) === normalizar(conocida) : new RegExp(`(^|\\W)${literal(p.nombre)}(\\W|$)`).test(t)));
  return escrita ?? (conocida ? { nombre: conocida, respuesta: CONFIRMADAS[conocida] } : null);
}
