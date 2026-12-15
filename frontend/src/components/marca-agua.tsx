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
 * El bloque que la contiene necesita `relative isolate overflow-clip`:
 * `isolate` para que el logo quede detrás del texto pero arriba del azul, y
 * `overflow-clip` para que la esquina lo corte.
 *
 * `overflow-clip` y NO `overflow-hidden`: el logo sobresale por abajo, y con
 * `hidden` el bloque pasa a tener un desplazamiento interno escondido. Cuando
 * el foco cae en un botón del bloque (o algo hace `scrollIntoView`), el
 * navegador lo corre para arriba: se corta el título y queda un hueco abajo.
 * `clip` corta igual pero no deja desplazar nada.
 */
export function MarcaAgua({ className }: { className?: string }) {
  return <LogoMark className={cn("eti-marca", className)} />
}
