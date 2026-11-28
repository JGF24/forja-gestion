"use client";

import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { EstadoFormulario } from "@/lib/tipos";
import { ESTILO_BOTON } from "./ui";

const CAJA =
  "w-full rounded-lg border bg-fondo px-3 py-2.5 text-texto placeholder:text-suave/60 focus:border-forja focus:outline-none";

type PropsCampo = ComponentProps<"input"> & { etiqueta: string; name: string; error?: string; ayuda?: string };

export function Campo({ etiqueta, error, ayuda, name, ...props }: PropsCampo) {
  const idAyuda = `${name}-ayuda`;
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">
        {etiqueta}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idAyuda : undefined}
        className={`${CAJA} ${error ? "border-mal" : "border-borde"}`}
        {...props}
      />
      {error || ayuda ? (
        <p id={idAyuda} className={`mt-1.5 text-sm ${error ? "text-mal" : "text-suave"}`}>
          {error ?? ayuda}
        </p>
      ) : null}
    </div>
  );
}

type PropsSelector = ComponentProps<"select"> & { etiqueta: string; name: string; error?: string; children: ReactNode };

export function Selector({ etiqueta, error, name, children, ...props }: PropsSelector) {
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">
        {etiqueta}
      </label>
      <select id={name} name={name} className={`${CAJA} ${error ? "border-mal" : "border-borde"}`} {...props}>
        {children}
      </select>
      {error ? <p className="mt-1.5 text-sm text-mal">{error}</p> : null}
    </div>
  );
}

/** Botón de enviar: se desactiva y cambia el texto mientras el servidor responde. */
export function BotonEnviar({ children, enviando = "Un momento…" }: { children: ReactNode; enviando?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${ESTILO_BOTON.principal} w-full sm:w-auto`}>
      {pending ? enviando : children}
    </button>
  );
}

/** Mensaje general del formulario: verde si salió bien, rojo si no. */
export function Aviso({ estado }: { estado: EstadoFormulario }) {
  if (!estado.mensaje) return null;
  return (
    <p
      role={estado.ok ? "status" : "alert"}
      className={`rounded-lg border px-3 py-2.5 text-sm ${
        estado.ok ? "border-bien/40 bg-bien/10 text-bien" : "border-mal/40 bg-mal/10 text-mal"
      }`}
    >
      {estado.mensaje}
    </p>
  );
}
