"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

/** «Aurora Multifruta» → «AM»; una sola palabra → sus dos primeras letras. */
export function inicialesMarca(nombre?: string | null) {
  const w = (nombre ?? "").trim().split(/\s+/).filter(Boolean)
  if (!w.length) return "?"
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase()
}

/**
 * Círculo de una marca: su foto de perfil o, si no tiene (o no se pudo cargar),
 * las iniciales. El tamaño y los colores de las iniciales van por `className`.
 */
export function AvatarMarca({ marca, fotoUrl, className }: {
  marca?: string | null
  fotoUrl?: string | null
  className?: string
}) {
  // Se guarda CUÁL falló: si después llega otra URL, se vuelve a intentar.
  const [rota, setRota] = useState<string | null>(null)
  const foto = fotoUrl && fotoUrl !== rota ? fotoUrl : null
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full font-bold", className)}>
      {foto ? (
        // `absolute`: suelta en la grilla, una foto vertical la estiraba y salía corrida.
        // eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2, cambia en cada carga
        <img src={foto} alt="" loading="lazy" onError={() => setRota(foto)} className="absolute inset-0 size-full bg-white object-cover" />
      ) : inicialesMarca(marca)}
    </span>
  )
}
