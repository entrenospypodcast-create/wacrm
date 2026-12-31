import { beforeEach, describe, expect, it } from "vitest";
import type { HoraLibre } from "./agenda";
import { armarCatalogo } from "./catalogo";
import { leerDia, leerFranja, leerHora, leerIntencion } from "./entender";
import { conversar, type Estado, type Resultado, type Servicios, type Turno } from "./recepcion";

const HOY = "2027-01-04"; // lunes
const HORAS = ["08:00", "09:00", "09:30", "11:30", "14:00", "15:00", "15:30", "18:00"];
let libres: HoraLibre[];
let turnos: Turno[];
let llamadas: string[];
let caida: boolean;
let respuesta: "ok" | "ocupado" | "limite";
let e: Estado | null;
let r: Resultado;
let s: Servicios;
const si = <T,>(x: T) => { if (caida) throw new Error("caída"); return x; };

beforeEach(() => {
  libres = ["2027-01-05", "2027-01-08", "2027-01-09"].flatMap((fecha) => HORAS.map((hora) => ({ fecha, hora })));
  turnos = []; llamadas = []; caida = false; respuesta = "ok"; e = null;
  s = {
    hoy: HOY, catalogo: armarCatalogo([], HOY),
    libres: async () => si(libres),
    reservar: async (t) => { llamadas.push(`reservar ${t.fecha} ${t.hora} ${t.nombre} ${t.tratamiento}`); return si(respuesta); },
    misTurnos: async () => si(turnos),
    cancelar: async (t) => { llamadas.push(`cancelar ${t.fecha} ${t.hora}`); return si(true); },
    reprogramar: async (a, b) => { llamadas.push(`cambiar ${a.fecha} ${a.hora} > ${b.fecha} ${b.hora}`); return si("ok"); },
  };
});
/** Manda mensajes en orden; devuelve el texto de la última respuesta. */
async function decir(...textos: string[]) {
  for (const t of textos) {
    r = await conversar(e, t, s);
    e = r.derivar ? { paso: "libre", saludado: true, nombre: r.estado.nombre } : JSON.parse(JSON.stringify(r.estado));
    for (const x of r.respuestas) {
      expect(x.texto.length).toBeLessThanOrEqual(1024);
      expect(x.botones?.length ?? 1).toBeLessThanOrEqual(x.botones?.every((b) => /^\d\d:\d\d$/.test(b)) ? 10 : 3);
      expect(new Set(x.botones).size).toBe(x.botones?.length ?? 0);
      for (const b of x.botones ?? []) expect(b.length, b).toBeLessThanOrEqual(20);
    }
  }
  return r.respuestas.map((x) => x.texto).join("\n");
}

