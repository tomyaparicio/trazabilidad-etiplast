"use client"

import { useState } from "react"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"
import { Orbe } from "./orbe"
import { esFormulario } from "./panel-asistente"

/**
 * El botón flotante del asistente: el mismo círculo con el que después se habla,
 * siempre en movimiento. Mientras el panel está abierto no se muestra: el panel
 * ocupa ese mismo rincón y tiene su propio botón de cerrar.
 */
export function BotonAsistente({ abrir }: { abrir: () => void }) {
  const ruta = usePathname()
  const [encima, setEncima] = useState(false)
  return (
    <button
      type="button"
      onClick={abrir}
      onPointerEnter={() => setEncima(true)}
      onPointerLeave={() => setEncima(false)}
      aria-label="Abrir el asistente"
      title="Asistente (Ctrl + Espacio)"
      className={cn(
        "fixed right-4 z-30 inline-flex size-16 items-center justify-center rounded-full transition-transform duration-300 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none sm:right-6 print:hidden",
        // Al cargar una orden, abajo está la barra de «Atrás» y «Continuar»: va arriba de ella.
        esFormulario(ruta) ? "bottom-48 sm:bottom-28" : "bottom-4 sm:bottom-6",
      )}
    >
      {/* El lienzo es más grande que el botón: alrededor del círculo va el halo. */}
      <Orbe estado={encima ? "pensando" : "flotando"} className="pointer-events-none size-[5.5rem]" />
    </button>
  )
}
