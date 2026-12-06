import Link from "next/link";
import { ESTILO_BOTON, Marca, Tarjeta, euros } from "@/components/ui";
import { planesDePortada } from "@/lib/datos";
import { demoActiva } from "@/lib/demo";
import { supabaseConfigurado } from "@/lib/supabase/config";

export default async function Portada() {
  const planes = await planesDePortada();
  const demo = demoActiva();

  return (
    <>
      <header className="border-b border-borde">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
          <Marca />
          <nav className="flex items-center gap-2">
            <Link href="/login" className={ESTILO_BOTON.secundario}>
              Entrar
            </Link>
            <Link href="/registro" className={ESTILO_BOTON.principal}>
              Hazte socio
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-14 sm:py-20">
        {!supabaseConfigurado() ? (
          <p role="alert" className="mb-8 rounded-lg border border-aviso/40 bg-aviso/10 px-4 py-3 text-sm text-aviso">
            Falta conectar la base de datos: copia <code>.env.example</code> como <code>.env.local</code> y rellénalo (pasos en el README).
          </p>
        ) : null}

        <p className="text-sm font-semibold uppercase tracking-widest text-forja">Área de socios</p>
        <h1 className="mt-3 font-titulo text-5xl font-bold uppercase leading-none tracking-wide sm:text-7xl">
          Tu gimnasio, <span className="text-forja">a un clic</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-suave">
          Reserva tus clases, paga tu cuota y ten tus datos al día desde el móvil. El equipo del gimnasio lleva desde aquí los socios, los asistentes y las estadísticas.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          {demo ? (
            <Link href="/login#demo" className={ESTILO_BOTON.principal}>
              Probar la demostración
            </Link>
          ) : null}
          <Link href="/registro" className={demo ? ESTILO_BOTON.secundario : ESTILO_BOTON.principal}>
            Crear mi cuenta
          </Link>
          <Link href="/login" className={ESTILO_BOTON.secundario}>
            Ya tengo cuenta
          </Link>
        </div>
        {demo ? <p className="mt-3 text-sm text-suave">La demostración se abre sin registro, como socio o como entrenador.</p> : null}

        <section aria-labelledby="planes" className="mt-16">
          <h2 id="planes" className="font-titulo text-3xl font-bold uppercase tracking-wide">
            Planes
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {planes.map((plan) => (
              <Tarjeta key={plan.id}>
                <h3 className="font-titulo text-2xl font-bold uppercase">{plan.nombre}</h3>
                <p className="mt-2 text-3xl font-bold text-forja">
                  {euros(plan.precio_mensual)}
                  <span className="text-base font-normal text-suave"> /mes</span>
                </p>
                <p className="mt-3 text-suave">{plan.descripcion}</p>
              </Tarjeta>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-borde py-6 text-center text-sm text-suave">
        Forja Gym es un gimnasio ficticio. Proyecto de demostración.
      </footer>
    </>
  );
}