describe("pedir un turno", () => {
  it("sigue los pasos: tratamiento, día, mañana o tarde, hora, nombre", async () => {
    expect(await decir("Hola")).toContain("Bienvenido/a a Clínica Odontológica San Fernando");
    expect(await decir("quiero un turno")).toMatch(/tratamiento/);
    expect(await decir("consulta general")).toMatch(/día/);
    expect(await decir("el viernes")).toMatch(/mañana: 08:00, 09:00, 09:30, 11:30[\s\S]*tarde: 14:00, 15:00, 15:30, 18:00[\s\S]*mañana o/);
    expect(await decir("a la mañana")).toContain("08:00");
    expect(r.respuestas[0].botones).toEqual(["08:00", "09:00", "09:30", "11:30"]);
    expect(await decir("a las 9")).toMatch(/nombre y apellido/);
    expect(await decir("soy yo")).toContain("nombre y apellido completos");
    expect(llamadas).toEqual([]);
    const fin = await decir("Ana Prueba");
    expect(llamadas).toEqual(["reservar 2027-01-08 09:00 Ana Prueba Consulta y evaluación"]);
    expect(fin).toContain("Viernes 8 de enero");
    expect(fin).toContain("Recepción te lo confirma");
    expect(fin).not.toContain("quedó confirmado");
    expect([r.estadoCrm, r.derivar]).toEqual(["Turno solicitado", undefined]);
  });
  it("si lo dice todo junto, solo pregunta el nombre", async () => {
    expect(await decir("Hola, quiero agendar una limpieza para el viernes a las 15:30")).toMatch(/^¡Hola! 😊 .*nombre y apellido/);
    await decir("me llamo Ana Prueba");
    expect(llamadas).toEqual(["reservar 2027-01-08 15:30 Ana Prueba Limpieza y profilaxis"]);
  });
  it("«mañana» responde mañana o tarde sin cambiar el día", async () => {
    await decir("turno para limpieza", "el viernes", "mañana");
    expect(e).toMatchObject({ fecha: "2027-01-08", franja: "manana", paso: "hora" });
  });
  it("dice qué días hay lugar en cualquier momento del pedido", async () => {
    expect(await decir("que dias tienen espacio")).toMatch(/Tenemos lugar[\s\S]*Martes 5 de enero[\s\S]*Para qué sería/);
    await decir("limpieza");
    expect(r.respuestas[0].botones).toEqual(["Martes 5 ene", "Viernes 8 ene", "Sábado 9 ene"]);
    expect(await decir("que dias atienden")).toMatch(/lunes a viernes[\s\S]*día/);
    expect(await decir("que dias tienen espacio")).toContain("Viernes 8 de enero");
    expect(await decir("la semana que viene")).toContain("no me queda lugar");
    await decir("el viernes", "que horas hay?", "11:30");
    expect(e).toMatchObject({ paso: "nombre", hora: "11:30" });
    expect(await decir("que dias tienen lugar?")).toContain("Martes 5 de enero");
    e = null;
    expect(await decir("tenes lugar para mañana?")).toContain("Para el martes 5 de enero tenemos lugar");
    expect(e).toMatchObject({ fecha: "2027-01-05", paso: "tratamiento" });
    e = null;
    expect(await decir("hay lugar el miercoles?")).toContain("no tenemos lugar");
  });
  it("lo que no sabe se lo pasa a recepción, sin decir que no entendió", async () => {
    expect(await decir("Hola, tienen estacionamiento?")).toContain("te la responda recepción");
    await decir("si");
    expect(r).toMatchObject({ derivar: true, aviso: "Pregunta del paciente: Hola, tienen estacionamiento?" });
    e = null;
    expect(await decir("hola, que tal?")).toContain("Bienvenido");
    await decir("quiero que me vea la doctorea");
    expect(e).toMatchObject({ paso: "dia", motivo: "Consulta y evaluación" });
    expect(await decir("tienen estacionamiento?")).toMatch(/recepción[\s\S]*día/);
    expect(r.aviso).toContain("tienen estacionamiento");
    expect(r.derivar).toBeFalsy();
  });
  it("contesta una pregunta en el medio y retoma", async () => {
    await decir("quiero un turno", "limpieza");
    const t = await decir("¿dónde quedan?");
    expect(t).toContain("Mcal. Estigarribia");
    expect(t).toMatch(/día/);
    expect(e).toMatchObject({ paso: "dia" });
    expect(await decir("cuánto cuesta?")).toMatch(/secretaria[\s\S]*día/);
  });
  it("ofrece otros horarios, otro día y lo más cercano", async () => {
    await decir("turno limpieza", "el viernes", "a la tarde");
    expect(r.respuestas[0].botones).toEqual(["14:00", "15:00", "15:30", "18:00"]);
    await decir("no hay otros horarios?");
    expect(r.respuestas[0].botones).toEqual(["08:00", "09:00", "09:30", "11:30"]);
    expect(await decir("no hay otros horarios?")).toContain("Esos eran todos");
    expect(await decir("otro día")).toMatch(/día/);
    expect(await decir("el domingo")).toContain("Los domingos la clínica está cerrada");
    expect(await decir("el 30 de marzo")).toContain("puedo ver la agenda hasta");
    await decir("Sábado 9 ene", "tipo 10");
    expect(r.respuestas[0].texto).toContain("A las 10:00 no tengo lugar");
    expect(r.respuestas[0].botones).toEqual(["08:00", "09:00", "09:30", "11:30"]);
  });
  it("muestra todas las horas libres del día, aunque no entren en una sola lista", async () => {
    const todas = Array.from({ length: 22 }, (_, n) => `${String(8 + Math.floor(n / 2)).padStart(2, "0")}:${n % 2 ? "30" : "00"}`).filter((h) => h !== "09:30");
    libres = todas.map((hora) => ({ fecha: "2027-01-08", hora }));
    const t = await decir("turno limpieza el viernes");
    for (const h of todas) expect(t).toContain(h);
    expect(t).not.toContain("09:30");
    await decir("Por la tarde");
    expect(r.respuestas.map((x) => x.botones?.length)).toEqual([10, 4]);
    expect(r.respuestas.flatMap((x) => x.botones)).toEqual(todas.filter((h) => h >= "12:00"));
    await decir("18:30", "Ana Prueba");
    expect(llamadas.at(-1)).toContain("18:30 Ana Prueba");
    e = null;
    await decir("turno limpieza el viernes", "17:00");
    expect(e).toMatchObject({ paso: "nombre", hora: "17:00" });
  });
  it("si la hora se ocupó ofrece otra y no vuelve a pedir el nombre", async () => {
    await decir("turno limpieza el viernes a las 9");
    respuesta = "ocupado";
    libres = libres.filter((l) => l.hora !== "09:00");
    expect(await decir("Ana Prueba")).toContain("se acaba de ocupar");
    respuesta = "ok";
    await decir("a la mañana", "9:30");
    expect(llamadas.at(-1)).toContain("09:30 Ana Prueba");
  });
  it("si la agenda falla no afirma nada y pasa a recepción", async () => {
    await decir("turno limpieza el viernes a las 9");
    caida = true;
    expect(await decir("Ana Prueba")).toContain("tuvimos un inconveniente");
    expect(r).toMatchObject({ derivar: true });
    expect(r.aviso).toContain("Limpieza dental");
  });
  it("recuerda el nombre en el siguiente turno y pregunta si es la misma persona", async () => {
    await decir("turno limpieza el viernes a las 9", "Ana Prueba", "quiero otro turno para consulta el sábado a las 9");
    expect(r.respuestas[0].texto).toBe("¿El turno es para Ana Prueba?");
    await decir("Es otra persona", "Luis Prueba");
    expect(llamadas.at(-1)).toContain("Luis Prueba");
  });
  it("no pregunta lo que ya dijo y entiende respuestas cortas", async () => {
    await decir("me interesa la limpieza");
    expect(await decir("quiero sacar turno")).toMatch(/día/);
    await decir("el viernes", "8");
    expect(e).toMatchObject({ hora: "08:00" });
    e = null;
    await decir("quiero un turno");
    expect(await decir("para mi hijo")).toContain("qué necesita");
    await decir("limpieza", "el viernes", "de tarde", "la última");
    expect(e).toMatchObject({ hora: "18:00" });
  });
  it("puede dejarlo, y «cancelar» a mitad de camino no anula nada", async () => {
    await decir("quiero un turno", "limpieza");
    expect(await decir("cancelar")).toContain("lo dejamos acá");
    expect(llamadas).toEqual([]);
  });
});

