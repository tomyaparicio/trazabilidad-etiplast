"use client"

import { useState } from "react"
import type { OrdenTrabajo } from "@/lib/api/types"
import { Input } from "@/components/ui/input"

/** Un campo de varios renglones, con letra de planta. */
export const AREA = "w-full rounded-2xl border border-input bg-input px-4 py-3 text-lg font-medium text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-lila/50 focus-visible:ring-2 focus-visible:ring-lila/20"

/**
 * CU-04: al cerrar se compara lo producido con lo pedido, y si no coinciden hay
 * que dejar dicho por qué. Lo usan los dos lugares que cierran una orden: el QR
 * y «Cambiar proceso» de la ficha.
 */
export function useCierre(pedida: number | null | undefined) {
  const [hechas, setHechas] = useState("")
  const [motivo, setMotivo] = useState("")
  const n = hechas === "" ? null : Number(hechas)
  const difiere = n !== null && n !== pedida
  return {
    hechas, setHechas, motivo, setMotivo, difiere,
    /** Ya se puede cerrar. Una orden sin cantidad pedida no tiene contra qué comparar. */
    completo: !pedida || (n !== null && (!difiere || motivo.trim() !== "")),
    datos: {
      ...(n !== null && { cantidad_producida: n }),
      ...(difiere && { diferencia_constancia: motivo.trim() }),
    },
  }
}

export function CamposCierre({ orden, cierre, disabled }: {
  orden: OrdenTrabajo
  cierre: ReturnType<typeof useCierre>
  disabled?: boolean
}) {
  if (!orden.cantidad) return null
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2">
        <span className="text-lg font-bold leading-snug text-foreground">
          ¿Cuántas etiquetas se hicieron?
          <span className="block text-base font-medium text-foreground-2">Se pidieron {orden.cantidad.toLocaleString("es-AR")}</span>
        </span>
        <Input
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          value={cierre.hechas === "" ? "" : Number(cierre.hechas).toLocaleString("es-AR")}
          onChange={(e) => cierre.setHechas(e.target.value.replace(/\D/g, "").slice(0, 9))}
          className="h-14 text-xl font-bold tabular-nums"
        />
      </label>
      {cierre.difiere && (
        <label className="flex flex-col gap-2">
          <span className="text-lg font-bold leading-snug text-foreground">
            No es lo que se pidió. ¿Por qué?
          </span>
          <textarea
            rows={3}
            maxLength={500}
            disabled={disabled}
            value={cierre.motivo}
            onChange={(e) => cierre.setMotivo(e.target.value)}
            placeholder="Ej.: se cortó el film en la última bobina"
            className={AREA}
          />
        </label>
      )}
    </div>
  )
}
