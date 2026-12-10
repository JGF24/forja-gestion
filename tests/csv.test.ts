import { describe, expect, it } from "vitest";
import { celdaCsv, celdaTelefono, sociosACsv } from "../src/lib/csv";
import type { Perfil } from "../src/lib/tipos";

function socio(extra: Partial<Perfil> = {}): Perfil {
  return {
    id: "3f2b1c9e-8a47-4d5e-9b61-0c2d7e4f5a6b",
    nombre: "Ana López",
    email: "ana@ejemplo.com",
    telefono: "600123456",
    rol: "socio",
    estado: "activo",
    plan_id: 2,
    fecha_alta: "2026-03-15T10:00:00Z",
    demo: false,
    plan: { nombre: "Premium", precio_mensual: 45, incluye_clases: true },
    ...extra,
  };
}

/** Analizador CSV correcto (RFC 4180 con `;`): respeta comillas, `""` y saltos dentro de comillas. */
function analizar(csv: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let entre = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (entre) {
      if (c === '"') {
        if (csv[i + 1] === '"') {
          celda += '"';
          i++;
        } else entre = false;
      } else celda += c;
    } else if (c === '"' && celda === "") entre = true;
    else if (c === ";") {
      fila.push(celda);
      celda = "";
    } else if (c === "\r" && csv[i + 1] === "\n") {
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
      i++;
    } else celda += c;
  }
  if (celda !== "" || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas;
}

