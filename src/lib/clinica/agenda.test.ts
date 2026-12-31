import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeTables } from "@/lib/flows/fake-db.test-helper";

type Lista = { bodyText: string; sections: { rows: { id: string; title: string; description?: string }[] }[] };
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  textos: [] as string[],
  listas: [] as unknown[],
}));
vi.mock("@/lib/flows/admin-client", async () => {
  const { createFakeDb } = await import("@/lib/flows/fake-db.test-helper");
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables) };
});
vi.mock("@/lib/flows/meta-send", () => ({
  engineSendText: async (a: { text: string }) => (h.textos.push(a.text), { whatsapp_message_id: "t" }),
  engineSendMedia: async () => ({ whatsapp_message_id: "m" }),
  engineSendInteractiveButtons: async () => ({ whatsapp_message_id: "b" }),
  engineSendInteractiveList: async (a: unknown) => (h.listas.push(a), { whatsapp_message_id: "l" }),
}));

import { dispatchInboundToFlows } from "@/lib/flows/engine";
import { fechaLegible, filasAgenda, leerEleccion } from "./agenda";
import { MENU_CLINICA } from "./menu";

const LIBRES = [
  ...["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"].map((hora) => ({ fecha: "2027-01-04", hora })),
  { fecha: "2027-01-05", hora: "15:00" },
];
let reservas: string[];
let pedidos: { funcion: string; datos: Record<string, unknown> }[];
let caida: boolean;
let n = 0;

const enviar = (message: Record<string, unknown>) =>
  dispatchInboundToFlows({
    accountId: "a", userId: "u", contactId: "c", conversationId: "v", isFirstInboundMessage: false,
    message: { meta_message_id: `m${n++}`, ...message },
  } as unknown as Parameters<typeof dispatchInboundToFlows>[0]);
const escribir = (text: string) => enviar({ kind: "text", text });
const tocar = (reply_id: string) => enviar({ kind: "interactive_reply", reply_id, reply_title: "" });
const ultima = () => h.listas.at(-1) as Lista;
const ids = () => ultima().sections.flatMap((s) => s.rows.map((r) => r.id));
const run = () => h.tables.flow_runs.at(-1)!;

async function hastaDias() {
  await escribir("Hola");
  await tocar("turno");
  await escribir("Ana Prueba");
  await tocar("ag:t:limpieza");
}

