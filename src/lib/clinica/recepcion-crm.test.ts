import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeTables } from "@/lib/flows/fake-db.test-helper";

type Fila = Record<string, unknown>;
const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, enviados: [] as { a: string; t: string }[], db: null as unknown }));
vi.mock("@/lib/flows/admin-client", async () => {
  const { createFakeDb } = await import("@/lib/flows/fake-db.test-helper");
  return { supabaseAdmin: () => (h.db ??= createFakeDb(h.tables as FakeTables)) };
});
vi.mock("@/lib/flows/meta-send", () => ({
  engineSendText: async (a: { contactId: string; text: string }) => (h.enviados.push({ a: a.contactId, t: a.text }), { whatsapp_message_id: "t" }),
  engineSendInteractiveList: async (a: { contactId: string; bodyText: string; sections: { rows: { title: string }[] }[] }) => (h.enviados.push({ a: a.contactId, t: `${a.bodyText} [lista: ${a.sections[0].rows.map((x) => x.title)}]` }), { whatsapp_message_id: "l" }),
  engineSendInteractiveButtons: async (a: { contactId: string; bodyText: string }) => (h.enviados.push({ a: a.contactId, t: a.bodyText }), { whatsapp_message_id: "b" }),
}));
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { atenderPorReglas, enviarSeguimientos } from "./recepcion-crm";

let ahora: Date;
let n = 0;
let reservas: Fila[];
let esperas: { minutos: number }[];
let relojCaido: boolean;
let horas: string[];
const mandar = (texto: string, contacto = "c1", extra: Fila = {}) =>
  atenderPorReglas({ accountId: "a", contactId: contacto, conversationId: `v-${contacto}`, texto, tipo: "text", metaMessageId: `m${n++}`, ...extra }, ahora);
const ultimo = () => h.enviados.at(-1)?.t ?? "";
const pasar = (horas: number) => { ahora = new Date(ahora.getTime() + horas * 36e5); };
const etiquetas = (c = "c1") => h.tables.contact_tags.filter((x) => x.contact_id === c).map((x) => h.tables.tags.find((t) => t.id === x.tag_id)!.name);

