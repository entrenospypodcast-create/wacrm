/**
 * Agenda de la Clínica San Fernando para el menú de WhatsApp.
 *
 * El bot no lee tablas de la plataforma: solo llama a las dos funciones de
 * `clinica/agenda-bot.sql`, que calculan las horas libres y crean el turno sin
 * confirmar. Todas las reglas (horario, duración, feriados) viven allí.
 */
const MAX_FILAS = 10; // tope de WhatsApp por lista
const HORAS_POR_PAGINA = 8;
const ESPERA_MS = 6000;

export interface HoraLibre {
  /** AAAA-MM-DD */
  fecha: string;
  /** HH:MM */
  hora: string;
}

/** Marca una lista del menú cuyas filas salen de la agenda. */
export interface ListaAgenda {
  tipo: "dias" | "horas";
  al_elegir_dia: string;
  al_elegir_hora: string;
  /** Paso al que se va si no hay nada que ofrecer o la agenda no responde. */
  sin_opciones: string;
}

export interface FilaAgenda {
  id: string;
  title: string;
  description?: string;
}

export type ResultadoReserva = "ok" | "ocupado" | "limite";
type Vars = Record<string, unknown>;

const TRATAMIENTOS: Record<string, string> = {
  consulta: "Consulta y evaluación",
  limpieza: "Limpieza y profilaxis",
  ortodoncia: "Control de ortodoncia",
};

export const TRATAMIENTOS_AGENDA: string[] = Object.values(TRATAMIENTOS);

const texto = (v: unknown) => (typeof v === "string" ? v : "");

async function llamar(funcion: string, datos: Record<string, unknown>): Promise<unknown> {
  const url = process.env.CLINICA_SUPABASE_URL;
  const publica = process.env.CLINICA_SUPABASE_ANON_KEY;
  const clave = process.env.CLINICA_BOT_CLAVE;
  if (!url || !publica || !clave) throw new Error("agenda sin configurar");
  const r = await fetch(`${url}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: { apikey: publica, "Content-Type": "application/json" },
    body: JSON.stringify({ p_clave: clave, ...datos }),
    signal: AbortSignal.timeout(ESPERA_MS),
    cache: "no-store",
  });
  // Sin el cuerpo de la respuesta: podría acabar en el registro de eventos.
  if (!r.ok) throw new Error(`agenda: ${funcion} respondió ${r.status}`);
  return r.json();
}

export function fechaLegible(fecha: string, formato: "corto" | "largo" = "largo"): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  const parte = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("es", { timeZone: "UTC", ...o }).format(d).replace(".", "");
  const semana = parte({ weekday: "long" });
  const mes = parte({ month: formato === "largo" ? "long" : "short" });
  const dia = `${semana[0].toUpperCase()}${semana.slice(1)} ${d.getUTCDate()}`;
  return formato === "largo" ? `${dia} de ${mes}` : `${dia} ${mes}`;
}

/** Filas para la lista; `fijas` son las que el menú ya trae y ocupan lugar. */
export function filasAgenda(
  tipo: ListaAgenda["tipo"],
  libres: HoraLibre[],
  vars: Vars,
  fijas: number,
): FilaAgenda[] {
  if (tipo === "dias") {
    const porDia = new Map<string, number>();
    for (const l of libres) porDia.set(l.fecha, (porDia.get(l.fecha) ?? 0) + 1);
    return [...porDia].slice(0, MAX_FILAS - fijas).map(([fecha, n]) => ({
      id: `ag:d:${fecha}`,
      title: fechaLegible(fecha, "corto"),
      description: n === 1 ? "Queda 1 hora" : `${n} horas disponibles`,
    }));
  }
  const fecha = texto(vars.agenda_fecha);
  const horas = libres.filter((l) => l.fecha === fecha).map((l) => l.hora);
  const pedido = Number(vars.agenda_desde) || 0;
  const desde = pedido < horas.length ? pedido : 0;
  const resto = horas.slice(desde);
  const caben = MAX_FILAS - fijas;
  const visibles = resto.length <= caben ? resto : resto.slice(0, Math.min(HORAS_POR_PAGINA, caben - 1));
  const filas: FilaAgenda[] = visibles.map((h) => ({ id: `ag:h:${fecha}:${h}`, title: h }));
  if (visibles.length < resto.length) {
    filas.push({ id: `ag:p:${fecha}:${desde + visibles.length}`, title: "➡️ Más horas" });
  }
  return filas;
}

export async function horasLibres(tratamiento: string): Promise<HoraLibre[]> {
  return (await llamar("bot_horas_libres", { p_tratamiento: tratamiento })) as HoraLibre[];
}

export async function opcionesAgenda(tipo: ListaAgenda["tipo"], vars: Vars, fijas: number) {
  return filasAgenda(tipo, await horasLibres(texto(vars.motivo)), vars, fijas);
}

/**
 * Lee lo que el paciente tocó. Devuelve los datos a guardar y, si la fila
 * salió de la agenda, el paso siguiente. `null` = no es una opción nuestra.
 */
export function leerEleccion(id: string, lista?: ListaAgenda): { vars: Vars; siguiente?: string } | null {
  const t = /^ag:t:(\w+)$/.exec(id);
  if (t && Object.hasOwn(TRATAMIENTOS, t[1])) return { vars: { motivo: TRATAMIENTOS[t[1]] } };
  const m = /^ag:([dhp]):(\d{4}-\d{2}-\d{2})(?::(\d{2}:\d{2}|\d{1,2}))?$/.exec(id);
  if (!m || !lista) return null;
  const [, clase, fecha, extra] = m;
  const base = { agenda_fecha: fecha, fecha_texto: fechaLegible(fecha) };
  if (clase === "h" && extra?.includes(":")) {
    return { vars: { ...base, agenda_hora: extra }, siguiente: lista.al_elegir_hora };
  }
  if (clase === "h") return null;
  return { vars: { ...base, agenda_desde: clase === "p" ? Number(extra) || 0 : 0 }, siguiente: lista.al_elegir_dia };
}

/** Turnos próximos sacados por este mismo número desde WhatsApp. */
export async function turnosDe(telefono: string) {
  return (await llamar("bot_mis_turnos", { p_telefono: telefono })) as (HoraLibre & { tratamiento: string; confirmado: boolean })[];
}

export async function cancelarTurno(telefono: string, t: HoraLibre): Promise<boolean> {
  return (await llamar("bot_cancelar", { p_telefono: telefono, p_fecha: t.fecha, p_hora: t.hora })) === "ok";
}

export async function reprogramarTurno(telefono: string, viejo: HoraLibre, nuevo: HoraLibre) {
  return (await llamar("bot_reprogramar", {
    p_telefono: telefono, p_fecha: viejo.fecha, p_hora: viejo.hora, p_nueva_fecha: nuevo.fecha, p_nueva_hora: nuevo.hora,
  })) as "ok" | "ocupado" | "no_existe";
}

export async function reservarTurno(vars: Vars, telefono: string): Promise<ResultadoReserva> {
  return (await llamar("bot_reservar", {
    p_fecha: texto(vars.agenda_fecha),
    p_hora: texto(vars.agenda_hora),
    p_paciente: texto(vars.nombre),
    p_telefono: telefono,
    p_tratamiento: texto(vars.motivo),
  })) as ResultadoReserva;
}
