/**
 * Llama a las tareas periódicas del CRM: esperas de las automatizaciones y
 * cierre de menús abandonados. Cada 15 minutos, para gastar pocos créditos.
 */
export default async function tareasProgramadas(): Promise<void> {
  const sitio = process.env.URL;
  const secreto = process.env.AUTOMATION_CRON_SECRET;
  if (!sitio || !secreto) {
    console.error("Falta URL o AUTOMATION_CRON_SECRET");
    return;
  }

  await Promise.all(
    ["/api/automations/cron", "/api/flows/cron"].map(async (ruta) => {
      try {
        const r = await fetch(new URL(ruta, sitio), {
          headers: { "x-cron-secret": secreto },
          signal: AbortSignal.timeout(25_000),
        });
        if (!r.ok) console.error(`${ruta}: HTTP ${r.status}`);
      } catch (error) {
        console.error(`${ruta}:`, error instanceof Error ? error.message : error);
      }
    }),
  );
}

export const config = { schedule: "*/15 * * * *" };
