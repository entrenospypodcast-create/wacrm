import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { atenderPorReglas, type Entrada } from "@/lib/clinica/recepcion-crm";

/** Fin de la espera: la llama `esperar-recepcion-background` con el secreto de las tareas. */
export async function POST(request: Request) {
  const esperado = Buffer.from(process.env.AUTOMATION_CRON_SECRET ?? "");
  const dado = Buffer.from(request.headers.get("x-cron-secret") ?? "");
  if (!esperado.length || esperado.length !== dado.length || !timingSafeEqual(esperado, dado)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const e = (await request.json().catch(() => null)) as Partial<Entrada> | null;
  const campos = [e?.accountId, e?.contactId, e?.conversationId, e?.metaMessageId, e?.tipo, e?.texto];
  if (!campos.every((c) => typeof c === "string")) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const r = await atenderPorReglas({ ...(e as Entrada), vencida: true });
  return NextResponse.json({ outcome: r?.outcome ?? "off" });
}