describe("turnos ya dados", () => {
  const mio = { fecha: "2027-01-05", hora: "09:00", tratamiento: "Limpieza y profilaxis" };
  it("cancela solo después de un sí", async () => {
    turnos = [mio];
    expect(await decir("quiero cancelar mi turno")).toContain("¿Querés que cancele");
    expect(llamadas).toEqual([]);
    expect(await decir("Sí, cancelar")).toContain("quedó cancelado");
    expect(llamadas).toEqual(["cancelar 2027-01-05 09:00"]);
    e = null; llamadas = [];
    expect(await decir("cancelar mi turno", "No, dejarlo")).toContain("queda como estaba");
    expect(llamadas).toEqual([]);
  });
  it("cambia de horario, y pregunta cuál si hay dos", async () => {
    turnos = [mio, { ...mio, fecha: "2027-01-08", hora: "18:00" }];
    expect(await decir("necesito cambiar mi turno")).toContain("¿Cuál querés cambiar?");
    await decir(r.respuestas[0].botones![1], "el sábado", "tarde", "15:00");
    expect(llamadas).toEqual(["cambiar 2027-01-08 18:00 > 2027-01-09 15:00"]);
    expect(r.estadoCrm).toBe("Turno reprogramado");
  });
  it("sin turnos o sin agenda, toma los datos y deriva", async () => {
    for (const falla of [false, true]) {
      caida = falla; e = null;
      expect(await decir("no voy a poder ir")).toContain("nombre del paciente");
      expect(await decir("Ana Prueba, martes 9 hs")).toContain("sigue igual hasta que te confirmen");
      expect(r.aviso).toContain("CANCELAR");
    }
  });
  it("informa cuándo es su turno", async () => {
    turnos = [mio];
    expect(await decir("a que hora es mi turno?")).toContain("Martes 5 de enero, 09:00");
  });
});

