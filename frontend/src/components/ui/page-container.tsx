import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Contenedor único de las páginas del dashboard (rediseño 2027): ancho máximo
 * 1840px de contenido con el padding por fuera, igual que la barra de arriba (así el borde queda alineado con el logo), centrado, padding responsive y 20px entre bloques. Fuente única del
 * layout de página: no repetir max-w / padding en cada pantalla.
 */
export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className="min-h-full w-full overflow-y-auto bg-background px-4 sm:px-8 lg:px-12 min-[87.5rem]:px-[4.375rem]">
      <div
        className={cn(
          "mx-auto flex w-full max-w-[1840px] flex-col gap-5 py-5",
          className,
        )}
      >
        {children}
      </div>
    </div>
  )
}
