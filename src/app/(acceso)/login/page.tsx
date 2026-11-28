import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AvisoDeEnlace, EntradaDemo, FormularioLogin } from "@/components/formularios-acceso";
import { Tarjeta } from "@/components/ui";
import { demoActiva } from "@/lib/demo";

export const metadata: Metadata = { title: "Entrar" };

export default function PaginaLogin() {
  return (
    <Tarjeta>
      <h1 className="mb-5 font-titulo text-3xl font-bold uppercase tracking-wide">Entrar</h1>
      <div className="space-y-4">
        <Suspense fallback={null}>
          <AvisoDeEnlace />
        </Suspense>
        {demoActiva() ? <EntradaDemo /> : null}
        <FormularioLogin />
      </div>
      <p className="mt-6 text-sm text-suave">
        ¿Aún no tienes cuenta?{" "}
        <Link href="/registro" className="font-semibold text-forja hover:underline">
          Hazte socio
        </Link>
      </p>
    </Tarjeta>
  );
}
