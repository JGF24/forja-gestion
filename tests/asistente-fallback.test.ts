import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { conversar, esquemaPeticion, mensajeDeUsuario, turnoParaReenviar, type Peticion, type Respuesta } from "../src/lib/asistente/agente";

// El bloque `fallback` (cambio al modelo de respaldo): qué se guarda y se reenvía de un
// turno, y que el bucle solo ejecuta las herramientas que quedan.

const ida = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const fb = (n = 1) => ({ type: "fallback", from: { model: `a${n}` }, to: { model: `b${n}` }, trigger: { type: "refusal" } });
const th = (n = 1) => ({ type: "thinking", thinking: `pienso ${n}`, signature: `firma${n}` });
const rth = { type: "redacted_thinking", data: "xyz" };
const tx = (text: string) => ({ type: "text", text, citations: null });
const tu = (id: string) => ({ type: "tool_use", id, name: "planes", input: {} });
const conector = { type: "connector_text", text: "conector" };
const stu = (id: string) => ({ type: "server_tool_use", id, name: "web_search", input: {} });
const resultadoServidor = (id: string) => ({ type: "web_search_tool_result", tool_use_id: id, content: [] });

describe("turnoParaReenviar", () => {
  it("sin fallback: copia idéntica (otro array, mismos bloques)", () => {
    const turno = [th(), tx("hola"), tu("A"), conector];
    const r = turnoParaReenviar(turno);
    expect(r).toEqual(turno);
    expect(r).not.toBe(turno);
  });

  it("turno vacío: vacío", () => {
    expect(turnoParaReenviar([])).toEqual([]);
  });

  it("[fallback, text]: se queda igual", () => {
    const turno = [fb(), tx("Aquí tienes.")];
    expect(turnoParaReenviar(turno)).toEqual(turno);
  });

  it("[fallback, tool_use]: se queda igual (lo posterior se guarda)", () => {
    const turno = [fb(), tu("A")];
    expect(turnoParaReenviar(turno)).toEqual(turno);
  });

  it("[thinking, tool_use A, fallback, thinking, tool_use B] da [fallback, thinking, tool_use B]", () => {
    const f = fb();
    const t2 = th(2);
    const b = tu("B");
    expect(turnoParaReenviar([th(1), tu("A"), f, t2, b])).toEqual([f, t2, b]);
  });

  it("quita redacted_thinking y connector_text anteriores al fallback", () => {
    const f = fb();
    expect(turnoParaReenviar([rth, conector, f, tx("ok")])).toEqual([f, tx("ok")]);
  });

  it("no quita lo que viene después del fallback (thinking, redacted_thinking, connector_text, tool_use)", () => {
    const turno = [fb(), th(2), rth, conector, tu("B")];
    expect(turnoParaReenviar(turno)).toEqual(turno);
  });

  it("el text anterior al fallback se conserva, en su sitio", () => {
    const f = fb();
    expect(turnoParaReenviar([th(1), tx("Miro los planes."), tu("A"), f, tx("Hecho.")])).toEqual([tx("Miro los planes."), f, tx("Hecho.")]);
  });

  it("dos bloques fallback: manda el último; lo que hay entre ambos se trata como anterior", () => {
    const f1 = fb(1);
    const f2 = fb(2);
    const r = turnoParaReenviar([th(1), tu("A"), f1, th(2), tu("B"), tx("entre"), f2, th(3), tu("C")]);
    expect(r).toEqual([f1, tx("entre"), f2, th(3), tu("C")]);
  });

  it("server_tool_use anterior al fallback: se guarda si tiene su resultado en el turno", () => {
    const f = fb();
    const turno = [stu("srv1"), resultadoServidor("srv1"), f, tx("ok")];
    expect(turnoParaReenviar(turno)).toEqual(turno);
  });

  it("server_tool_use anterior al fallback: se quita si no tiene su resultado", () => {
    const f = fb();
    expect(turnoParaReenviar([stu("srv1"), f, tx("ok")])).toEqual([f, tx("ok")]);
    // Un resultado de OTRO id no lo salva.
    expect(turnoParaReenviar([stu("srv1"), resultadoServidor("srv2"), f])).toEqual([resultadoServidor("srv2"), f]);
  });

  it("server_tool_use posterior al fallback sin resultado: se queda (solo se limpia lo anterior)", () => {
    const turno = [fb(), stu("srv1")];
    expect(turnoParaReenviar(turno)).toEqual(turno);
  });

  it("no muta el array de entrada ni sus bloques", () => {
    const turno = [th(1), tu("A"), fb(), th(2), tu("B")];
    const copia = ida(turno);
    const r = turnoParaReenviar(turno);
    expect(r).not.toBe(turno);
    expect(turno).toEqual(copia);
    expect(turno).toHaveLength(5);
    // Los bloques que se conservan son los mismos objetos (no se reconstruyen: la API comprueba las firmas).
    expect(r[1]).toBe(turno[3]);
  });
});

