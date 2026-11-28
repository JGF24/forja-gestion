"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { abrirPortal, suscribirse } from "@/app/acciones/pagos";
import type { EstadoFormulario } from "@/lib/tipos";
import { ESTILO_BOTON } from "./ui";

const INICIAL: EstadoFormulario = {};

function Boton({ texto, estilo }: { texto: string; estilo: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${estilo} w-full`}>
      {pending ? "Abriendo el pago seguro…" : texto}
    </button>
  );
}

function ErrorDePago({ estado }: { estado: EstadoFormulario }) {
  if (!estado.mensaje) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-mal">
      {estado.mensaje}
    </p>
  );
}

/** Lleva a la página de pago de Stripe para suscribirse a un plan. */
export function BotonSuscribirse({ planId, destacado }: { planId: number; destacado: boolean }) {
  const [estado, accion] = useActionState(suscribirse, INICIAL);
  return (
    <form action={accion}>
      <input type="hidden" name="plan" value={planId} />
      <Boton texto="Suscribirme" estilo={destacado ? ESTILO_BOTON.principal : ESTILO_BOTON.secundario} />
      <ErrorDePago estado={estado} />
    </form>
  );
}

/** Lleva al portal de Stripe: cambiar de plan, de tarjeta o cancelar. */
export function BotonPortal() {
  const [estado, accion] = useActionState(abrirPortal, INICIAL);
  return (
    <form action={accion} className="sm:max-w-xs">
      <Boton texto="Gestionar suscripción" estilo={ESTILO_BOTON.secundario} />
      <ErrorDePago estado={estado} />
    </form>
  );
}
