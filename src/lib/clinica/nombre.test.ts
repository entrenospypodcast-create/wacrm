import { expect, it } from "vitest";
import { leerNombre } from "./nombre";

it("reconoce nombres, también dentro de una frase", () => {
  for (const [t, n] of [
    ["Ana Prueba", "Ana Prueba"], ["soy Ana Prueba", "Ana Prueba"], ["Hola, me llamo Ana Prueba.", "Ana Prueba"],
    ["es para José María de la Cruz", "José María de la Cruz"], ["Mi nombre es Ñeca O'Higgins", "Ñeca O'Higgins"], ["maría núñez", "maría núñez"],
  ]) expect(leerNombre(t), t).toBe(n);
});
it("no toma como nombre lo que no lo es", () => {
  for (const t of ["soy yo", "Soy yo mismo", "yo", "para mí", "es para mi hija", "Ana", "quiero un turno", "no sé", "0981 281852", "¿Para qué?", ""]) expect(leerNombre(t), t).toBeNull();
});
