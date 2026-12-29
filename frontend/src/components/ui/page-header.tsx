import * as React from "react"
import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { SkeletonTexto } from "@/components/ui/skeleton"

/**
 * Encabezado de página del rediseño 2027 (mockup `.tit`): título grande en
 * `font-display` (40px; 28px en celular), subtítulo de 17px y las acciones a la
 * derecha (en celular bajan debajo del título). Sin banda azul ni márgenes
 * negativos: va como PRIMER hijo de <PageContainer>.
 */
export function PageHeader({
  title,
  subtitle,
  cargando = false,
  eyebrow,
  icon: Icon,
  iconClassName,
  actions,
  centro,
  children,
  className,
  grande = false,
}: {
  title: React.ReactNode
  subtitle?: string
  /** El subtítulo lleva una cantidad que todavía no llegó: va su molde, no un «0». */
  cargando?: boolean
  /** Texto chico sobre el título (ej. "Cartera", "Producción"). */
  eyebrow?: string
  /** Ícono opcional: se dibuja en un círculo suave a la izquierda del título. */
  icon?: LucideIcon
  /** Clases extra para el ícono (por defecto toma el color lila). */
  iconClassName?: string
  actions?: React.ReactNode
  /** Va centrado en la fila del título en monitores (≥1280px), entre el título
   *  y las acciones; más chico, baja debajo del título como las acciones. */
  centro?: React.ReactNode
  /** Contenido extra bajo el título (ej. un buscador, pestañas). */
  children?: React.ReactNode
  className?: string
  /** Título y subtítulo un punto más grandes (Panel de control). */
  grande?: boolean
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-x-4 gap-y-4 pt-2 pb-1",
        // Con centro: tres columnas, las de los costados iguales → el centro queda en el medio de la página.
        centro && "xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 basis-[17.5rem] items-center gap-4">
        {Icon && (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila">
            <Icon className={cn("size-6", iconClassName)} strokeWidth={1.75} />
          </span>
        )}
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-[0.9375rem] font-semibold text-foreground-2">{eyebrow}</p>}
          <h1 className={cn("font-display text-[1.75rem] leading-[1.05] font-bold tracking-tight text-foreground", grande ? "md:text-[3rem]" : "md:text-[2.5rem]")}>
            {title}
          </h1>
          {(subtitle || cargando) && <p className={cn("mt-1.5 text-base text-foreground-2", grande ? "md:text-[1.1875rem]" : "md:text-[1.0625rem]")}>{cargando ? <SkeletonTexto /> : subtitle}</p>}
        </div>
      </div>
      {centro && <div className="flex w-full sm:w-auto">{centro}</div>}
      {actions && <div className="flex w-full flex-wrap items-center gap-2.5 max-sm:[&>*]:flex-1 max-sm:[&>*]:gap-1.5 max-sm:[&>*]:px-2 max-sm:[&>*]:text-[0.9375rem] sm:w-auto xl:justify-self-end">{actions}</div>}
      {children && <div className="basis-full">{children}</div>}
    </div>
  )
}
