import type { ReactNode } from "react";

/**
 * Gráficos del panel, hechos con HTML y CSS (sin librerías ni JavaScript en el
 * navegador). Reglas que siguen todos:
 *  - el color solo dice qué serie es; los textos van siempre en el color del texto;
 *  - barras finas, rejilla discreta y un solo eje;
 *  - al pasar el ratón (o al llegar con el teclado) sale el dato exacto;
 *  - cada gráfico trae debajo los mismos datos en una tabla.
 */

export type Serie = { nombre: string; color: string };

/** Colores de las series (definidos en globals.css y comprobados para daltonismo). */
export const SERIE = {
  una: { color: "bg-serie-1" },
  web: { nombre: "Web de socios", color: "bg-serie-1" },
  bot: { nombre: "Bot de WhatsApp", color: "bg-serie-2" },
} as const;

// ---------------------------------------------------------------------------
// Piezas comunes
// ---------------------------------------------------------------------------

/** Marco de un gráfico: título, qué se mide, leyenda y los datos en tabla. */
export function Grafico({
  titulo,
  sub,
  leyenda,
  tabla,
  vacio,
  className = "",
  children,
}: {
  titulo: string;
  sub?: string;
  leyenda?: Serie[];
  tabla: { columnas: string[]; filas: (string | number)[][] };
  /** Si se pasa, se enseña este texto en lugar del gráfico (no hay datos todavía). */
  vacio?: string | false;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure className={`rounded-2xl border border-borde bg-panel p-5 sm:p-6 ${className}`}>
      <figcaption>
        <h2 className="font-semibold">{titulo}</h2>
        {sub ? <p className="mt-0.5 text-sm text-suave">{sub}</p> : null}
      </figcaption>

      {vacio ? (
        <p className="mt-6 text-sm text-suave">{vacio}</p>
      ) : (
        <>
          {leyenda ? (
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-suave">
              {leyenda.map((serie) => (
                <li key={serie.nombre} className="flex items-center gap-2">
                  <span className={`size-2.5 rounded-sm ${serie.color}`} aria-hidden="true" />
                  {serie.nombre}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-5">{children}</div>

          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-suave hover:text-texto">Ver los datos en una tabla</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-borde text-xs text-suave">
                  <tr>
                    {tabla.columnas.map((columna, i) => (
                      <th key={columna} scope="col" className={`py-1.5 pr-4 font-semibold ${i > 0 ? "text-right" : ""}`}>
                        {columna}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde">
                  {tabla.filas.map((fila) => (
                    <tr key={String(fila[0])}>
                      {fila.map((celda, i) =>
                        i === 0 ? (
                          <th key={i} scope="row" className="py-1.5 pr-4 font-normal">
                            {celda}
                          </th>
                        ) : (
                          <td key={i} className="py-1.5 pr-4 text-right tabular-nums">
                            {celda}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </figure>
  );
}

/** El dato exacto, que aparece al pasar el ratón o al llegar con el teclado. */
function Etiqueta({ titulo, lineas, lado = "centro" }: { titulo: string; lineas: { valor: string; nombre?: string; color?: string }[]; lado?: "izquierda" | "centro" | "derecha" }) {
  const posicion = lado === "izquierda" ? "left-0" : lado === "derecha" ? "right-0" : "left-1/2 -translate-x-1/2";
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute bottom-full z-10 mb-2 hidden w-max max-w-56 rounded-lg border border-borde bg-fondo px-3 py-2 text-xs shadow-lg shadow-black/40 group-hover:block group-focus-visible:block ${posicion}`}
    >
      <p className="mb-1 text-suave">{titulo}</p>
      {lineas.map((linea) => (
        <p key={linea.nombre ?? linea.valor} className="flex items-center gap-2 whitespace-nowrap">
          {linea.color ? <span className={`h-0.5 w-3 rounded-full ${linea.color}`} /> : null}
          <strong className="font-semibold text-texto">{linea.valor}</strong>
          {linea.nombre ? <span className="text-suave">{linea.nombre}</span> : null}
        </p>
      ))}
    </div>
  );
}

/** Tope y marcas del eje, en números redondos: 0, 5, 10, 15... */
function escala(maximo: number): number[] {
  const pasos = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const paso = pasos.find((p) => maximo / p <= 4) ?? Math.ceil(maximo / 4);
  const marcas = Math.max(1, Math.ceil(maximo / paso));
  return Array.from({ length: marcas + 1 }, (_, i) => i * paso);
}

// ---------------------------------------------------------------------------
// Columnas (una serie, o varias apiladas)
// ---------------------------------------------------------------------------

export type Columna = {
  /** Lo que se lee debajo: «nov», «16»... */
  etiqueta: string;
  /** Lo que se lee al pasar el ratón: «noviembre de 2026», «lunes, 16 de noviembre»... */
  nombre: string;
  /** Un valor por serie, en el mismo orden que las series. */
  valores: number[];
};

export function Columnas({ datos, series, unidad }: { datos: Columna[]; series: Serie[]; unidad: string }) {
  const totales = datos.map((dato) => dato.valores.reduce((suma, valor) => suma + valor, 0));
  const marcas = escala(Math.max(...totales, 1));
  const tope = marcas[marcas.length - 1];
  // Solo se rotulan la columna más alta (la última, si hay empate) y la de hoy: el resto se lee con el eje.
  const masAlta = totales.lastIndexOf(Math.max(...totales));

  return (
    <div className="flex gap-2 pt-4">
      {/* Eje: solo números redondos, discretos. */}
      <div className="relative h-44 w-7 shrink-0 text-right text-[11px] tabular-nums text-suave" aria-hidden="true">
        {marcas.map((marca) => (
          <span key={marca} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(marca / tope) * 100}%` }}>
            {marca}
          </span>
        ))}
      </div>

      <div className="min-w-0 flex-1">
        <div className="relative h-44">
          {marcas.map((marca) => (
            <div
              key={marca}
              className={`absolute inset-x-0 border-t ${marca === 0 ? "border-eje" : "border-borde"}`}
              style={{ bottom: `${(marca / tope) * 100}%` }}
              aria-hidden="true"
            />
          ))}

          <div className="absolute inset-0 flex">
            {datos.map((dato, i) => {
              const total = totales[i];
              const lado = i < 2 ? "izquierda" : i > datos.length - 3 ? "derecha" : "centro";
              const rotular = total > 0 && (i === masAlta || i === datos.length - 1);
              const ultimo = dato.valores.findLastIndex((valor) => valor > 0);
              const descripcion =
                series.length > 1
                  ? `${dato.nombre}: ${total} ${unidad} (${dato.valores.map((valor, s) => `${valor} ${series[s].nombre}`).join(", ")})`
                  : `${dato.nombre}: ${total} ${unidad}`;
              return (
                <div
                  key={dato.nombre}
                  tabIndex={0}
                  role="img"
                  aria-label={descripcion}
                  className="group flex min-w-0 flex-1 flex-col items-center justify-end rounded-sm hover:bg-texto/5 focus-visible:bg-texto/5"
                >
                  <div className="relative flex w-3/5 max-w-6 flex-col-reverse gap-0.5" style={{ height: `${(total / tope) * 100}%` }}>
                    {dato.valores.map((valor, s) =>
                      valor > 0 ? (
                        <div
                          key={series[s].nombre}
                          className={`${series[s].color} ${s === ultimo ? "rounded-t" : ""} group-hover:brightness-125 group-focus-visible:brightness-125`}
                          style={{ flexGrow: valor, flexBasis: 0 }}
                        />
                      ) : null,
                    )}
                    {rotular ? (
                      <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-[11px] font-semibold tabular-nums group-hover:invisible group-focus-visible:invisible" aria-hidden="true">
                        {total}
                      </span>
                    ) : null}
                    <Etiqueta
                      titulo={dato.nombre}
                      lado={lado}
                      lineas={
                        series.length > 1
                          ? [...dato.valores.map((valor, s) => ({ valor: String(valor), nombre: series[s].nombre, color: series[s].color })), { valor: String(total), nombre: `${unidad} en total` }]
                          : [{ valor: String(total), nombre: unidad }]
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-1.5 flex text-[11px] text-suave" aria-hidden="true">
          {datos.map((dato) => (
            <span key={dato.nombre} className="min-w-0 flex-1 truncate text-center">
              {dato.etiqueta}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Barras ordenadas (las partes de un total, de mayor a menor)
// ---------------------------------------------------------------------------

export function Barras({ datos, unidad }: { datos: { nombre: string; valor: number }[]; unidad: string }) {
  const total = datos.reduce((suma, dato) => suma + dato.valor, 0);
  const mayor = Math.max(...datos.map((dato) => dato.valor), 1);
  const parte = (valor: number) => (total > 0 ? `${Math.round((valor / total) * 100)} %` : "0 %");

  return (
    <ul className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-3 text-sm">
      {datos.map((dato) => (
        <li key={dato.nombre} className="group col-span-2 grid grid-cols-subgrid items-center rounded-sm focus-visible:bg-texto/5" tabIndex={0} aria-label={`${dato.nombre}: ${dato.valor} ${unidad}, ${parte(dato.valor)} del total`}>
          <span className="text-suave">{dato.nombre}</span>
          <div className="relative flex items-center gap-2">
            <div className={`h-4 rounded-r ${SERIE.una.color} group-hover:brightness-125 group-focus-visible:brightness-125`} style={{ width: `${(dato.valor / mayor) * 78}%`, minWidth: dato.valor > 0 ? 2 : 0 }} />
            <span className="font-semibold tabular-nums">{dato.valor}</span>
            <Etiqueta titulo={dato.nombre} lado="izquierda" lineas={[{ valor: String(dato.valor), nombre: unidad }, { valor: parte(dato.valor), nombre: "del total" }]} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Medidores (un porcentaje por fila, cada uno contra su propio tope)
// ---------------------------------------------------------------------------

export function Medidores({ datos }: { datos: { nombre: string; valor: number; tope: number; detalle: string }[] }) {
  return (
    <ul className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-3 text-sm">
      {datos.map((dato) => {
        const porcentaje = dato.tope > 0 ? Math.round((dato.valor / dato.tope) * 100) : 0;
        return (
          <li key={dato.nombre} className="group relative col-span-3 grid grid-cols-subgrid items-center rounded-sm focus-visible:bg-texto/5" tabIndex={0} aria-label={`${dato.nombre}: ${porcentaje} % de ocupación, ${dato.detalle}`}>
            <span className="text-suave">{dato.nombre}</span>
            {/* El fondo de la barra es el mismo color, más apagado: se ve de un vistazo lo que falta. */}
            <div className="h-2 overflow-hidden rounded-full bg-serie-1/20">
              <div className={`h-full rounded-full ${SERIE.una.color} group-hover:brightness-125 group-focus-visible:brightness-125`} style={{ width: `${Math.min(porcentaje, 100)}%` }} />
            </div>
            <span className="text-right font-semibold tabular-nums">{porcentaje} %</span>
            <Etiqueta titulo={dato.nombre} lado="derecha" lineas={[{ valor: `${porcentaje} %`, nombre: "de ocupación" }, { valor: dato.detalle }]} />
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Cifras sueltas
// ---------------------------------------------------------------------------

export function Dato({ etiqueta, valor, nota }: { etiqueta: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-2xl border border-borde bg-panel p-5">
      <p className="text-sm text-suave">{etiqueta}</p>
      <p className="mt-1 text-3xl font-semibold">{valor}</p>
      {nota ? <p className="mt-1 text-xs text-suave">{nota}</p> : null}
    </div>
  );
}
