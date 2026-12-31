import { describe, expect, it } from "vitest";
import { horasLibres, momentoEnParaguay } from "./agenda";

// Lunes 11/01/2027, sábado 16, domingo 17. Todos los turnos son inventados.
const LUNES = "2027-01-11";
const SABADO = "2027-01-16";
const DOMINGO = "2027-01-17";
const ahora = new Date("2027-01-10T15:00:00Z");
const base = { duracionMin: 30, ocupados: [], ahora };

describe("horasLibres", () => {
  it("de lunes a viernes va de 8 a 19 sin pausa", () => {
    const h = horasLibres({ ...base, fecha: LUNES });
    expect(h).toHaveLength(22);
    expect([h[0], h.at(-1)]).toEqual(["08:00", "18:30"]);
    expect(h).toContain("12:30");
  });
  it("el sábado cierra a las 13 y el domingo no atiende", () => {
    expect(horasLibres({ ...base, fecha: SABADO }).at(-1)).toBe("12:30");
    expect(horasLibres({ ...base, fecha: DOMINGO })).toEqual([]);
  });
  it("un turno de 60 minutos ocupa dos bloques", () => {
    const h = horasLibres({ ...base, fecha: LUNES, ocupados: [{ hora: "10:00:00", duracionMin: 60 }] });
    expect(h).toContain("09:30");
    expect(h).not.toContain("10:00");
    expect(h).not.toContain("10:30");
    expect(h).toContain("11:00");
  });
  it("un tratamiento largo no pisa el turno siguiente ni pasa del cierre", () => {
    const h = horasLibres({ ...base, fecha: LUNES, duracionMin: 60, ocupados: [{ hora: "10:00", duracionMin: 30 }] });
    expect(h).toContain("09:00");
    expect(h).not.toContain("09:30");
    expect(h.at(-1)).toBe("18:00");
  });
  it("respeta un turno fuera de la grilla de 30 minutos", () => {
    const h = horasLibres({ ...base, fecha: LUNES, ocupados: [{ hora: "10:15", duracionMin: 30 }] });
    expect(h).not.toContain("10:00");
    expect(h).not.toContain("10:30");
    expect(h).toContain("11:00");
  });
  it("suma horarios especiales, también en domingo", () => {
    expect(horasLibres({ ...base, fecha: DOMINGO, extras: ["09:00:00"] })).toEqual(["09:00"]);
    expect(horasLibres({ ...base, fecha: DOMINGO, extras: ["09:00"], duracionMin: 60 })).toEqual([]);
  });
  it("no ofrece feriados, fechas pasadas ni fechas inválidas", () => {
    expect(horasLibres({ ...base, fecha: LUNES, cerrados: [LUNES] })).toEqual([]);
    expect(horasLibres({ ...base, fecha: "2027-01-08" })).toEqual([]);
    expect(horasLibres({ ...base, fecha: "2027-02-31" })).toEqual([]);
    expect(horasLibres({ ...base, fecha: "mañana" })).toEqual([]);
  });
  it("hoy solo ofrece horas con una hora de margen, en hora de Paraguay", () => {
    // 18:10 UTC = 15:10 en Paraguay
    const h = horasLibres({ ...base, fecha: LUNES, ahora: new Date("2027-01-11T18:10:00Z") });
    expect(h[0]).toBe("16:30");
  });
});

describe("momentoEnParaguay", () => {
  it("usa el día de Paraguay aunque en UTC ya sea mañana", () => {
    expect(momentoEnParaguay(new Date("2027-01-12T01:00:00Z"))).toEqual({ fecha: LUNES, minuto: 22 * 60 });
  });
});
