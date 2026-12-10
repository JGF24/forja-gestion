import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Asistente } from "@/components/asistente";
import { Tarjeta, Titulo } from "@/components/ui";
import { EQUIPO, exigirRol } from "@/lib/auth";
import { asistenteConfigurado } from "@/lib/asistente/config";
import { demoActiva } from "@/lib/demo";

export const metadata: Metadata = { title: "Asistente" };

export default async function PaginaAsistente() {
  await exigirRol(EQUIPO);
  // En la demo pública (donde cualquiera es entrenador) el asistente no existe.
  if (demoActiva()) notFound();

  return (
    <>
      <Titulo sub="Pregunta por socios, clases, ocupación y cobros. Solo consulta: no cambia nada.">Asistente</Titulo>
      {asistenteConfigurado() ? (
        <Asistente />
      ) : (
        <Tarjeta>
          <p className="font-medium">El asistente todavía no está activado.</p>
          <p className="mt-2 text-suave">
            Funciona con la API de Claude y necesita una clave. Añade <code className="text-texto">ANTHROPIC_API_KEY</code> al archivo{" "}
            <code className="text-texto">.env.local</code> y reinicia el servidor.
          </p>
        </Tarjeta>
      )}
    </>
  );
}
