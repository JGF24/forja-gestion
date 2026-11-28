"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type Enlace = { href: string; texto: string };

/** Menú del panel. Marca en naranja la sección en la que estás. */
export function Menu({ enlaces }: { enlaces: Enlace[] }) {
  const ruta = usePathname();
  return (
    <nav aria-label="Secciones del panel" className="flex gap-1 overflow-x-auto">
      {enlaces.map(({ href, texto }) => {
        const activo = href === "/panel" ? ruta === href : ruta.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={activo ? "page" : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
              activo ? "bg-forja/15 text-forja" : "text-suave hover:text-texto"
            }`}
          >
            {texto}
          </Link>
        );
      })}
    </nav>
  );
}
