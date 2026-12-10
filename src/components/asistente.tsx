"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Consumo, Desenlace, Evento } from "@/lib/asistente/eventos";
import { ESTILO_BOTON, Tarjeta } from "./ui";

/** Una pregunta y lo que ha pasado con ella. */
interface Turno {
  id: number;
  pregunta: string;
  /** Herramientas que ha ido usando Claude, para contarlo mientras se espera. */
  pasos: string[];
  respuesta?: string;
  desenlace?: Desenlace;
  consumo?: Consumo;
  error?: string;
}

const SUGERENCIAS = [
  "¿Cómo va el mes?",
  "¿Qué clases de mañana tienen plazas libres?",
  "¿Quién tiene un pago pendiente?",
  "¿Qué clase se llena más?",
];

const PASO: Record<string, string> = {
  resumen_gimnasio: "Cifras del gimnasio",
  buscar_socios: "Búsqueda de personas",
  ficha_socio: "Ficha de una persona",
  clases_proximas: "Próximas clases",
  asistentes_sesion: "Asistentes a una clase",
  cobros: "Cobros",
  planes: "Tarifas",
};

/** Lo que se enseña cuando falla algo técnico del lado del navegador (red, línea ilegible): nunca el texto del error. */
const ERROR_TECNICO = "No se ha podido hablar con el asistente. Vuelve a probar.";

/** Un error cuyo mensaje es para quien lo lee: lo ha escrito el servidor o esta pantalla. */
class ErrorMostrable extends Error {}

const NUMERO = new Intl.NumberFormat("es-ES");
const SEGUNDOS = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const DOLARES = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 3, maximumFractionDigits: 4 });

const CAJA =
  "w-full resize-none rounded-lg border border-borde bg-fondo px-3 py-2.5 text-texto placeholder:text-suave/60 focus:border-forja focus:outline-none";