beforeEach(() => {
  ahora = new Date("2027-01-04T13:00:00Z"); // lunes, 10:00 en Paraguay
  h.enviados = []; reservas = []; esperas = []; horas = ["09:00", "15:00"]; relojCaido = false; h.db = null;
  h.tables = {
    flows: [{ id: "f", account_id: "a", user_id: "u", status: "active", trigger_config: { recepcion: true } }],
    flow_runs: [], flow_run_events: [], messages: [], tags: [], contact_tags: [], custom_fields: [], contact_custom_values: [], notifications: [], ai_knowledge_documents: [],
    contacts: [{ id: "c1", phone: "+595 981 000001" }, { id: "c2", phone: "+595 981 000002" }],
    conversations: [{ id: "v-c1", status: "open" }, { id: "v-c2", status: "open" }],
  };
  vi.stubEnv("CLINICA_SUPABASE_URL", "https://clinica.test"); vi.stubEnv("CLINICA_SUPABASE_ANON_KEY", "p"); vi.stubEnv("CLINICA_BOT_CLAVE", "k");
  vi.stubEnv("URL", "https://crm.test"); vi.stubEnv("AUTOMATION_CRON_SECRET", "s");
  vi.stubGlobal("fetch", async (destino: string | URL, o: { body: string }) => {
    const url = String(destino);
    if (url.includes("esperar-recepcion")) { if (relojCaido) return new Response("", { status: 500 }); esperas.push(JSON.parse(o.body)); return new Response(null, { status: 202 }); }
    if (url.endsWith("bot_reservar")) { reservas.push(JSON.parse(o.body)); return Response.json("ok"); }
    if (url.endsWith("bot_horas_libres")) return Response.json(horas.map((hora) => ({ fecha: "2027-01-08", hora })));
    return new Response("", { status: 404 }); // cambios de turno todavía sin instalar
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("reserva, avisa a recepción y completa la ficha, sin mezclar pacientes", async () => {
  await mandar("Hola");
  await mandar("quiero un turno", "c2");
  await mandar("turno para limpieza el viernes a las 9");
  await mandar("Ana Prueba");
  expect(reservas).toHaveLength(1);
  expect(reservas[0]).toMatchObject({ p_fecha: "2027-01-08", p_hora: "09:00", p_paciente: "Ana Prueba", p_telefono: "+595 981 000001", p_tratamiento: "Limpieza y profilaxis" });
  expect(etiquetas()).toEqual(["Estado: Turno solicitado"]);
  expect(etiquetas("c2")).toEqual(["Estado: Pendiente de agendamiento"]);
  expect(h.tables.notifications).toHaveLength(1);
  expect(h.tables.notifications[0].title).toContain("SIN confirmar");
  expect(h.tables.conversations[0].status).toBe("pending");
  const campos = Object.fromEntries(h.tables.contact_custom_values.map((v) => [h.tables.custom_fields.find((c) => c.id === v.custom_field_id)!.field_name, v.value]));
  expect(campos).toMatchObject({ "Nombre del paciente": "Ana Prueba", "Turno por WhatsApp": "Viernes 8 de enero, 09:00" });
  await mandar("¿dónde queda?"); // después de reservar sigue atendiendo
  expect(ultimo()).toContain("Mcal. Estigarribia");
});
it("con más de tres horas libres manda una lista para tocar", async () => {
  horas = ["08:00", "08:30", "09:00", "09:30", "10:00"];
  await mandar("turno para limpieza el viernes");
  expect(ultimo()).toContain("[lista: 08:00,08:30,09:00,09:30,10:00]");
  await mandar("09:30");
  await mandar("Ana Prueba");
  expect(reservas[0]).toMatchObject({ p_hora: "09:30" });
});
it("no contesta dos veces el mismo mensaje", async () => {
  await mandar("Hola", "c1", { metaMessageId: "igual" });
  await mandar("Hola", "c1", { metaMessageId: "igual" });
  expect(h.enviados).toHaveLength(1);
});
describe("espera a la doctora o la secretaria", () => {
  const escribe = (quien: string, texto: string, id: string) => h.tables.messages.push({ id, message_id: id, conversation_id: "v-c1", sender_type: quien, content_text: texto, created_at: ahora.toISOString() });
  const llega = async (texto: string, id: string, extra: Fila = {}) => { pasar(1 / 3600); escribe("customer", texto, id); return mandar(texto, "c1", { metaMessageId: id, ...extra }); };
  const vence = (texto: string, id: string) => { pasar(0.05); return mandar(texto, "c1", { metaMessageId: id, vencida: true }); };

  it("si nadie contesta en 3 minutos, atiende con todo lo que escribió", async () => {
    escribe("agent", "Hola, soy la doctora", "d1");
    await llega("quiero un turno", "p1");
    await llega("para limpieza", "p2");
    expect(h.enviados).toEqual([]);
    expect(esperas.map((x) => x.minutos)).toEqual([3, 3]);
    await vence("quiero un turno", "p1"); // el paciente escribió después: no le toca
    expect(h.enviados).toEqual([]);
    await vence("para limpieza", "p2");
    expect(h.enviados).toHaveLength(1);
    expect(ultimo()).toMatch(/día/);
  });
  it("si una persona contesta a tiempo, no entra", async () => {
    escribe("agent", "Hola", "d1");
    await llega("quiero un turno", "p1");
    pasar(0.02);
    escribe("agent", "¿Qué día te queda bien?", "d2");
    await vence("quiero un turno", "p1");
    expect(h.enviados).toEqual([]);
  });
  it("sin ninguna persona en el chat contesta enseguida, salvo que se pida esperar siempre", async () => {
    await llega("Hola", "p1");
    expect(h.enviados).toHaveLength(1);
    h.enviados = [];
    h.tables.flows[0].trigger_config = { recepcion: true, esperar_siempre: true, espera_minutos: 2 };
    await llega("quiero un turno", "p2");
    expect(h.enviados).toEqual([]);
    expect(esperas[0].minutos).toBe(2);
    escribe("bot", "¿Para qué tratamiento?", "b1");
    await llega("limpieza", "p3"); // ya entró el bot: sigue sin demoras
    expect(h.enviados).toHaveLength(1);
  });
  it("una emergencia, un chat cerrado o un reloj caído se atienden en el momento", async () => {
    escribe("agent", "Hola", "d1");
    await llega("no puedo respirar", "p1");
    expect(ultimo()).toContain("hospital");
    await llega("Hola", "p2", { estabaCerrada: true });
    expect(h.enviados).toHaveLength(2);
    relojCaido = true;
    await llega("quiero un turno", "p3");
    expect(h.enviados).toHaveLength(3);
  });
  it("derivado: espera a recepción y después responde sin dejarlo solo", async () => {
    await llega("quiero hablar con una persona", "p1");
    h.enviados = [];
    pasar(1 / 3600);
    escribe("bot", "Le paso tu consulta a recepción", "b1");
    await llega("es por lo que me dijeron la otra vez", "p2");
    expect(h.enviados).toEqual([]);
    await vence("es por lo que me dijeron la otra vez", "p2");
    expect(ultimo()).toContain("ya está con recepción");
  });
});
it("derivado y sin respuesta de nadie, un saludo lo retoma", async () => {
  await mandar("quiero hablar con una persona");
  await mandar("Hola");
  expect(ultimo()).toContain("Hola");
  await mandar("quiero hablar con una persona");
  await mandar("a que hora abren?"); // derivado, pero sigue contestando lo que sabe
  expect(ultimo()).toContain("lunes a viernes");
});
it("un solo seguimiento, en horario, y nunca a quien lo rechazó", async () => {
  await mandar("quiero un turno");
  await mandar("quiero un turno", "c2");
  h.tables.tags.push({ id: "baja", account_id: "a", name: "No enviar mensajes" });
  h.tables.contact_tags.push({ id: "x", contact_id: "c2", tag_id: "baja" });
  h.enviados = [];
  const db = supabaseAdmin();
  pasar(1);
  expect(await enviarSeguimientos(db, ahora)).toBe(0);
  pasar(3);
  expect(await enviarSeguimientos(db, ahora)).toBe(1);
  expect(h.enviados).toEqual([{ a: "c1", t: expect.stringContaining("todavía te gustaría coordinar tu turno") }]);
  pasar(1);
  expect(await enviarSeguimientos(db, ahora)).toBe(0);
  await mandar("si, una limpieza");
  expect(ultimo()).toMatch(/día/);
  pasar(8); // 23:00
  expect(await enviarSeguimientos(db, ahora)).toBe(0);
});
it("sin la función de cambios instalada, un pedido de cancelar va a recepción", async () => {
  await mandar("quiero cancelar mi turno");
  await mandar("Ana Prueba, el viernes a las 9");
  expect(h.tables.notifications.at(-1)!.title).toContain("CANCELAR");
});
it("un audio recibe una explicación; apagada, no interviene", async () => {
  await mandar("", "c1", { tipo: "audio" });
  expect(ultimo()).toContain("escuchar audios");
  h.tables.flows[0].trigger_config = {};
  expect(await mandar("Hola")).toBeNull();
});
