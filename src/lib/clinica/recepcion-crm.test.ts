import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FakeTables } from "@/lib/flows/fake-db.test-helper";

type Fila = Record<string, unknown>;
const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, enviados: [] as { a: string; t: string }[], db: null as unknown }));
vi.mock("@/lib/flows/admin-client", async () => {
  const { createFakeDb } = await import("@/lib/flows/fake-db.test-helper");
  return { supabaseAdmin: () => (h.db ??= createFakeDb(h.tables as FakeTables)) };
});
vi.mock("@/lib/flows/meta-send", () => ({
  engineSendText: async (a: { contactId: string; text: string }) => (h.enviados.push({ a: a.contactId, t: a.text }), { whatsapp_message_id: "t" }),
  engineSendInteractiveButtons: async (a: { contactId: string; bodyText: string }) => (h.enviados.push({ a: a.contactId, t: a.bodyText }), { whatsapp_message_id: "b" }),
}));
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { atenderPorReglas, enviarSeguimientos } from "./recepcion-crm";

let ahora: Date;
let n = 0;
let reservas: Fila[];
const mandar = (texto: string, contacto = "c1", extra: Fila = {}) =>
  atenderPorReglas({ accountId: "a", contactId: contacto, conversationId: `v-${contacto}`, texto, tipo: "text", metaMessageId: `m${n++}`, ...extra }, ahora);
const ultimo = () => h.enviados.at(-1)?.t ?? "";
const pasar = (horas: number) => { ahora = new Date(ahora.getTime() + horas * 36e5); };
const etiquetas = (c = "c1") => h.tables.contact_tags.filter((x) => x.contact_id === c).map((x) => h.tables.tags.find((t) => t.id === x.tag_id)!.name);

beforeEach(() => {
  ahora = new Date("2027-01-04T13:00:00Z"); // lunes, 10:00 en Paraguay
  h.enviados = []; reservas = []; h.db = null;
  h.tables = {
    flows: [{ id: "f", account_id: "a", user_id: "u", status: "active", trigger_config: { recepcion: true } }],
    flow_runs: [], flow_run_events: [], messages: [], tags: [], contact_tags: [], custom_fields: [], contact_custom_values: [], notifications: [], ai_knowledge_documents: [],
    contacts: [{ id: "c1", phone: "+595 981 000001" }, { id: "c2", phone: "+595 981 000002" }],
    conversations: [{ id: "v-c1", status: "open" }, { id: "v-c2", status: "open" }],
  };
  vi.stubEnv("CLINICA_SUPABASE_URL", "https://clinica.test"); vi.stubEnv("CLINICA_SUPABASE_ANON_KEY", "p"); vi.stubEnv("CLINICA_BOT_CLAVE", "k");
  vi.stubGlobal("fetch", async (url: string, o: { body: string }) => {
    if (url.endsWith("bot_reservar")) { reservas.push(JSON.parse(o.body)); return Response.json("ok"); }
    if (url.endsWith("bot_horas_libres")) return Response.json(["09:00", "15:00"].map((hora) => ({ fecha: "2027-01-08", hora })));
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
it("no contesta dos veces el mismo mensaje", async () => {
  await mandar("Hola", "c1", { metaMessageId: "igual" });
  await mandar("Hola", "c1", { metaMessageId: "igual" });
  expect(h.enviados).toHaveLength(1);
});
it("calla mientras atiende una persona y vuelve después", async () => {
  await mandar("quiero hablar con una persona");
  expect(h.tables.flow_runs[0].status).toBe("handed_off");
  h.enviados = [];
  await mandar("es por el precio de un implante");
  expect(h.enviados).toEqual([]);
  h.tables.messages.push({ conversation_id: "v-c1", sender_type: "agent", created_at: ahora.toISOString() });
  await mandar("Hola");
  await mandar("quiero un turno");
  expect(h.enviados).toEqual([]);
  pasar(13);
  await mandar("Hola");
  expect(h.enviados).toHaveLength(1);
});
it("derivado y sin respuesta de nadie, un saludo lo retoma", async () => {
  await mandar("quiero hablar con una persona");
  await mandar("Hola");
  expect(ultimo()).toContain("Hola");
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
