"use client"

import { useEffect, useState } from "react"
import { TriangleAlert } from "lucide-react"
import { api } from "@/lib/api/client"
import type { RazonSocialSimilar } from "@/types/database"

const soloDigitos = (t: string) => t.replace(/\D/g, "")

/**
 * Avisa que ese CUIT ya es de otra razón social, mientras se lo escribe.
 *
 * Avisa y nada más: no traba el guardado, porque el que está mal puede ser el
 * de la otra empresa. `propiaId` es la razón social que se está cargando: que
 * ella tenga su propio CUIT no es una repetición.
 */
export function AvisoCuit({ cuit, propiaId, consejo }: { cuit: string; propiaId?: number | null; consejo?: string }) {
  const digitos = soloDigitos(cuit)
  const [hallado, setHallado] = useState<{ de: string; items: RazonSocialSimilar[] } | null>(null)

  useEffect(() => {
    // Con menos no hay un CUIT que buscar (el servidor usa el mismo piso).
    if (digitos.length < 7) return
    let vigente = true
    const espera = setTimeout(() => {
      api.razonessociales.similares("", digitos)
        .then((items) => { if (vigente) setHallado({ de: digitos, items }) })
        .catch(() => { /* sin respuesta no hay aviso: no vale trabar la carga */ })
    }, 350)
    return () => { vigente = false; clearTimeout(espera) }
  }, [digitos])

  const otras = hallado?.de === digitos ? hallado.items.filter((s) => s.coincide_cuit && s.id !== propiaId) : []
  if (!otras.length) return null

  return (
    <p role="status" className="mt-2 flex gap-2.5 rounded-2xl bg-warn-soft px-4 py-3 text-base font-semibold leading-snug text-foreground">
      <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2.2} aria-hidden />
      <span>
        Ese CUIT ya es de «{otras[0].razon_social}»
        {otras[0].numero != null && <> (N° {otras[0].numero})</>}
        {otras.length > 1 && <> y de {otras.length - 1} más</>}.
        {consejo && <> {consejo}</>}
      </span>
    </p>
  )
}