describe("consultas, dudas y derivación", () => {
  it("usa las respuestas de la clínica", async () => {
    for (const [t, x] of [
      ["Voy a pensarlo", "No hay ningún problema"], ["está muy caro", "alternativas de pago"], ["No tengo tiempo", "por la mañana o por la tarde"],
      ["solo estoy consultando", "Preguntame todo"], ["tengo mucho miedo al dentista", "Te entiendo perfectamente"], ["¿sos un robot?", "recepcionista virtual"],
      ["aceptan tarjeta?", "débito o crédito"], ["hacen endodoncia?", "te lo confirme recepción"], ["qué es un implante?", "reemplaza la raíz"],
      ["qué puedo tomar para el dolor", "no puedo recomendarte"], ["me duele una muela", "¿El dolor es muy intenso"], ["puedo cancelar con tarjeta?", "débito o crédito"], ["atienden niños?", "a partir de los 12 años"], ["trabajan con ips?", "no trabajamos con seguros"], ["dan factura?", "entregamos factura"], ["puedo pagar en cuotas?", "plan de pagos en cuotas"], ["tienen otros doctores?", "otros profesionales"], ["hay ortodoncista?", "te lo informa la secretaria"],
    ]) { e = null; expect(await decir(t), t).toContain(x); expect(r.derivar, t).toBeFalsy(); }
  });
  it("precios, promociones, especialistas y detalles de pago: solo la secretaria o la Dra. Luz Morínigo", async () => {
    for (const t of ["cuanto cuesta un implante?", "que promociones tienen?", "hay ortodoncista?", "tienen otros doctores?", "aceptan giros?", "puedo pagar con qr?", "en cuantas cuotas puedo pagar?"]) {
      e = null;
      const x = await decir(t);
      expect(x, t).toMatch(/la secretaria, o la Dra. Luz Morínigo en la consulta/);
      expect(x, t).not.toMatch(/\d+ ?(gs|cuotas)/i);
    }
    e = null;
    await decir("cuanto cuesta un implante?", "Hablar con recepción");
    expect(r).toMatchObject({ derivar: true });
    expect(r.aviso).toContain("Implantes");
    e = null;
    await decir("cuanto cuesta una limpieza?", "Pedir un turno");
    expect(e).toMatchObject({ paso: "dia", motivo: "Limpieza y profilaxis" });
    expect(r.derivar).toBeFalsy();
  });
  it("da un precio solo si la clínica lo cargó y está vigente", async () => {
    expect(await decir("cuánto cuesta la limpieza?")).toContain("te los informa la secretaria");
    expect(await decir("Sí, por favor")).toContain("recepción");
    expect(r.aviso).toContain("Limpieza dental");
    s.catalogo = armarCatalogo([{ title: "Precios", content: "Limpieza: 150.000 Gs\nImplantes: 1 Gs (hasta 01/12/2026)" }, { title: "Tratamientos", content: "Endodoncia: Se limpia el interior del diente." }], HOY);
    e = null;
    expect(await decir("precio de limpieza")).toContain("150.000 Gs");
    e = null;
    expect(await decir("precio de implantes")).not.toContain("1 Gs");
    e = null;
    expect(await decir("hacen endodoncia?")).toContain("interior del diente");
  });
  it("urgencias, reclamos y personas pasan a recepción", async () => {
    for (const [t, x] of [
      ["no puedo respirar bien, tengo la cara hinchada", "hospital"], ["me duele muchisimo la muela", "llames a la clínica"], ["no para de sangrar", "hospital más cercano"],
      ["quiero hacer un reclamo", "Lamento mucho"], ["quiero hablar con una persona", "recepción"], ["necesito ayuda", "recepción"],
    ]) { e = null; expect(await decir(t), t).toContain(x); expect(r.derivar, t).toBe(true); expect(r.aviso).toBeTruthy(); }
  });
  it("sigue la charla del tratamiento hasta el turno", async () => {
    expect(await decir("quiero una limpieza dental")).toContain("última limpieza");
    expect(await decir("hace un año")).toMatch(/día/);
    expect(e).toMatchObject({ motivo: "Limpieza y profilaxis" });
    e = null;
    expect(await decir("necesito sacarme una muela")).toContain("causando dolor");
    expect(await decir("Sí, me duele")).toContain("muy intenso");
    await decir("si, tengo la muela inchada");
    expect(r.derivar).toBe(true);
    e = null;
    await decir("sacar muela", "No me duele");
    expect(e).toMatchObject({ paso: "dia", motivo: "Consulta y evaluación", interes: "Extracción" });
    e = null;
    expect(await decir("cuanto sale?")).toContain("te los informa la secretaria");
    expect(await decir("limpiesa")).toContain("limpieza");
    e = null;
    await decir("quiero un implante", "Consultar precios");
    expect(await decir("si")).toContain("recepción");
    expect(r.aviso).toContain("Implantes");
    e = null;
    expect(await decir("placa")).toContain("¿Te referís");
    expect(await decir("Placa para dormir")).toContain("recepción");
    e = null;
    expect(await decir("invisalign")).toContain("te lo confirma recepción");
  });
  it("contesta todo lo que pregunta en un mismo mensaje, y el dolor primero", async () => {
    let t = await decir("Hola, quiero saber cuánto cuesta una limpieza y sacar turno");
    expect(t).toContain("El costo de limpieza dental te lo informa la secretaria");
    expect(t).toMatch(/día/);
    expect(e).toMatchObject({ paso: "dia", motivo: "Limpieza y profilaxis" });
    expect(r.aviso).toContain("Limpieza dental");
    e = null;
    t = await decir("donde quedan y que horario tienen?");
    expect(t).toContain("Estamos en");
    expect(t).toContain("lunes a viernes");
    e = null;
    t = await decir("aceptan tarjeta y tienen estacionamiento?");
    expect(t).toContain("débito o crédito");
    expect(t).toContain("te informa la secretaria");
    expect(r.aviso).toContain("tienen estacionamiento");
    e = null;
    expect(await decir("me duele una muela y quiero un turno")).toContain("muy intenso");
    expect(await decir("no, es leve")).toMatch(/día/);
    e = null;
    expect(await decir("precio de brackets")).toContain("costo");
    expect(e).toMatchObject({ interes: "Ortodoncia" });
    e = null;
    await decir("quiero hablar con la secretaria para cancelar mi turno");
    expect(r.derivar).toBe(true);
  });
  it("«dale» es que sí solo si se le ofreció algo, y no se toma como nombre", async () => {
    await decir("que horario tienen?");
    expect(await decir("dale")).toContain("lugar estos días");
    e = null;
    await decir("hola");
    expect(await decir("oki")).toBe("");
    e = null;
    await decir("turno limpieza el viernes a las 9");
    expect(e).toMatchObject({ paso: "nombre" });
    await decir("genial");
    await decir("gracias");
    expect(llamadas).toEqual([]);
    expect(e).toMatchObject({ paso: "nombre" });
  });
  it("no da turnos a menores de 12 años, y no confunde otras edades", async () => {
    for (const t of ["quiero un turno para mi hija de 5 años", "turno para mi nene, tiene cinco añitos", "necesito dentista para mi bebé", "a mi hijo de 8 años le duele una muela"]) {
      e = null;
      expect(await decir(t), t).toContain("a partir de los 12 años, así que");
      expect(e, t).toMatchObject({ paso: "libre" });
    }
    e = null;
    await decir("turno limpieza");
    expect(await decir("es para mi hijo de 7 años")).toContain("No dejé ningún turno");
    for (const t of ["quiero un turno para mi hijo de 15 años", "quiero un turno para limpieza, me hice una hace 5 años", "quiero turno para mi hijo"]) {
      e = null;
      expect(await decir(t), t).not.toContain("no podemos darle");
      expect(e!.accion, t).toBe("pedir");
    }
    e = null;
    expect(await decir("cuanto sale una limpieza para niños")).toContain("costo");
  });
  it("manda el enlace de Google Maps con la ubicación y con el turno", async () => {
    expect(await decir("pasame el maps")).toContain("https://maps.app.goo.gl/io7jboSPJLZv9Ldn9");
    e = null;
    expect(await decir("turno limpieza el viernes a las 9", "Ana Prueba")).toContain("maps.app.goo.gl");
  });
  it("ofrece una persona al segundo mensaje que no entiende", async () => {
    await decir("hola", "asdf");
    expect(await decir("qwer")).toContain("pase con recepción");
    await decir("si");
    expect(r.derivar).toBe(true);
    e = null;
    await decir("quiero un turno para limpieza", "asdf", "qwer");
    expect(e).toMatchObject({ paso: "dia" });
    expect(await decir("el viernes")).not.toContain("recepción");
    e = null;
    await decir("quiero un turno para limpieza", "asdf", "qwer", "si por favor");
    expect(r.derivar).toBe(true);
  });
  it("una urgencia corta el pedido aunque espere el nombre", async () => {
    await decir("turno limpieza el viernes a las 9");
    await decir("me duele mucho");
    expect(r.derivar).toBe(true);
    expect(llamadas).toEqual([]);
  });
  it("respeta a quien no quiere mensajes y no insiste si no entiende", async () => {
    await decir("no quiero recibir mas mensajes");
    expect(r.baja).toBe(true);
    e = null;
    await decir("hola", "asdf", "qwer");
    expect(r.derivar).toBeFalsy();
    await decir("zxcv");
    expect(r.derivar).toBe(true);
  });
  it("no repite el saludo ni la misma respuesta seguida", async () => {
    const a = await decir("hola"), b = await decir("hola"), c = await decir("hola");
    expect(new Set([a, b, c]).size).toBe(3);
    expect(b).not.toContain("Bienvenido");
  });
});

