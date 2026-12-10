import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ESTILO_BOTON, EtiquetaEstado, EtiquetaRol, Tarjeta, Titulo, fecha } from "@/components/ui";
import { EQUIPO, exigirRol } from "@/lib/auth";
import { listarSocios } from "@/lib/datos";
import { ESTADOS, NOMBRE_ESTADO } from "@/lib/tipos";

export const metadata: Metadata = { title: "Socios" };

const CAJA = "rounded-lg border border-borde bg-fondo px-3 py-2.5 text-texto placeholder:text-suave/60 focus:border-forja focus:outline-none";

export default async function PaginaSocios({ searchParams }: PageProps<"/panel/socios">) {
  const usuario = await exigirRol(EQUIPO);

  const filtros = await searchParams;
  const busqueda = typeof filtros.q === "string" ? filtros.q : "";
  const estado = typeof filtros.estado === "string" ? filtros.estado : "";
  const socios = await listarSocios({ busqueda, estado });

  // La descarga lleva los mismos filtros que se ven en pantalla; solo la ve el admin.
  const parametros = new URLSearchParams();
  if (busqueda) parametros.set("q", busqueda);
  if (estado) parametros.set("estado", estado);
  const enlaceCsv = `/api/socios/exportar${parametros.size ? `?${parametros}` : ""}`;

  return (
    <>
      <Titulo sub={`${socios.length} ${socios.length === 1 ? "persona" : "personas"}${busqueda || estado ? " con ese filtro" : ""}.`}>
        Socios
      </Titulo>

      <Form action="/panel/socios" className="mb-4 flex flex-wrap gap-3">
        <label className="sr-only" htmlFor="q">
          Buscar por nombre o email
        </label>
        <input id="q" name="q" type="search" defaultValue={busqueda} placeholder="Buscar por nombre o email" className={`${CAJA} min-w-0 flex-1 basis-56`} />
        <label className="sr-only" htmlFor="estado">
          Estado
        </label>
        <select id="estado" name="estado" defaultValue={estado} className={CAJA}>
          <option value="">Todos los estados</option>
          {ESTADOS.map((valor) => (
            <option key={valor} value={valor}>
              {NOMBRE_ESTADO[valor]}
            </option>
          ))}
        </select>
        <button type="submit" className={ESTILO_BOTON.principal}>
          Buscar
        </button>
        {busqueda || estado ? (
          <Link href="/panel/socios" className={ESTILO_BOTON.secundario}>
            Quitar filtro
          </Link>
        ) : null}
        {usuario.rol === "admin" ? (
          // <a> y no <Link>: es una descarga, no una página; no debe precargarse ni navegar en el cliente.
          <a href={enlaceCsv} className={ESTILO_BOTON.secundario}>
            Descargar CSV
          </a>
        ) : null}
      </Form>

      {socios.length === 0 ? (
        <Tarjeta>
          <p className="text-suave">No hay nadie que coincida con esa búsqueda.</p>
        </Tarjeta>
      ) : (
        <Tarjeta className="overflow-x-auto !p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-borde text-xs uppercase tracking-wider text-suave">
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">Nombre</th>
                <th scope="col" className="px-5 py-3 font-semibold">Plan</th>
                <th scope="col" className="px-5 py-3 font-semibold">Estado</th>
                <th scope="col" className="px-5 py-3 font-semibold">Rol</th>
                <th scope="col" className="px-5 py-3 font-semibold">Alta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {socios.map((socio) => (
                <tr key={socio.id} className="hover:bg-panel-2">
                  <td className="px-5 py-3">
                    <Link href={`/panel/socios/${socio.id}`} className="font-semibold hover:text-forja">
                      {socio.nombre || "(sin nombre)"}
                    </Link>
                    <div className="text-suave">{socio.email}</div>
                  </td>
                  <td className="px-5 py-3">{socio.plan?.nombre ?? <span className="text-suave">Sin plan</span>}</td>
                  <td className="px-5 py-3"><EtiquetaEstado estado={socio.estado} /></td>
                  <td className="px-5 py-3"><EtiquetaRol rol={socio.rol} /></td>
                  <td className="whitespace-nowrap px-5 py-3 text-suave">{fecha(socio.fecha_alta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Tarjeta>
      )}
    </>
  );
}
