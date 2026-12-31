import { engineSendInteractiveButtons, engineSendInteractiveList, engineSendText } from "@/lib/flows/meta-send";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import type { DispatchInboundResult } from "@/lib/flows/types";
import { cancelarTurno, horasLibres, reprogramarTurno, reservarTurno, turnosDe } from "./agenda";
import { armarCatalogo } from "./catalogo";
import { diaSemana, leerIntencion, relojParaguay } from "./entender";
import { conversar, enProcesoDeTurno, SEGUIMIENTO, type Estado, type EstadoCrm, type Resultado } from "./recepcion";

/**
 * Une la recepcionista por reglas con el CRM. Se enciende con
 * `recepcion: true` en el `trigger_config` del flujo del menú; si ese flujo se
 * desactiva en el CRM, no contesta. El estado de cada paciente vive en su fila
 * de `flow_runs`, que admite una sola activa por contacto.
 */
type Db = ReturnType<typeof supabaseAdmin>;
interface Opciones {
  recepcion?: boolean;
  /** Minutos que se da a la doctora o la secretaria para contestar antes de atender (0 = no espera). */
  espera_minutos?: number;
  /** Esperar también en los chats donde todavía no escribió ninguna persona. */
  esperar_siempre?: boolean;
  turno_confirmado?: boolean; seguimiento_horas?: number;
}
interface Flujo { id: string; user_id: string; trigger_config: Opciones | null }
interface Corrida { id: string; status: string; vars: Record<string, unknown> | null; transition_seq: number | null; ended_at: string | null; started_at: string }

/** Hasta cuánto después de su último mensaje se considera que una persona sigue en el chat. */
const CHARLA_HUMANA_MS = 36e5;
const ESPERA_MINUTOS = 3;
const DERIVADO_MS = 12 * 36e5;
const ETIQUETA_BAJA = "No enviar mensajes";
const PREFIJO = "Estado: ";
const COLORES: Partial<Record<EstadoCrm, string>> = {
  "Turno solicitado": "#f59e0b", "Turno confirmado": "#16a34a", "Turno cancelado": "#dc2626",
  "Derivado a recepción": "#9333ea", "No interesado": "#6b7280",
};

export interface Entrada {
  accountId: string;
  contactId: string;
  conversationId: string;
  texto: string;
  tipo: string;
  metaMessageId: string;
  /** Recepción había cerrado el chat: el bot vuelve a atender. */
  estabaCerrada?: boolean;
  /** Ya se esperó a recepción: atender si nadie contestó. */
  vencida?: boolean;
}

const anotarError = (donde: string, err: unknown) =>
  console.error(`[recepcion] ${donde}:`, err instanceof Error ? err.message : err);

async function flujoDe(db: Db, accountId: string): Promise<Flujo | null> {
  const { data } = await db.from("flows").select("id, user_id, trigger_config").eq("account_id", accountId).eq("status", "active");
  return ((data ?? []) as Flujo[]).find((f) => f.trigger_config?.recepcion === true) ?? null;
}

/** Quién contestó lo último, si fue hace menos de `ventana`. El celular de la clínica cuenta como persona. */
async function ultimoEnContestar(db: Db, conversationId: string, ahora: Date, ventana: number): Promise<"agent" | "bot" | null> {
  const { data } = await db.from("messages").select("created_at, sender_type").eq("conversation_id", conversationId)
    .in("sender_type", ["agent", "bot"]).order("created_at", { ascending: false }).limit(1);
  const ultimo = (data as { created_at: string; sender_type: string }[] | null)?.[0];
  return ultimo && ahora.getTime() - Date.parse(ultimo.created_at) < ventana ? (ultimo.sender_type as "agent" | "bot") : null;
}

/**
 * Lo que el paciente escribió desde la última respuesta, si `metaMessageId`
 * sigue siendo el último mensaje del chat. `null` = alguien ya contestó, o el
 * paciente escribió de nuevo y le toca a la espera de ese otro mensaje.
 */
