"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { AlertCircle, ArrowLeft, Loader2, RefreshCw } from "lucide-react"
import { api } from "@/lib/api"
import type { OrdenTrabajo } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { OrdenDetalle } from "../_components/orden-detalle"

/**
 * Detalle de una orden de trabajo en página completa (no diálogo).
 * Carga la orden client-side (sin SSR bloqueante), igual que la ficha de cliente.
 */
export default function OrdenDetallePage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const id = Number(params.id)

  const [orden, setOrden] = useState<OrdenTrabajo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  // `silencioso`: al recargar después de un cambio no se tapa la página con el
  // spinner, se reemplaza la orden cuando llega la versión nueva.
  const fetchOrden = useCallback(async (silencioso = false) => {
    if (!silencioso) setLoading(true)
    setError("")
    try {
      setOrden(await api.ordenes.get(id))
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la orden")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchOrden() }, [fetchOrden])

  const goBack = () => router.push("/ordenes")

  if (loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error || !orden) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="rounded-2xl border border-destructive/20 bg-destructive/10 p-4 text-destructive">
          <AlertCircle className="h-7 w-7" strokeWidth={1.5} />
        </div>
        <p className="text-base font-medium text-foreground">{error || "Orden no encontrada"}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={goBack} className="gap-1.5">
            <ArrowLeft className="size-4" /> Volver a órdenes
          </Button>
          <Button variant="outline" onClick={() => fetchOrden()} className="gap-1.5">
            <RefreshCw className="size-4" /> Reintentar
          </Button>
        </div>
      </div>
    )
  }

  return (
    <OrdenDetalle
      orden={orden}
      onBack={goBack}
      onEdit={() => router.push(`/ordenes/${orden.id}/editar`)}
      onCambio={() => fetchOrden(true)}
    />
  )
}
