import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { NOMBRE_ESTADO, NOMBRE_ROL, type Estado, type Rol } from "@/lib/tipos";

export function Marca({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="font-titulo text-xl font-bold tracking-wide">
      FORJA<span className="text-forja">GYM</span>
    </Link>
  );
}

const BOTON =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60";
export const ESTILO_BOTON = {
  principal: `${BOTON} bg-forja text-white hover:bg-forja-osc`,
  secundario: `${BOTON} border border-borde text-texto hover:border-forja`,
};

export function Tarjeta({ className = "", ...props }: ComponentProps<"div">) {
  return <div className={`rounded-2xl border border-borde bg-panel p-5 sm:p-6 ${className}`} {...props} />;
}

export function Titulo({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="font-titulo text-3xl font-bold uppercase tracking-wide sm:text-4xl">{children}</h1>
      {sub ? <p className="mt-1 text-suave">{sub}</p> : null}
    </header>
  );
}

const COLOR_ESTADO: Record<Estado, string> = {
  activo: "bg-bien/15 text-bien",
  pausado: "bg-aviso/15 text-aviso",
  baja: "bg-mal/15 text-mal",
};

export function EtiquetaEstado({ estado }: { estado: Estado }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${COLOR_ESTADO[estado]}`}>
      {NOMBRE_ESTADO[estado]}
    </span>
  );
}

export function EtiquetaRol({ rol }: { rol: Rol }) {
  const color = rol === "admin" ? "bg-forja/15 text-forja" : rol === "entrenador" ? "bg-sky-400/15 text-sky-300" : "bg-panel-2 text-suave";
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${color}`}>{NOMBRE_ROL[rol]}</span>;
}

export function Esqueleto({ lineas = 3 }: { lineas?: number }) {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      {Array.from({ length: lineas }, (_, i) => (
        <div key={i} className="h-4 rounded bg-panel-2" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  );
}

const FECHA = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" });
export function fecha(iso: string) {
  return FECHA.format(new Date(iso));
}

const EUROS = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
export function euros(cantidad: number) {
  return EUROS.format(cantidad);
}

const HORA = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
export function hora(iso: string) {
  return HORA.format(new Date(iso));
}

const DIA = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });
/** Por ejemplo «Lunes, 30 de noviembre». */
export function dia(iso: string) {
  const texto = DIA.format(new Date(iso));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
