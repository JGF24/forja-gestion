import type { ReactNode } from "react";
import { Marca } from "@/components/ui";

/** Marco común de las páginas de login y registro. */
export default function MarcoAcceso({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
      <div className="mb-8 text-center">
        <Marca />
      </div>
      {children}
    </main>
  );
}
