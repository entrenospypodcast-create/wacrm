const PRESENTACION =
  /^(?:(?:hola|buenas|buen d[ií]a|buenos d[ií]as|s[ií]|claro)[\s,.!]+)*(?:(?:yo\s+)?(?:me llamo|soy|mi nombre es)|(?:es\s+)?(?:para|a nombre de)|se llama|el nombre es)\s+/iu;
/** Palabras que aparecen en respuestas como "soy yo" o "para mi hija", no en nombres. */
const NO_ES_NOMBRE = new Set(
  "yo mi mí mismo misma para quiero quisiera necesito turno consulta cita hola buenas buenos gracias no sí si el ella él hijo hija esposa esposo mamá papá mama papa señor señora paciente persona nadie ninguno me tengo muy mucho mucha duele dolor está esta hablar cancelar cambiar puedo puede poder ir nada ahora después donde dónde cuánto cuanto cuesta miedo si mañana tarde hoy que qué cual cuál como cómo porque favor un una nombre apellido".split(" "),
);

/** Nombre y apellido tal como se anota en la agenda, o `null` si no lo parece. */
export function leerNombre(texto: string): string | null {
  const nombre = texto.replace(/[\p{C}\s]+/gu, " ").trim().replace(PRESENTACION, "").replace(/[\s.,!]+$/u, "");
  if (nombre.length > 80 || !/^[\p{L}\p{M}'’.\- ]+$/u.test(nombre)) return null;
  const palabras = nombre.split(" ");
  if (palabras.length < 2 || palabras.length > 7) return null;
  return palabras.some((p) => NO_ES_NOMBRE.has(p.toLowerCase())) ? null : nombre;
}
