import { describe, expect, it } from "vitest";
import { matchesKeywordTrigger } from "@/lib/flows/engine";
import { validateFlowForActivation } from "@/lib/flows/validate";
import { MENU_CLINICA } from "./menu";

const nodos = MENU_CLINICA.nodes.map((n) => ({ ...n, config: n.config as unknown as Record<string, unknown> }));

describe("menú de la clínica", () => {
  it("cumple los límites de WhatsApp y no tiene pasos sueltos", () => {
    const flujo = { ...MENU_CLINICA, trigger_config: { ...MENU_CLINICA.trigger_config } };
    expect(validateFlowForActivation(flujo, nodos)).toEqual([]);
  });
  it("se abre con los saludos y pedidos habituales", () => {
    for (const m of ["Hola", "Buenos días", "Buen dia!", "Quiero un TURNO", "tengo una urgencia", "Menú"]) {
      expect(matchesKeywordTrigger(m, MENU_CLINICA.trigger_config), m).toBe(true);
    }
    expect(matchesKeywordTrigger("gracias", MENU_CLINICA.trigger_config)).toBe(false);
  });
  it("pide los datos y avisa que falta confirmar antes de pasar a recepción", () => {
    const camino: string[] = [];
    let clave = "turno_nombre";
    for (let i = 0; i < 10; i++) {
      camino.push(clave);
      const n = nodos.find((x) => x.node_key === clave)!;
      if (n.node_type === "handoff") break;
      clave = n.config.next_node_key as string;
    }
    expect(camino).toEqual(["turno_nombre", "turno_motivo", "turno_fecha", "turno_aviso", "turno_fin"]);
    expect(nodos.find((x) => x.node_key === "turno_aviso")!.config.text).toContain("no está confirmado");
  });
});