export function Asistente() {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  // La conversación tal como la entiende Claude (incluye sus llamadas a herramientas).
  // Se guarda sin tocar y se reenvía entera con cada pregunta.
  const historial = useRef<unknown[]>([]);
  // La firma que el servidor dio a esa conversación. Se guarda y se devuelve con ella.
  const firma = useRef("");
  const cancelar = useRef<AbortController | null>(null);
  const contador = useRef(0);
  const final = useRef<HTMLDivElement>(null);

  useEffect(() => {
    final.current?.scrollIntoView({ block: "nearest" });
  }, [turnos]);

  // Si se sale de la pantalla a media pregunta, se cancela (y deja de costar).
  useEffect(() => () => cancelar.current?.abort(), []);

  function cambiar(id: number, cambio: (turno: Turno) => Turno) {
    setTurnos((lista) => lista.map((turno) => (turno.id === id ? cambio(turno) : turno)));
  }

  async function preguntar(pregunta: string) {
    const limpia = pregunta.trim();
    if (!limpia || enviando) return;

    const id = ++contador.current;
    const control = new AbortController();
    cancelar.current = control;
    setTurnos((lista) => [...lista, { id, pregunta: limpia, pasos: [] }]);
    setTexto("");
    setEnviando(true);

    try {
      const respuesta = await fetch("/api/asistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pregunta: limpia, historial: historial.current, firma: firma.current }),
        signal: control.signal,
      });
      if (!respuesta.ok || !respuesta.body) {
        const datos = (await respuesta.json().catch(() => null)) as { error?: string } | null;
        throw new ErrorMostrable(datos?.error ?? "El asistente no está disponible ahora mismo.");
      }

      // El servidor manda una línea de JSON por evento. Se van leyendo según llegan.
      const lector = respuesta.body.getReader();
      const decodificador = new TextDecoder();
      let pendiente = "";
      let terminado = false;
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        pendiente += decodificador.decode(value, { stream: true });
        const lineas = pendiente.split("\n");
        pendiente = lineas.pop() ?? "";
        for (const linea of lineas) {
          if (!linea.trim()) continue;
          let evento: Evento;
          try {
            evento = JSON.parse(linea) as Evento;
          } catch {
            throw new Error("Línea ilegible");
          }
          if (evento.tipo === "paso") {
            cambiar(id, (turno) => ({ ...turno, pasos: [...turno.pasos, evento.herramienta] }));
          } else if (evento.tipo === "fin") {
            terminado = true;
            historial.current = evento.historial;
            firma.current = evento.firma;
            cambiar(id, (turno) => ({ ...turno, respuesta: evento.texto, desenlace: evento.desenlace, consumo: evento.consumo }));
          } else {
            terminado = true;
            cambiar(id, (turno) => ({ ...turno, error: evento.mensaje }));
          }
        }
      }
      if (!terminado) throw new ErrorMostrable("Se ha cortado la conexión antes de recibir la respuesta. Vuelve a probar.");
    } catch (error) {
      if (control.signal.aborted) return;
      // Los mensajes del servidor se enseñan tal cual; los fallos técnicos (red, JSON roto), con un texto fijo.
      const mensaje = error instanceof ErrorMostrable && error.message ? error.message : ERROR_TECNICO;
      cambiar(id, (turno) => ({ ...turno, error: mensaje }));
    } finally {
      if (cancelar.current === control) {
        cancelar.current = null;
        setEnviando(false);
      }
    }
  }

  function nueva() {
    cancelar.current?.abort();
    cancelar.current = null;
    historial.current = [];
    firma.current = "";
    setTurnos([]);
    setEnviando(false);
  }

  function alEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void preguntar(texto);
  }

  function alPulsar(evento: KeyboardEvent<HTMLTextAreaElement>) {
    if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void preguntar(texto);
    }
  }

  return (
    <Tarjeta className="flex min-w-0 flex-col gap-5">
      {turnos.length === 0 ? (
        <div>
          <p className="text-suave">Pregunta lo que necesites saber del gimnasio. Por ejemplo:</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {SUGERENCIAS.map((sugerencia) => (
              <li key={sugerencia}>
                <button
                  type="button"
                  onClick={() => void preguntar(sugerencia)}
                  className="rounded-full border border-borde px-3.5 py-1.5 text-sm hover:border-forja"
                >
                  {sugerencia}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ol className="flex flex-col gap-6" aria-live="polite">
          {turnos.map((turno) => (
            <li key={turno.id} className="flex min-w-0 flex-col gap-3">
              <p className="max-w-[85%] self-end whitespace-pre-wrap wrap-anywhere rounded-2xl rounded-br-sm bg-panel-2 px-4 py-2.5">{turno.pregunta}</p>
              <Contestacion turno={turno} />
            </li>
          ))}
        </ol>
      )}
      <div ref={final} />

      <form onSubmit={alEnviar} className="flex flex-col gap-3 border-t border-borde pt-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="pregunta" className="mb-1.5 block text-sm font-medium">
            Tu pregunta
          </label>
          <textarea
            id="pregunta"
            name="pregunta"
            rows={2}
            maxLength={2000}
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            onKeyDown={alPulsar}
            placeholder="Escribe aquí y pulsa Intro"
            className={CAJA}
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={enviando || !texto.trim()} className={ESTILO_BOTON.principal}>
            {enviando ? "Consultando…" : "Preguntar"}
          </button>
          {turnos.length > 0 ? (
            <button type="button" onClick={nueva} className={ESTILO_BOTON.secundario}>
              Nueva conversación
            </button>
          ) : null}
        </div>
      </form>
    </Tarjeta>
  );
}

function Contestacion({ turno }: { turno: Turno }) {
  if (turno.error) {
    return (
      <p role="alert" className="rounded-lg border border-mal/40 bg-mal/10 px-4 py-2.5 text-sm text-mal">
        {turno.error}
      </p>
    );
  }

  const pasos = turno.pasos.map((paso) => PASO[paso] ?? paso);

  if (turno.respuesta === undefined) {
    return (
      <div className="text-sm text-suave">
        <p className="flex items-center gap-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-forja" aria-hidden="true" />
          {pasos.length === 0 ? "Pensando…" : `Consultando: ${pasos[pasos.length - 1]}…`}
        </p>
      </div>
    );
  }

  const aviso = turno.desenlace && turno.desenlace !== "respuesta";
  return (
    <div className="flex flex-col gap-2">
      <p className={`whitespace-pre-wrap wrap-anywhere leading-relaxed ${aviso ? "text-aviso" : ""}`}>{turno.respuesta}</p>
      {pasos.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Datos consultados">
          {agrupar(pasos).map((grupo, i) => (
            <li key={i} className="rounded-full bg-panel-2 px-2.5 py-0.5 text-xs text-suave">
              {grupo.nombre}
              {grupo.veces > 1 ? ` ×${grupo.veces}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {turno.consumo ? <LineaConsumo consumo={turno.consumo} /> : null}
    </div>
  );
}

/** Junta las consultas repetidas seguidas: «Tarifas ×3» en vez de tres etiquetas iguales. */
function agrupar(pasos: string[]): { nombre: string; veces: number }[] {
  const grupos: { nombre: string; veces: number }[] = [];
  for (const paso of pasos) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo?.nombre === paso) ultimo.veces += 1;
    else grupos.push({ nombre: paso, veces: 1 });
  }
  return grupos;
}

/** Lo que ha costado la pregunta. En un producto real no se enseñaría; aquí sirve para aprender a leerlo. */
function LineaConsumo({ consumo }: { consumo: Consumo }) {
  const entrada = consumo.entrada + consumo.cache_leida + consumo.cache_escrita;
  return (
    <p className="text-xs text-suave/80">
      {consumo.vueltas} {consumo.vueltas === 1 ? "llamada" : "llamadas"} a Claude · {NUMERO.format(entrada)} tokens de entrada (
      {NUMERO.format(consumo.cache_leida)} de caché) · {NUMERO.format(consumo.salida)} de salida · {SEGUNDOS.format(consumo.ms / 1000)} s · ≈{" "}
      {DOLARES.format(consumo.coste)} $
      {consumo.respaldo ? " · respondió el modelo de respaldo" : ""}
    </p>
  );
}
