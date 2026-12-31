import { normalizar } from "./entender";

/**
 * Tratamientos y precios que la recepcionista puede informar. La clínica los
 * edita en el CRM (Agentes de IA → base de conocimiento) con dos documentos:
 *   «Precios»:      Limpieza: 150.000 Gs (hasta 31/03/2027)
 *   «Tratamientos»: Endodoncia: Se limpia el interior del diente…
 */
export interface Tratamiento {
  nombre: string;
  descripcion: string;
  busca: RegExp;
  /** Tipo de turno con que se agenda; el resto, como consulta. */
  agenda?: string;
}
export interface Catalogo {
  tratamientos: Tratamiento[];
  precios: { nombre: string; precio: string }[];
}

export const CONSULTA = "Consulta y evaluación";
const T = (nombre: string, busca: RegExp, descripcion: string, agenda?: string): Tratamiento => ({ nombre, busca, descripcion, agenda });

const BASE: Tratamiento[] = [
  T("Control de ortodoncia", /(control|ajuste|cambio|revision) (\w+ ){0,3}(ortodoncia|brackets?|aparatos?)|cambi\w+ (\w+ )?(gomitas|ligas)/, "Es el control periódico de un tratamiento de ortodoncia que ya empezaste con nosotros.", "Control de ortodoncia"),
  T("Limpieza dental", /\b(limpieza|sarro|profilaxis|limpiar\w*)\b/, "Se retira el sarro y la placa que el cepillado no alcanza a sacar.", "Limpieza y profilaxis"),
  T("Implantes", /\bimplantes?\b/, "Un implante reemplaza la raíz de un diente que falta y sirve de base para colocar encima el diente nuevo."),
  T("Expansores infantiles", /\bexpansor(es)?\b/, "Son aparatos que se usan en niños para ayudar a ganar espacio en el paladar durante el crecimiento."),
  T("Ortodoncia", /\b(ortodoncia|brackets?|frenillos|aparatos?|enderezar)\b/, "Ayuda a acomodar los dientes y a mejorar la mordida."),
  T("Blanqueamiento", /\bblanque\w+/, "Aclara el tono de los dientes. El resultado cambia de una persona a otra."),
  T("Prótesis", /\b(protesis|dentadura|postizos?|coronas?)\b/, "Reemplazan dientes que faltan. Trabajamos con prótesis flexibles y de porcelana."),
  T("Restauraciones y carillas", /\b(restauracion(es)?|carillas?|caries|empaste|arreglar\w*|tapar\w*)\b/, "Las restauraciones reparan un diente dañado, y las carillas son láminas finas que cubren el frente del diente."),
  T("Cirugía de restos radiculares", /\b(restos? radicular(es)?|raices)\b/, "Se retira la raíz que quedó de un diente roto o gastado."),
  T("Consulta odontológica", /\b(consulta|evaluacion|revision|chequeo|control|revisar\w*|general|primera vez)\b/, "El profesional te revisa, escucha qué necesitás y te explica las opciones para tu caso.", CONSULTA),
];
const POR_AVERIGUAR = /\b(endodoncia|conducto|extraccion(es)?|muela del? juicio|sacar\w* (\w+ )?(muela|diente)|botox|periodoncia|pediatric\w+|odontopediatr\w+|radiografias?)\b/;

/** Nombra algo dental que no está en la lista: no afirmar que se hace ni que no. */
export const porAveriguar = (texto: string) => POR_AVERIGUAR.exec(normalizar(texto))?.[0] ?? null;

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
  return { tratamientos, precios };
}

export const leerTratamiento = (texto: string, c: Catalogo) => {
  const t = normalizar(texto);
  return c.tratamientos.find((x) => x.busca.test(t)) ?? null;
};

export function precioDe(t: Tratamiento, c: Catalogo): string | null {
  const n = normalizar(t.nombre);
  return (c.precios.find((p) => normalizar(p.nombre) === n) ?? c.precios.find((p) => leerTratamiento(p.nombre, c)?.nombre === t.nombre))?.precio ?? null;
}
