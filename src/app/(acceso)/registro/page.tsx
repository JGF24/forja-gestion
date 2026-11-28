import type { Metadata } from "next";
import Link from "next/link";
import { FormularioRegistro } from "@/components/formularios-acceso";
import { Tarjeta } from "@/components/ui";
import { demoActiva } from "@/lib/demo";

export const metadata: Metadata = { title: "Crear cuenta" };

export default function PaginaRegistro() {
  return (
    <Tarjeta>
      <h1 className="mb-5 font-titulo text-3xl font-bold uppercase tracking-wide">Crear cuenta</h1>
      {demoActiva() ? (
        <p role="note" className="mb-4 rounded-lg border border-borde bg-panel-2 px-3 py-2.5 text-sm text-suave">
          Esto es una demostración. Para probarla no hace falta registrarse:{" "}
          <Link href="/login#demo" className="font-semibold text-forja hover:underline">
            entra con una cuenta de demostración
          </Link>
          .
        </p>
      ) : null}
      <FormularioRegistro />
      <p className="mt-6 text-sm text-suave">
        ¿Ya tienes cuenta?{" "}
        <Link href="/login" className="font-semibold text-forja hover:underline">
          Entra aquí
        </Link>
      </p>
    </Tarjeta>
  );
}