beforeEach(() => {
  h.textos = [];
  h.listas = [];
  reservas = [];
  pedidos = [];
  caida = false;
  h.tables = {
    flows: [{ ...MENU_CLINICA, id: "f", account_id: "a", user_id: "u", status: "active", fallback_policy: {}, created_at: "2026-01-01" }],
    flow_nodes: MENU_CLINICA.nodes.map((x) => ({ ...x, flow_id: "f" })) as unknown as Record<string, unknown>[],
    flow_runs: [], flow_run_events: [], messages: [],
    contacts: [{ id: "c", phone: "+595 981 000001" }],
    conversations: [{ id: "v", status: "open" }],
  };
  vi.stubEnv("CLINICA_SUPABASE_URL", "https://clinica.test");
  vi.stubEnv("CLINICA_SUPABASE_ANON_KEY", "publica");
  vi.stubEnv("CLINICA_BOT_CLAVE", "clave-secreta");
  vi.stubGlobal("fetch", async (url: string, o: { body: string }) => {
    const funcion = url.split("/").at(-1)!;
    pedidos.push({ funcion, datos: JSON.parse(o.body) });
    if (caida) return new Response("clave-secreta", { status: 500 });
    return Response.json(funcion === "bot_reservar" ? (reservas.shift() ?? "ok") : LIBRES);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("pedir turno con la agenda", () => {
  it("ofrece días y horas, reserva y pasa a recepción", async () => {
    await hastaDias();
    expect(ids()).toEqual(["ag:d:2027-01-04", "ag:d:2027-01-05", "dia_persona"]);
    await tocar("ag:d:2027-01-04");
    expect(ultima().bodyText).toContain("Lunes 4 de enero");
    expect(ids()).toHaveLength(10);
    await tocar("ag:p:2027-01-04:8");
    expect(ids()).toEqual(["ag:h:2027-01-04:12:00", "ag:h:2027-01-04:12:30", "ag:h:2027-01-04:13:00", "hora_otro_dia"]);
    await tocar("ag:h:2027-01-04:12:30");
    expect(pedidos.at(-1)).toEqual({
      funcion: "bot_reservar",
      datos: {
        p_clave: "clave-secreta", p_fecha: "2027-01-04", p_hora: "12:30", p_paciente: "Ana Prueba",
        p_telefono: "+595 981 000001", p_tratamiento: "Limpieza y profilaxis",
      },
    });
    expect(h.textos.at(-1)).toContain("Lunes 4 de enero, 12:30");
    expect(h.textos.at(-1)).toContain("no está confirmado");
    expect(run().status).toBe("handed_off");
    expect(h.tables.conversations[0].status).toBe("pending");
  });
  it("si la hora se ocupó, vuelve a ofrecer días", async () => {
    reservas = ["ocupado"];
    await hastaDias();
    await tocar("ag:d:2027-01-05");
    await tocar("ag:h:2027-01-05:15:00");
    expect(h.textos.at(-1)).toContain("se acaba de ocupar");
    expect(run().current_node_key).toBe("turno_dia");
    await tocar("ag:d:2027-01-04");
    await tocar("ag:h:2027-01-04:09:00");
    expect(h.textos.at(-1)).toContain("Te guardamos");
  });
  it("con dos turnos o un fallo al reservar, no afirma que quedó reservado", async () => {
    for (const falla of ["limite", "caida"]) {
      reservas = ["limite"];
      caida = false;
      await hastaDias();
      await tocar("ag:d:2027-01-05");
      caida = falla === "caida";
      await tocar("ag:h:2027-01-05:15:00");
      expect(h.textos.at(-1), falla).toContain("No pude completar");
      expect(run().status).toBe("handed_off");
    }
  });
  it("si la agenda no responde o no está configurada, pide el día por texto", async () => {
    for (const falla of ["caida", "sin clave"]) {
      caida = falla === "caida";
      if (!caida) vi.stubEnv("CLINICA_BOT_CLAVE", "");
      await hastaDias();
      expect(run().current_node_key, falla).toBe("turno_fecha");
      await escribir("El lunes a la mañana");
      expect(h.textos.at(-1)).toContain("El lunes a la mañana");
      expect(run().status).toBe("handed_off");
    }
    expect(JSON.stringify(h.tables.flow_run_events)).not.toContain("clave-secreta");
  });
  it("un texto en vez de un toque repite la misma lista", async () => {
    await hastaDias();
    await tocar("ag:d:2027-01-05");
    await escribir("a las tres");
    expect(ids()).toEqual(["ag:h:2027-01-05:15:00", "hora_otro_dia"]);
  });
});

describe("filas de la agenda", () => {
  it("nunca pasa los límites de WhatsApp", () => {
    const muchas = Array.from({ length: 366 }, (_, d) =>
      Array.from({ length: 22 }, (_, i) => ({
        fecha: new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10),
        hora: `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
      })),
    ).flat();
    for (let d = 0; d < 366; d++) {
      const filas = filasAgenda("dias", muchas.slice(d * 22), {}, 1);
      expect(filas.length).toBeLessThanOrEqual(9);
      for (const f of filas) expect(f.title.length, f.title).toBeLessThanOrEqual(24);
    }
    const vistas: string[] = [];
    let desde = 0;
    for (let i = 0; i < 5; i++) {
      const filas = filasAgenda("horas", muchas, { agenda_fecha: "2027-01-04", agenda_desde: desde }, 1);
      expect(filas.length).toBeLessThanOrEqual(9);
      vistas.push(...filas.filter((f) => f.id.startsWith("ag:h")).map((f) => f.title));
      const mas = filas.find((f) => f.id.startsWith("ag:p"));
      if (!mas) break;
      desde = Number(mas.id.split(":").at(-1));
    }
    expect(vistas).toHaveLength(22);
    expect(new Set(vistas).size).toBe(22);
  });
  it("ignora opciones que no son suyas", () => {
    const lista = { tipo: "dias" as const, al_elegir_dia: "d", al_elegir_hora: "h", sin_opciones: "s" };
    for (const id of ["turno", "ag:t:otro", "ag:t:constructor", "ag:d:hoy", "ag:h:2027-01-04", "ag:x:2027-01-04"]) {
      expect(leerEleccion(id, lista), id).toBeNull();
    }
    expect(leerEleccion("ag:d:2027-01-04")).toBeNull();
    expect(fechaLegible("2027-01-06")).toBe("Miércoles 6 de enero");
  });
});
