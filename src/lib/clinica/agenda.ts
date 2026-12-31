/**
 * Horas libres de la Clínica San Fernando, con las mismas reglas que la
 * agenda de la plataforma (odonto-san-fer-pro): bloques de 30 minutos, un
 * solo consultorio para todas las doctoras y horarios especiales por fecha.
 *
 * Solo calcula: no lee ni escribe en ninguna base de datos. Un turno ocupado
 * se representa sin nombre de paciente, porque aquí no hace falta.
 */
const BLOQUE_MIN = 30;
const ZONA = "America/Asuncion";

/** Índice = día de la semana (0 = domingo). null = cerrado. */
const HORARIO: ReadonlyArray<{ ini: string; fin: string } | null> = [
  null,
  { ini: "08:00", fin: "19:00" },
  { ini: "08:00", fin: "19:00" },
  { ini: "08:00", fin: "19:00" },
  { ini: "08:00", fin: "19:00" },
  { ini: "08:00", fin: "19:00" },
  { ini: "08:00", fin: "13:00" },
];

export interface TurnoOcupado {
  /** HH:MM o HH:MM:SS */
  hora: string;
  duracionMin: number;
}

export interface ConsultaHoras {
  /** AAAA-MM-DD */
  fecha: string;
  duracionMin: number;
  ocupados: TurnoOcupado[];
  /** Horarios especiales de esa fecha (tabla horarios_extra). */
  extras?: string[];
  /** Fechas AAAA-MM-DD en que no se atiende. */
  cerrados?: string[];
  ahora?: Date;
  /** Margen mínimo entre el pedido y el turno. */
  antelacionMin?: number;
}

const aMin = (hora: string) => {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + m;
};

const aHora = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

function diaSemana(fecha: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  const d = new Date(`${fecha}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) return null;
  return d.getUTCDay();
}

/** Fecha y minuto del día en Paraguay, aunque el servidor esté en otra zona. */
export function momentoEnParaguay(instante: Date): { fecha: string; minuto: number } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONA,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(instante)
      .map((p) => [p.type, p.value]),
  );
  return {
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
    minuto: Number(partes.hour) * 60 + Number(partes.minute),
  };
}

export function horasLibres(consulta: ConsultaHoras): string[] {
  const { fecha, duracionMin, ocupados, extras = [], cerrados = [], antelacionMin = 60 } = consulta;
  const dia = diaSemana(fecha);
  if (dia === null || !(duracionMin > 0) || cerrados.includes(fecha)) return [];

  const hoy = momentoEnParaguay(consulta.ahora ?? new Date());
  if (fecha < hoy.fecha) return [];

  const bloques = new Set(extras.map(aMin));
  const horario = HORARIO[dia];
  if (horario) {
    for (let m = aMin(horario.ini); m < aMin(horario.fin); m += BLOQUE_MIN) bloques.add(m);
  }

  const libre = (ini: number) => {
    // El turno entero debe caber en horario de atención, no solo su inicio.
    for (let m = ini; m < ini + duracionMin; m += BLOQUE_MIN) {
      if (!bloques.has(m)) return false;
    }
    return !ocupados.some((o) => {
      const desde = aMin(o.hora);
      return ini < desde + o.duracionMin && desde < ini + duracionMin;
    });
  };

  return [...bloques]
    .filter((m) => fecha !== hoy.fecha || m >= hoy.minuto + antelacionMin)
    .filter(libre)
    .sort((a, b) => a - b)
    .map(aHora);
}
