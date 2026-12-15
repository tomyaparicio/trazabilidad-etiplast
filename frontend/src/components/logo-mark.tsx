import { cn } from "@/lib/utils"

/**
 * Isotipo de Etiplast suelto, sin círculo de fondo.
 *
 * `logoSOLO.png` es blanco sobre transparente: usado como máscara, el dibujo
 * toma el color del texto (`currentColor`). Así el mismo archivo sale azul de
 * marca sobre fondo claro y blanco sobre fondo oscuro, según la clase de color
 * que le pase quien lo usa.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block shrink-0 bg-current", className)}
      style={{
        WebkitMaskImage: "url(/logoSOLO.png)",
        maskImage: "url(/logoSOLO.png)",
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
      }}
    />
  )
}
