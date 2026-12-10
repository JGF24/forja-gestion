import { NOMBRE_ESTADO, NOMBRE_ROL, type Perfil } from "./tipos";

// Sin "server-only": son funciones puras y los tests las importan directamente.

const INICIO_PELIGROSO = /^[=+\-@\t\r]/;
const NECESITA_COMILLAS = /[;"\n\r]/;

/**
 * Una celda del CSV. Si empieza por un carácter que Excel o Calc leerían como
 * fórmula se le antepone un apóstrofo; después, si lleva `;`, comillas o saltos
 * de línea, se entrecomilla duplicando las comillas internas.
 */
export function celdaCsv(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  let texto = String(valor);
  if (INICIO_PELIGROSO.test(texto)) texto = `'${texto}`;
  if (NECESITA_COMILLAS.test(texto)) texto = `"${texto.replaceAll('"', '""')}"`;
  return texto;
}

// Solo cifras, espacios y + ( ) -, con al menos una cifra: lo que acepta el formulario de perfil.
const TELEFONO_LIMPIO = /^[0-9 +()-]{0,30}$/;

/**
 * La celda del teléfono. Sin apóstrofo, Excel lo estropea: «+34 600 123 456»
 * lo lee como fórmula (#¡NULO!) y «+34600123456» como número (sin el + y en
 * notación científica). Por eso un teléfono limpio se escribe como ="…": Excel
 * lo enseña tal cual, como texto. Como solo lleva cifras y esos símbolos, no
 * puede colar nada. Cualquier otra cosa se trata como una celda normal.
 */
export function celdaTelefono(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  const texto = String(valor).trim();
  if (!texto) return "";
  if (!TELEFONO_LIMPIO.test(texto) || !/[0-9]/.test(texto)) return celdaCsv(valor);
  // ="+34 600" lleva comillas, así que va entrecomillado y con las comillas duplicadas.
  return `"=""${texto}"""`;
}

const DIA_MES_ANYO = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Madrid",
});

/** dd/mm/aaaa en hora de Madrid. Vacío si la fecha no es válida. */
function fechaCorta(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const partes = Object.fromEntries(DIA_MES_ANYO.formatToParts(fecha).map((parte) => [parte.type, parte.value]));
  return `${partes.day}/${partes.month}/${partes.year}`;
}

const CABECERA = ["Nombre", "Email", "Teléfono", "Plan", "Estado", "Rol", "Fecha de alta"];

/** La lista de socios como CSV para Excel: BOM, `;` como separador y `\r\n` entre filas. */
export function sociosACsv(socios: Perfil[]): string {
  const filas = socios.map((socio) => [
    socio.nombre,
    socio.email,
    socio.telefono,
    socio.plan?.nombre ?? "",
    NOMBRE_ESTADO[socio.estado] ?? socio.estado,
    NOMBRE_ROL[socio.rol] ?? socio.rol,
    fechaCorta(socio.fecha_alta),
  ]);
  // La columna 2 es el teléfono, que tiene su propio tratamiento.
  const lineas = [
    CABECERA.map(celdaCsv).join(";"),
    ...filas.map((fila) => fila.map((valor, columna) => (columna === 2 ? celdaTelefono(valor) : celdaCsv(valor))).join(";")),
  ];
  return `﻿${lineas.join("\r\n")}\r\n`;
}