describe("entender lo que escriben", () => {
  it("días, turnos del día y horas", () => {
    for (const [t, x] of [
      ["mañana", "2027-01-05"], ["pasado mañana", "2027-01-06"], ["mañana a la mañana", "2027-01-05"], ["a la mañana", null], ["el lunes", "2027-01-11"],
      ["viernes 8", "2027-01-08"], ["el 15", "2027-01-15"], ["3 de febrero", "2027-02-03"], ["8/1", "2027-01-08"], ["cuanto antes", "cualquiera"], ["31/2", null], ["hola", null],
    ] as const) expect(leerDia(t, HOY), t).toBe(x);
    for (const [t, x] of [["a las 3", "15:00"], ["9 y media", "09:30"], ["15.30", "15:30"], ["a las tres de la tarde", "15:00"], ["8 hs", "08:00"], ["tengo 3 hijos", null]] as const) expect(leerHora(t), t).toBe(x);
    expect([leerFranja("buenas tardes"), leerFranja("a la tarde"), leerFranja("mañana", true)]).toEqual([null, "tarde", "manana"]);
  });
  it("«dolor» no siempre es urgencia", () => {
    for (const [t, x] of [
      ["¿duele mucho ponerse un implante?", null], ["me duele una muela", "dolor"], ["dolor muy fuerte", "urgencia"], ["no es una urgencia", null], ["se me rompió un diente", "dolor"],
      ["Buenas tardes", "saludo"], ["quiero información", "solo_consulta"], ["ok gracias", "gracias"], ["me duele la cara", "dolor"],
    ] as const) expect(leerIntencion(t), t).toBe(x);
  });
});