// ---------------------------------------------------------------------------
// conversar con un turno con fallback
// ---------------------------------------------------------------------------

const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const respuesta = (content: unknown[], stop_reason: string): Respuesta =>
  ({ id: "msg_01", type: "message", role: "assistant", model: "claude-opus-5", content, stop_reason, usage }) as unknown as Respuesta;

describe("conversar con un turno con fallback", () => {
  const pensarA: Anthropic.Beta.BetaThinkingBlock = { type: "thinking", thinking: "Necesito los planes.", signature: "EqQBfirmaA==" };
  const llamadaA: Anthropic.Beta.BetaToolUseBlock = { type: "tool_use", id: "toolu_A", name: "planes", input: {}, caller: { type: "direct" } };
  const pensarB: Anthropic.Beta.BetaThinkingBlock = { type: "thinking", thinking: "Mejor miro las clases.", signature: "EqQBfirmaB==" };
  const llamadaB: Anthropic.Beta.BetaToolUseBlock = { type: "tool_use", id: "toolu_B", name: "clases_proximas", input: { dias: 3 }, caller: { type: "direct" } };
  const bloqueFallback = fb();
  const textoFinal: Anthropic.Beta.BetaTextBlock = { type: "text", text: "Hay dos clases.", citations: null };

  async function correr() {
    const respuestas = [
      respuesta([pensarA, llamadaA, bloqueFallback, pensarB, llamadaB], "tool_use"),
      respuesta([textoFinal], "end_turn"),
    ];
    let n = 0;
    const peticiones: Peticion[] = [];
    // Se guarda una copia de lo que se mandó en cada vuelta (el bucle sigue añadiendo al mismo array).
    const crear = vi.fn(async (p: Peticion) => {
      peticiones.push({ ...p, messages: ida(p.messages) });
      return respuestas[n++];
    });
    const ejecutar = vi.fn<(nombre: string, entrada: unknown) => Promise<{ contenido: string; error: boolean }>>(async () => ({ contenido: '{"clases":[]}', error: false }));
    const resultado = await conversar({ crear, ejecutar, mensajes: [mensajeDeUsuario("¿Qué clases hay?")] });
    return { resultado, crear, ejecutar, peticiones };
  }

  it("la herramienta A no se ejecuta y la B sí", async () => {
    const { ejecutar, resultado } = await correr();
    expect(ejecutar).toHaveBeenCalledTimes(1);
    expect(ejecutar).toHaveBeenCalledWith("clases_proximas", { dias: 3 });
    expect(resultado.herramientas).toEqual(["clases_proximas"]);
  });

  it("la segunda llamada recibe el turno sin A y con un único tool_result, el de B", async () => {
    const { peticiones, crear } = await correr();
    expect(crear).toHaveBeenCalledTimes(2);
    const mensajes = peticiones[1].messages;
    expect(mensajes).toHaveLength(3);
    expect(mensajes[1]).toEqual({ role: "assistant", content: [bloqueFallback, pensarB, llamadaB] });
    expect(mensajes[2]).toEqual({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_B", content: '{"clases":[]}' }],
    });
    expect(JSON.stringify(mensajes)).not.toContain("toolu_A");
    expect(JSON.stringify(mensajes)).not.toContain("Necesito los planes.");
  });

  it("marca que respondió el modelo de respaldo y acaba con respuesta", async () => {
    const { resultado } = await correr();
    expect(resultado.desenlace).toBe("respuesta");
    expect(resultado.respaldo).toBe(true);
    expect(resultado.texto).toBe("Hay dos clases.");
  });

  it("el historial final pasa esquemaPeticion tras una ida y vuelta por JSON", async () => {
    const { resultado } = await correr();
    expect(resultado.mensajes).toHaveLength(4);
    const cuerpo = ida({ pregunta: "¿Y mañana?", historial: resultado.mensajes, firma: "x" });
    const leida = esquemaPeticion.safeParse(cuerpo);
    expect(leida.success, leida.success ? "" : JSON.stringify(leida.error.issues)).toBe(true);
    // Sin la llamada A en ningún sitio: un tool_use sin tool_result habría roto la conversación.
    expect(JSON.stringify(resultado.mensajes)).not.toContain("toolu_A");
  });

  it("si todas las llamadas eran anteriores al fallback, no ejecuta nada y responde con el texto", async () => {
    const respuestas = [respuesta([pensarA, llamadaA, bloqueFallback, textoFinal], "end_turn")];
    const ejecutar = vi.fn(async () => ({ contenido: "{}", error: false }));
    const r = await conversar({ crear: vi.fn(async () => respuestas[0]), ejecutar, mensajes: [mensajeDeUsuario("hola")] });
    expect(ejecutar).not.toHaveBeenCalled();
    expect(r.desenlace).toBe("respuesta");
    expect(r.texto).toBe("Hay dos clases.");
    expect(r.mensajes[1]).toEqual({ role: "assistant", content: [bloqueFallback, textoFinal] });
  });
});
