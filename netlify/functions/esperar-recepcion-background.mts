/**
 * Da unos minutos a la doctora y a la secretaria para contestar. Después avisa
 * al CRM, que atiende solo si nadie respondió. Corre en segundo plano (hasta 15
 * minutos) y solo cuando hay una persona en el chat, para gastar pocos créditos.
 */
export default async function esperarRecepcion(req: Request): Promise<void> {
  const sitio = process.env.URL;
  const secreto = process.env.AUTOMATION_CRON_SECRET;
  if (!sitio || !secreto || req.headers.get("x-cron-secret") !== secreto) return;
  try {
    const { minutos, entrada } = (await req.json()) as { minutos: number; entrada: unknown };
    await new Promise((listo) => setTimeout(listo, Math.min(Math.max(Number(minutos) || 0, 0), 10) * 60_000));
    const r = await fetch(new URL("/api/clinica/atender", sitio), {
      method: "POST",
      headers: { "x-cron-secret": secreto, "Content-Type": "application/json" },
      body: JSON.stringify(entrada),
      signal: AbortSignal.timeout(50_000),
    });
    if (!r.ok) console.error(`/api/clinica/atender: HTTP ${r.status}`);
  } catch (error) {
    console.error("esperar-recepcion:", error instanceof Error ? error.message : error);
  }
}
