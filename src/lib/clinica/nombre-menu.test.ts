import { beforeEach, expect, it, vi } from "vitest";
import type { FakeTables } from "@/lib/flows/fake-db.test-helper";

const h = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, texto: vi.fn(async (_: { text: string }) => ({ whatsapp_message_id: "w" })), lista: vi.fn(async () => ({ whatsapp_message_id: "w" })) }));
vi.mock("@/lib/flows/admin-client", async () => {
  const { createFakeDb } = await import("@/lib/flows/fake-db.test-helper");
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables, new Set()) };
});
vi.mock("@/lib/flows/meta-send", () => ({ engineSendText: h.texto, engineSendMedia: vi.fn(), engineSendInteractiveButtons: vi.fn(), engineSendInteractiveList: h.lista }));

import { dispatchInboundToFlows } from "@/lib/flows/engine";
import { MENU_CLINICA } from "./menu";

const ahora = new Date().toISOString();
beforeEach(() => {
  h.tables = {
    flows: [{ id: "f", account_id: "a", user_id: "u", status: "active", trigger_type: "keyword", trigger_config: {}, entry_node_id: "start", fallback_policy: {}, created_at: ahora }],
    flow_nodes: MENU_CLINICA.nodes.map((n) => ({ flow_id: "f", ...n })) as unknown as Record<string, unknown>[],
    flow_runs: [{ id: "r", flow_id: "f", account_id: "a", user_id: "u", contact_id: "k", conversation_id: "c", status: "active", current_node_key: "turno_nombre", transition_seq: 0, vars: {}, reprompt_count: 0, started_at: ahora, last_advanced_at: ahora }],
    flow_run_events: [], messages: [],
  };
});
let n = 0;
const escribir = (text: string) => dispatchInboundToFlows({ accountId: "a", userId: "u", contactId: "k", conversationId: "c", isFirstInboundMessage: false, message: { kind: "text", text, meta_message_id: `m${n++}` } });
const run = () => h.tables.flow_runs[0] as { current_node_key: string; vars: { nombre?: string } };

it("«soy yo» no avanza: vuelve a pedir nombre y apellido", async () => {
  await escribir("soy yo");
  expect(run()).toMatchObject({ current_node_key: "turno_nombre", vars: {} });
  expect(h.texto.mock.calls[0][0].text).toContain("nombre y apellido completos");
  await escribir("soy Ana Prueba");
  expect(run()).toMatchObject({ current_node_key: "turno_motivo", vars: { nombre: "Ana Prueba" } });
});
it("insiste una sola vez", async () => {
  await escribir("Ana");
  await escribir("Ana");
  expect(run()).toMatchObject({ current_node_key: "turno_motivo", vars: { nombre: "Ana" } });
});
