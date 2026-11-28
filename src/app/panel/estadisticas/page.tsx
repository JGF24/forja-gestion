import type { Metadata } from "next";
import { Barras, Columnas, Dato, Grafico, Medidores, SERIE } from "@/components/graficos";
import { Tarjeta, Titulo, dia, euros, hora } from "@/components/ui";
import { EQUIPO, exigirRol } from "@/lib/auth";
import { obtenerEstadisticas } from "@/lib/datos";
import { NOMBRE_ORIGEN } from "@/lib/tipos";

export const metadata: Metadata = { title: "Estadísticas" };

// Las fechas llegan como «2026-11» o «2026-11-28»: se leen como día de calendario, sin cambios de hora.
const MES_CORTO = new Intl.DateTimeFormat("es-ES", { month: "short", timeZone: "UTC" });
const MES_LARGO = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
const DIA_LARGO = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export default async function PaginaEstadisticas() {
  await exigirRol(EQUIPO);
  const datos = await obtenerEstadisticas();

  if (!datos) {
    return (
      <>
        <Titulo>Estadísticas</Titulo>
        <Tarjeta>
          <p className="text-suave">No se han podido cargar las estadísticas. Recarga la página en un momento.</p>
        </Tarjeta>
      </>
    );
  }

  const plazas = datos.ocupacion.reduce((suma, clase) => suma + clase.plazas, 0);
  const ocupadas = datos.ocupacion.reduce((suma, clase) => suma + clase.ocupadas, 0);
  const porBot = datos.plazas_dia.reduce((suma, d) => suma + d.bot, 0);
  const enTotal = datos.plazas_dia.reduce((suma, d) => suma + d.bot + d.web, 0);

  const altas = datos.altas.map(({ mes, altas }) => {
    const fecha = new Date(`${mes}-01T00:00:00Z`);
    return { etiqueta: MES_CORTO.format(fecha).replace(".", ""), nombre: mayuscula(MES_LARGO.format(fecha)), valores: [altas] };
  });
  const porDia = datos.plazas_dia.map(({ dia, web, bot }) => {
    const fecha = new Date(`${dia}T00:00:00Z`);
    return { etiqueta: String(fecha.getUTCDate()), nombre: mayuscula(DIA_LARGO.format(fecha)), valores: [web, bot] };
  });

  return (
    <>
      <Titulo sub="Cómo va el gimnasio: socios, clases y lo que llega por WhatsApp.">Estadísticas</Titulo>

      <section aria-label="Cifras principales" className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Dato etiqueta="Socios activos" valor={String(datos.socios.activos)} nota={`${datos.socios.pausados} en pausa · ${datos.socios.bajas} de baja`} />
        <Dato etiqueta="Ingresos previstos al mes" valor={euros(datos.ingresos_previstos)} nota={`Cobrado con Stripe este mes: ${euros(datos.cobrado_mes)}`} />
        <Dato
          etiqueta="Ocupación de las clases"
          valor={plazas > 0 ? `${Math.round((ocupadas / plazas) * 100)} %` : "—"}
          nota={plazas > 0 ? `${ocupadas} de ${plazas} plazas en 30 días` : "Aún no se ha dado ninguna clase"}
        />
        <Dato
          etiqueta="Clases de prueba este mes"
          valor={String(datos.pruebas_mes)}
          nota={enTotal > 0 ? `Por el bot: ${Math.round((porBot / enTotal) * 100)} % de las plazas en 14 días` : "Reservadas por el bot"}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Grafico
          titulo="Altas de socios"
          sub="Socios nuevos cada mes, en los últimos 6 meses."
          tabla={{ columnas: ["Mes", "Altas"], filas: altas.map((mes) => [mes.nombre, mes.valores[0]]) }}
          vacio={altas.every((mes) => mes.valores[0] === 0) && "Todavía no hay altas en estos meses."}
        >
          <Columnas datos={altas} series={[{ nombre: "altas", color: SERIE.una.color }]} unidad="altas" />
        </Grafico>

        <Grafico
          titulo="Socios por plan"
          sub="Socios activos en cada plan, de más a menos."
          tabla={{ columnas: ["Plan", "Socios"], filas: datos.por_plan.map((plan) => [plan.plan, plan.socios]) }}
          vacio={datos.por_plan.length === 0 && "Todavía no hay socios activos."}
        >
          <Barras datos={datos.por_plan.map((plan) => ({ nombre: plan.plan, valor: plan.socios }))} unidad="socios" />
        </Grafico>

        <Grafico
          titulo="Plazas reservadas por día"
          sub="Clases de los últimos 14 días, según por dónde se reservó."
          leyenda={[SERIE.web, SERIE.bot]}
          tabla={{ columnas: ["Día", SERIE.web.nombre, SERIE.bot.nombre, "Total"], filas: porDia.map((d) => [d.nombre, d.valores[0], d.valores[1], d.valores[0] + d.valores[1]]) }}
          vacio={enTotal === 0 && "No hay reservas en las clases de estos días."}
        >
          <Columnas datos={porDia} series={[SERIE.web, SERIE.bot]} unidad="plazas" />
        </Grafico>

        <Grafico
          titulo="Ocupación por clase"
          sub="Plazas reservadas sobre las disponibles, en los últimos 30 días."
          tabla={{
            columnas: ["Clase", "Sesiones", "Reservadas", "Plazas", "Ocupación"],
            filas: datos.ocupacion.map((c) => [c.clase, c.sesiones, c.ocupadas, c.plazas, `${Math.round((c.ocupadas / c.plazas) * 100)} %`]),
          }}
          vacio={datos.ocupacion.length === 0 && "Aún no se ha dado ninguna clase."}
        >
          <Medidores
            datos={datos.ocupacion.map((c) => ({
              nombre: c.clase,
              valor: c.ocupadas,
              tope: c.plazas,
              detalle: `${c.ocupadas} de ${c.plazas} plazas en ${c.sesiones} ${c.sesiones === 1 ? "clase" : "clases"}`,
            }))}
          />
        </Grafico>
      </div>

      <Tarjeta className="mt-4">
        <h2 className="font-semibold">Clases de prueba recientes</h2>
        <p className="mt-0.5 text-sm text-suave">Personas que aún no son socias y han reservado por el bot. Son las que conviene llamar.</p>
        {datos.pruebas_recientes.length === 0 ? (
          <p className="mt-4 text-sm text-suave">Todavía no ha reservado nadie por el bot.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-borde text-xs uppercase tracking-wider text-suave">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-semibold">Nombre</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Contacto</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Clase</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Canal</th>
                  <th scope="col" className="py-2 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {datos.pruebas_recientes.map((prueba) => (
                  <tr key={prueba.id}>
                    <td className="py-2.5 pr-4 font-semibold">{prueba.nombre}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-suave">{prueba.origen === "whatsapp" ? `+${prueba.contacto}` : "—"}</td>
                    <td className="py-2.5 pr-4">
                      {prueba.clase}
                      <span className="block text-suave">
                        {dia(prueba.empieza)}, {hora(prueba.empieza)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-suave">{NOMBRE_ORIGEN[prueba.origen]}</td>
                    <td className="py-2.5">
                      {prueba.estado === "cancelada" ? (
                        <span className="text-suave">Cancelada</span>
                      ) : prueba.pasada ? (
                        <span className="text-suave">Ya pasó</span>
                      ) : (
                        <span className="text-bien">Pendiente</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </>
  );
}