async function sinContestar(db: Db, conversationId: string, metaMessageId: string): Promise<string | null> {
  const { data } = await db.from("messages").select("sender_type, message_id, content_text, created_at").eq("conversation_id", conversationId)
    .order("created_at", { ascending: false }).limit(10);
  // WhatsApp manda la hora en segundos: a igual hora desempata el id, para que actúe una sola espera.
  const mensajes = ((data ?? []) as { sender_type: string; message_id: string | null; content_text: string | null; created_at: string }[])
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (b.message_id ?? "").localeCompare(a.message_id ?? ""));
  if (mensajes[0]?.message_id !== metaMessageId) return null;
  const corte = mensajes.findIndex((m) => m.sender_type !== "customer");
  return mensajes.slice(0, corte < 0 ? undefined : corte).reverse().map((m) => m.content_text?.trim()).filter(Boolean).join("\n");
}

/** Pone en marcha la espera. `false` si no se pudo: entonces se atiende ya, para no dejar al paciente sin respuesta. */
async function esperarRecepcion(e: Entrada, minutos: number): Promise<boolean> {
  const sitio = process.env.URL;
  const secreto = process.env.AUTOMATION_CRON_SECRET;
  if (!sitio || !secreto) return false;
  try {
    const r = await fetch(new URL("/.netlify/functions/esperar-recepcion-background", sitio), {
      method: "POST",
      headers: { "x-cron-secret": secreto, "Content-Type": "application/json" },
      body: JSON.stringify({ minutos, entrada: e }),
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    return r.status === 202;
  } catch (err) {
    anotarError("espera", err);
    return false;
  }
}

async function etiquetar(db: Db, accountId: string, userId: string, contactId: string, nombre: string, color = "#3b82f6") {
  const { data: todas } = await db.from("tags").select("id, name").eq("account_id", accountId);
  const etiquetas = (todas ?? []) as { id: string; name: string }[];
  let id = etiquetas.find((t) => t.name === nombre)?.id;
  if (!id) {
    const { data } = await db.from("tags").insert({ account_id: accountId, user_id: userId, name: nombre, color }).select("id").maybeSingle();
    id = (data as { id: string } | null)?.id;
  }
  if (!id) return;
  if (nombre.startsWith(PREFIJO)) {
    const viejas = etiquetas.filter((t) => t.name.startsWith(PREFIJO) && t.id !== id).map((t) => t.id);
    if (viejas.length) await db.from("contact_tags").delete().eq("contact_id", contactId).in("tag_id", viejas);
  }
  const { data: puesta } = await db.from("contact_tags").select("id").eq("contact_id", contactId).eq("tag_id", id).limit(1);
  if (!puesta?.length) await db.from("contact_tags").insert({ contact_id: contactId, tag_id: id });
}

async function anotarCampo(db: Db, accountId: string, userId: string, contactId: string, campo: string, valor: string) {
  const { data } = await db.from("custom_fields").select("id").eq("account_id", accountId).eq("field_name", campo).limit(1);
  let id = (data as { id: string }[] | null)?.[0]?.id;
  if (!id) {
    const { data: nuevo } = await db.from("custom_fields").insert({ account_id: accountId, user_id: userId, field_name: campo, field_type: "text" }).select("id").maybeSingle();
    id = (nuevo as { id: string } | null)?.id;
  }
  if (!id) return;
  const { data: hay } = await db.from("contact_custom_values").select("id").eq("contact_id", contactId).eq("custom_field_id", id).limit(1);
  if (hay?.length) await db.from("contact_custom_values").update({ value: valor }).eq("contact_id", contactId).eq("custom_field_id", id);
  else await db.from("contact_custom_values").insert({ contact_id: contactId, custom_field_id: id, value: valor });
}

/** Ficha del contacto y aviso interno. Si algo falla, el paciente igual recibe su respuesta. */
async function registrar(db: Db, e: Entrada, flujo: Flujo, r: Resultado, interes: string | undefined) {
  const { accountId, contactId, conversationId } = e;
  try {
    if (r.estadoCrm) await etiquetar(db, accountId, flujo.user_id, contactId, PREFIJO + r.estadoCrm, COLORES[r.estadoCrm]);
    if (r.baja) await etiquetar(db, accountId, flujo.user_id, contactId, ETIQUETA_BAJA, "#6b7280");
    const campos: [string, string | undefined][] = [
      ["Tratamiento de interés", interes], ["Nombre del paciente", r.estado.nombre], ["Turno por WhatsApp", r.turno], ["Próxima acción", r.aviso],
    ];
    for (const [campo, valor] of campos) if (valor) await anotarCampo(db, accountId, flujo.user_id, contactId, campo, valor.slice(0, 200));
    if (r.aviso) {
      await db.from("conversations").update({ status: "pending", updated_at: new Date().toISOString() }).eq("id", conversationId);
      const { data } = await db.from("conversations").select("assigned_agent_id").eq("id", conversationId).maybeSingle();
      const responsable = (data as { assigned_agent_id?: string | null } | null)?.assigned_agent_id ?? flujo.user_id;
      await db.from("notifications").insert({
        account_id: accountId, user_id: responsable, conversation_id: conversationId, contact_id: contactId,
        title: r.aviso.slice(0, 200), body: r.derivar ? "La recepcionista virtual dejó de responder: sigue una persona." : null,
      });
    }
  } catch (err) {
    anotarError("ficha", err);
  }
}

async function catalogoDe(db: Db, accountId: string, hoy: string) {
  const { data } = await db.from("ai_knowledge_documents").select("title, content").eq("account_id", accountId);
  return armarCatalogo((data ?? []) as { title: string; content: string }[], hoy);
}

export async function atenderPorReglas(e: Entrada, ahora = new Date()): Promise<DispatchInboundResult | null> {
  const db = supabaseAdmin();
  let flujo: Flujo | null = null;
  try {
    flujo = await flujoDe(db, e.accountId);
    if (!flujo) return null;
    if (e.tipo === "reaction") return { consumed: true, outcome: "no_match" };
    const intencion = leerIntencion(e.texto);
    const minutos = flujo.trigger_config?.espera_minutos ?? ESPERA_MINUTOS;
    if (e.vencida) {
      const pendiente = await sinContestar(db, e.conversationId, e.metaMessageId);
      if (pendiente === null) return { consumed: true, outcome: "no_match" };
      if (pendiente) e = { ...e, texto: pendiente };
    } else if (minutos > 0 && !e.estabaCerrada && intencion !== "urgencia_grave") {
      const ultimo = await ultimoEnContestar(db, e.conversationId, ahora, CHARLA_HUMANA_MS);
      const esperar = ultimo === "agent" || (!ultimo && flujo.trigger_config?.esperar_siempre === true && intencion !== "urgencia");
      if (esperar && await esperarRecepcion(e, minutos)) return { consumed: true, outcome: "no_match" };
    }
    const { data: contacto } = await db.from("contacts").select("phone").eq("id", e.contactId).maybeSingle();
    const telefono = (contacto as { phone?: string } | null)?.phone ?? "";
    const { fecha: hoy } = relojParaguay(ahora);
    const catalogo = await catalogoDe(db, e.accountId, hoy);

    // Dos mensajes seguidos se procesan a la vez: el que pierde relee el estado.
    for (let intento = 0; intento < 4; intento++) {
      const { data: filas } = await db.from("flow_runs").select("id, status, vars, transition_seq, ended_at, started_at")
        .eq("account_id", e.accountId).eq("contact_id", e.contactId).order("started_at", { ascending: false }).limit(5);
      const corridas = (filas ?? []) as Corrida[];
      const activa = corridas.find((c) => c.status === "active");
      if (corridas.length) {
        const { data: repetido } = await db.from("flow_run_events").select("id").in("flow_run_id", corridas.map((c) => c.id))
          .eq("event_type", "reply_received").filter("payload->>meta_message_id", "eq", e.metaMessageId).limit(1);
        if (repetido?.length) return { consumed: true, outcome: "duplicate_inbound_ignored" };
      }
      const ultima = corridas[0];
      const i = leerIntencion(e.texto);
      let yaDerivado = false;
      if (!activa && !e.estabaCerrada && ultima?.status === "handed_off" && ahora.getTime() - Date.parse(ultima.ended_at ?? "") < DERIVADO_MS) {
        // Lo que el bot sabe contestar, lo contesta; lo demás es para recepción, y se le da su tiempo.
        if (i === "ok") return { consumed: true, outcome: "no_match" };
        if (!i && !e.vencida && minutos > 0 && await esperarRecepcion(e, minutos)) return { consumed: true, outcome: "no_match" };
        yaDerivado = !i;
      }
      const guardado = (activa ?? ultima)?.vars as Partial<Estado> | null | undefined;
      const previo: Estado | null = activa && guardado?.paso
        ? (guardado as Estado)
        : guardado?.paso ? { paso: "libre", saludado: true, nombre: guardado.nombre, n: guardado.n } : null;

      const mudo = !e.texto.trim() || (e.tipo !== "text" && e.tipo !== "interactive" && e.tipo !== "button");
      const r: Resultado = yaDerivado
        ? {
            estado: { ...previo, paso: "libre", saludado: true },
            respuestas: [{ texto: "Tu consulta ya está con recepción y te van a responder por acá 😊. Mientras tanto, puedo ayudarte con turnos, horarios o tratamientos.", botones: ["Pedir un turno", "Ver tratamientos"] }],
          }
        : mudo
        ? {
            estado: previo ?? { paso: "libre", saludado: true },
            respuestas: [{ texto: "Recibí tu mensaje 😊, pero por acá todavía no puedo escuchar audios ni ver archivos. ¿Me lo escribís? Si preferís, te paso con recepción para que lo vean.", botones: ["Hablar con recepción"] }],
          }
        : await conversar(previo, e.texto, {
            hoy, catalogo, confirmaSolo: flujo.trigger_config?.turno_confirmado === true,
            libres: horasLibres,
            reservar: (t) => reservarTurno({ agenda_fecha: t.fecha, agenda_hora: t.hora, nombre: t.nombre, motivo: t.tratamiento }, telefono),
            misTurnos: () => turnosDe(telefono),
            cancelar: (t) => cancelarTurno(telefono, t),
            reprogramar: (viejo, nuevo) => reprogramarTurno(telefono, viejo, nuevo),
          });

      const cambios = {
        vars: r.estado, current_node_key: "start", last_advanced_at: ahora.toISOString(),
        ...(r.derivar ? { status: "handed_off", ended_at: ahora.toISOString(), end_reason: "handoff_node" } : { status: "active" }),
      };
      let id: string | undefined;
      if (activa) {
        const seq = activa.transition_seq ?? 0;
        const { data } = await db.from("flow_runs").update({ ...cambios, transition_seq: seq + 1 })
          .eq("id", activa.id).eq("status", "active").eq("transition_seq", seq).select("id");
        id = (data as { id: string }[] | null)?.[0]?.id;
      } else {
        const { data } = await db.from("flow_runs").insert({
          ...cambios, flow_id: flujo.id, account_id: e.accountId, user_id: flujo.user_id, contact_id: e.contactId, conversation_id: e.conversationId,
        }).select("id").maybeSingle();
        id = (data as { id: string } | null)?.id;
      }
      if (!id) continue;

      await db.from("flow_run_events").insert({ flow_run_id: id, event_type: "reply_received", node_key: r.estado.paso, payload: { meta_message_id: e.metaMessageId, intencion: i } });
      const destino = { accountId: e.accountId, userId: flujo.user_id, conversationId: e.conversationId, contactId: e.contactId };
      for (const { texto, botones } of r.respuestas) {
        // WhatsApp admite hasta tres botones; con más opciones va una lista para tocar.
        if (botones && botones.length > 3) await engineSendInteractiveList({ ...destino, bodyText: texto, buttonLabel: "Ver horarios", sections: [{ rows: botones.map((title, n) => ({ id: `rec:${n}`, title })) }] });
        else if (botones) await engineSendInteractiveButtons({ ...destino, bodyText: texto, buttons: botones.map((title, n) => ({ id: `rec:${n}`, title })) });
        else await engineSendText({ ...destino, text: texto });
      }
      const interes = r.estado.interes ?? previo?.interes;
      await registrar(db, e, flujo, r, interes);
      return { consumed: true, flow_run_id: id, outcome: r.derivar ? "handed_off" : "advanced" };
    }
    anotarError("estado", "no se pudo guardar tras varios intentos");
  } catch (err) {
    anotarError("atender", err);
  }
  return flujo ? { consumed: true, outcome: "run_error" } : null;
}

/**
 * Un solo recordatorio a quien dejó un turno a medio pedir. Siempre dentro de
 * las 24 horas de su último mensaje, que es lo que WhatsApp permite.
 */
export async function enviarSeguimientos(db: Db, ahora = new Date()): Promise<number> {
  let enviados = 0;
  try {
    const { fecha, hora } = relojParaguay(ahora);
    if (hora < 8 || hora >= 20 || diaSemana(fecha) === 0) return 0;
    const { data } = await db.from("flows").select("id, user_id, account_id, trigger_config").eq("status", "active");
    for (const flujo of ((data ?? []) as (Flujo & { account_id: string })[]).filter((f) => f.trigger_config?.recepcion === true)) {
      const horas = flujo.trigger_config?.seguimiento_horas ?? 3;
      if (!(horas > 0 && horas < 22)) continue; // 0 = sin seguimiento
      const { data: filas } = await db.from("flow_runs").select("id, vars, transition_seq, last_advanced_at, contact_id, conversation_id")
        .eq("flow_id", flujo.id).eq("status", "active").order("last_advanced_at", { ascending: true }).limit(200);
      const { data: bajas } = await db.from("tags").select("id").eq("account_id", flujo.account_id).eq("name", ETIQUETA_BAJA).limit(1);
      const baja = (bajas as { id: string }[] | null)?.[0]?.id;
      for (const c of (filas ?? []) as { id: string; vars: Estado; transition_seq: number | null; last_advanced_at: string; contact_id: string; conversation_id: string }[]) {
        const pasadas = (ahora.getTime() - Date.parse(c.last_advanced_at)) / 36e5;
        if (pasadas < horas || pasadas > 23 || !c.vars?.paso || !enProcesoDeTurno(c.vars) || c.vars.seguimiento) continue;
        if (await ultimoEnContestar(db, c.conversation_id, ahora, DERIVADO_MS) === "agent") continue;
        if (baja) {
          const { data: tiene } = await db.from("contact_tags").select("id").eq("contact_id", c.contact_id).eq("tag_id", baja).limit(1);
          if (tiene?.length) continue;
        }
        const seq = c.transition_seq ?? 0;
        // Se marca antes de enviar: si algo falla, no se repite.
        const { data: mio } = await db.from("flow_runs").update({ vars: { ...c.vars, seguimiento: true }, transition_seq: seq + 1 })
          .eq("id", c.id).eq("status", "active").eq("transition_seq", seq).select("id");
        if (!mio?.length) continue;
        await engineSendText({ accountId: flujo.account_id, userId: flujo.user_id, conversationId: c.conversation_id, contactId: c.contact_id, text: SEGUIMIENTO });
        enviados++;
      }
    }
  } catch (err) {
    anotarError("seguimiento", err);
  }
  return enviados;
}
