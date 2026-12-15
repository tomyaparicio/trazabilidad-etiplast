import { LogoMark } from "@/components/logo-mark"
import { cn } from "@/lib/utils"

/**
 * Marca de agua de Etiplast para los bloques azules (`bg-hero`).
 *
 * Es el isotipo grande, en blanco muy suave, detrás del contenido y cortado
 * por la esquina de abajo a la derecha. Va en todos los bloques azules grandes
 * para que la marca esté presente en todo el ERP. El estilo vive en
 * `globals.css` (`.eti-marca`), así es igual en todas las pantallas.
 *
 * El bloque que la contiene necesita `relative isolate overflow-hidden`:
 * `isolate` para que el logo quede detrás del texto pero arriba del azul, y
 * `overflow-hidden` para que la esquina lo corte.
 */
export function MarcaAgua({ className }: { className?: string }) {
  return <LogoMark className={cn("eti-marca", className)} />
}