describe("celdaCsv", () => {
  it("null, undefined y vacío dan celda vacía", () => {
    expect(celdaCsv(null)).toBe("");
    expect(celdaCsv(undefined)).toBe("");
    expect(celdaCsv("")).toBe("");
  });

  it("conserva tildes y ñ", () => {
    expect(celdaCsv("Peña Núñez Álvaro")).toBe("Peña Núñez Álvaro");
  });

  it("entrecomilla textos con ; \" salto de línea y duplica las comillas", () => {
    expect(celdaCsv("a;b")).toBe('"a;b"');
    expect(celdaCsv('di "hola"')).toBe('"di ""hola"""');
    expect(celdaCsv("a\nb")).toBe('"a\nb"');
    expect(celdaCsv("a\rb")).toBe('"a\rb"');
    expect(celdaCsv('"')).toBe('""""');
    expect(celdaCsv('""')).toBe('""""""');
  });

  it("antepone apóstrofo a textos que empiezan por = + - @ tabulador o \\r", () => {
    expect(celdaCsv("=SUMA(A1)")).toBe("'=SUMA(A1)");
    expect(celdaCsv("+34600")).toBe("'+34600");
    expect(celdaCsv("-1")).toBe("'-1");
    expect(celdaCsv("@cmd")).toBe("'@cmd");
    expect(celdaCsv("\tx")).toBe("'\tx");
    expect(celdaCsv("\rx")).toBe("\"'\rx\"");
  });

  it("neutraliza antes de entrecomillar", () => {
    expect(celdaCsv("=A1;B1")).toBe("\"'=A1;B1\"");
    expect(celdaCsv('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
  });

  it("no toca un = en medio", () => {
    expect(celdaCsv("a=b")).toBe("a=b");
    expect(celdaCsv("x+y-z@w")).toBe("x+y-z@w");
  });

  it("un espacio delante del = no se considera peligroso (se deja tal cual)", () => {
    expect(celdaCsv(" =A1")).toBe(" =A1");
  });
});

describe("celdaTelefono", () => {
  it('escribe un teléfono limpio como ="…", sin apóstrofo', () => {
    expect(celdaTelefono("+34 600 123 456")).toBe('"=""+34 600 123 456"""');
    expect(celdaTelefono("600123456")).toBe('"=""600123456"""');
    expect(celdaTelefono("(+34) 600-123-456")).toBe('"=""(+34) 600-123-456"""');
    expect(celdaTelefono("  +34600  ")).toBe('"=""+34600"""');
  });

  it("vacío si no hay teléfono", () => {
    expect(celdaTelefono(null)).toBe("");
    expect(celdaTelefono(undefined)).toBe("");
    expect(celdaTelefono("")).toBe("");
    expect(celdaTelefono("   ")).toBe("");
  });

  it("lo que no es un teléfono limpio se trata como cualquier otra celda", () => {
    expect(celdaTelefono("=1+1")).toBe("'=1+1");
    expect(celdaTelefono('+34"); =HYPERLINK("x')).toBe(celdaCsv('+34"); =HYPERLINK("x'));
    expect(celdaTelefono("+-()")).toBe("'+-()");
    expect(celdaTelefono("6".repeat(31))).toBe("6".repeat(31));
  });

  it('en el CSV se recupera como ="…" y sin apóstrofo', () => {
    const filas = analizar(sociosACsv([socio({ telefono: "+34 600 123 456" })]).slice(1));
    expect(filas[1][2]).toBe('="+34 600 123 456"');
  });
});

describe("sociosACsv", () => {
  it("empieza por BOM, usa ; y termina las líneas con \\r\\n", () => {
    const csv = sociosACsv([socio()]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(3); // cabecera, fila, vacío final
    expect(csv.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });

  it("cabecera en el orden pedido", () => {
    const csv = sociosACsv([]);
    expect(csv).toBe("﻿Nombre;Email;Teléfono;Plan;Estado;Rol;Fecha de alta\r\n");
  });

  it("fila con plan, estado, rol y fecha legibles", () => {
    const filas = analizar(sociosACsv([socio()]).slice(1));
    expect(filas[1]).toEqual(["Ana López", "ana@ejemplo.com", '="600123456"', "Premium", "Activo", "Socio", "15/03/2026"]);
  });

  it("sin plan, plan vacío; estados y roles legibles", () => {
    const filas = analizar(
      sociosACsv([
        socio({ plan: null, plan_id: null, estado: "pausado", rol: "entrenador" }),
        socio({ estado: "baja", rol: "admin" }),
      ]).slice(1),
    );
    expect(filas[1].slice(3, 6)).toEqual(["", "En pausa", "Entrenador"]);
    expect(filas[2].slice(3, 6)).toEqual(["Premium", "De baja", "Administrador"]);
  });

  it("2026-03-31T23:30:00Z es 01/04/2026 en Madrid", () => {
    const filas = analizar(sociosACsv([socio({ fecha_alta: "2026-03-31T23:30:00Z" })]).slice(1));
    expect(filas[1][6]).toBe("01/04/2026");
  });

  it("horario de invierno: 2026-12-31T23:30:00Z es 01/01/2027", () => {
    const filas = analizar(sociosACsv([socio({ fecha_alta: "2026-12-31T23:30:00Z" })]).slice(1));
    expect(filas[1][6]).toBe("01/01/2027");
  });

  it("fecha inválida da celda vacía y no rompe", () => {
    const filas = analizar(sociosACsv([socio({ fecha_alta: "no-es-fecha" })]).slice(1));
    expect(filas[1][6]).toBe("");
  });

  it("valores raros siguen dando exactamente 7 columnas por fila", () => {
    const raros = [
      "",
      '"',
      '""',
      ";;;",
      "a;b;c",
      "=A1;B1",
      " =A1",
      "\n",
      "Ana\nLópez",
      "Ana\r\nLópez",
      "\r",
      "\t=1",
      '=HYPERLINK("http://x";"y")',
      "@SUM(1;2)",
      "-2+3",
      "+1;2",
      'he said "hi"; bye',
    ];
    const socios = raros.map((v) => socio({ nombre: v, email: v, telefono: v, plan: { nombre: v, precio_mensual: 1, incluye_clases: false } }));
    const filas = analizar(sociosACsv(socios).slice(1));
    expect(filas).toHaveLength(raros.length + 1);
    for (const fila of filas) expect(fila).toHaveLength(7);
  });

  it("el texto de las celdas se recupera con el apóstrofo solo en los peligrosos", () => {
    const filas = analizar(sociosACsv([socio({ nombre: "=A1;B1", email: "a\nb", telefono: "x" })]).slice(1));
    expect(filas[1][0]).toBe("'=A1;B1");
    expect(filas[1][1]).toBe("a\nb");
  });
});
