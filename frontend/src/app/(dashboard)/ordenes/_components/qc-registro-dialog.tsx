"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { QcPlantilla, ResultadoQc } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from "@/components/ui/dialog"
import { Check, X, Loader2 } from "lucide-react"

const ETAPAS = [
  { value: "extrusion",  label: "Extrusión" },
  { value: "impresion",  label: "Impresión" },
  { value: "troquelado", label: "Troquelado" },
] as const

const RESULTADOS: { value: ResultadoQc; label: string; className: string }[] = [
  { value: "aprobado",  label: "Aprobado",  className: "bg-ok-soft text-ok ring-2 ring-ok" },
  { value: "observado", label: "Observado", className: "bg-warn-soft text-warn ring-2 ring-warn" },
  { value: "rechazado", label: "Rechazado", className: "bg-bad-soft text-bad ring-2 ring-bad" },
]

type ChecklistItem = {
  item_descripcion: string
  cumple: boolean
  valor: string
  observacion: string
}

interface Props {
  ordenId: number
  onClose: () => void
  onSaved: () => void
}

export function QcRegistroDialog({ ordenId, onClose, onSaved }: Props) {
  const [plantillas, setPlantillas] = useState<QcPlantilla[]>([])
  const [loadingPlantillas, setLoadingPlantillas] = useState(true)
  const [etapa, setEtapa] = useState("")
  const [checklist, setChecklist] = useState<ChecklistItem[]>([])
  const [resultado, setResultado] = useState<ResultadoQc>("aprobado")
  const [resultadoManual, setResultadoManual] = useState(false)
  const [observaciones, setObservaciones] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  // Cargar plantillas activas una sola vez
  useEffect(() => {
    let cancelado = false
    api.calidad.plantillas.list()
      .then((data) => {
        if (!cancelado) setPlantillas(data.filter((p) => p.activa))
      })
      .catch((err) => {
        if (!cancelado) setError(err instanceof Error ? err.message : "Error al cargar plantillas")
      })
      .finally(() => {
        if (!cancelado) setLoadingPlantillas(false)
      })
    return () => { cancelado = true }
  }, [])

  const plantilla = plantillas.find((p) => p.etapa === etapa) ?? null

  // Al cambiar de etapa, armar el checklist desde la plantilla activa
  const handleEtapaChange = (nuevaEtapa: string) => {
    setEtapa(nuevaEtapa)
    setResultadoManual(false)
    setResultado("aprobado")
    const pl = plantillas.find((p) => p.etapa === nuevaEtapa)
    setChecklist(
      pl
        ? pl.items.map((i) => ({
            item_descripcion: i.descripcion,
            cumple: true,
            valor: "",
            observacion: "",
          }))
        : []
    )
  }

  // Sugerencia: rechazado si algún ítem no cumple (salvo override manual)
  const sugerido: ResultadoQc = checklist.some((i) => !i.cumple) ? "rechazado" : "aprobado"
  useEffect(() => {
    if (!resultadoManual) setResultado(sugerido)
  }, [sugerido, resultadoManual])

  const toggleCumple = (idx: number) => {
    setChecklist((prev) => prev.map((it, i) => (i === idx ? { ...it, cumple: !it.cumple } : it)))
  }

  const setCampo = (idx: number, campo: "valor" | "observacion", value: string) => {
    setChecklist((prev) => prev.map((it, i) => (i === idx ? { ...it, [campo]: value } : it)))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!etapa) return
    setSaving(true)
    setError("")
    try {
      await api.calidad.crearRegistro(ordenId, {
        orden_trabajo_id: ordenId,
        etapa,
        plantilla_id: plantilla?.id ?? null,
        resultado,
        observaciones: observaciones.trim() || null,
        items: checklist.map((i) => ({
          item_descripcion: i.item_descripcion,
          cumple: i.cumple,
          valor: i.valor.trim() || null,
          observacion: i.observacion.trim() || null,
        })),
      })
      toast.success("Control de calidad registrado")
      onSaved()
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al guardar el control"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <DialogContent className="max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-[1.375rem] font-bold">Nuevo control de calidad</DialogTitle>
          <DialogDescription>
            Seleccioná la etapa y completá el checklist de la plantilla activa.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Etapa */}
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground-2">Etapa</label>
            <Select
              autoFocus
              value={etapa}
              onChange={(e) => handleEtapaChange(e.target.value)}
              disabled={loadingPlantillas}
            >
              <option value="">— Seleccionar etapa —</option>
              {ETAPAS.map((e) => (
                <option key={e.value} value={e.value}>{e.label}</option>
              ))}
            </Select>
          </div>

          {/* Checklist */}
          {etapa && (
            plantilla ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground-2">
                  {plantilla.nombre} · {checklist.length} ítem{checklist.length === 1 ? "" : "s"}
                </p>
                <div className="space-y-2">
                  {checklist.map((item, idx) => (
                    <div key={idx} className="rounded-2xl bg-subtle p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-base font-semibold text-foreground">{item.item_descripcion}</p>
                        <button
                          type="button"
                          onClick={() => toggleCumple(idx)}
                          className={`shrink-0 flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors ${
                            item.cumple ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad"
                          }`}
                        >
                          {item.cumple ? <Check className="size-4" /> : <X className="size-4" />}
                          {item.cumple ? "Cumple" : "No cumple"}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          placeholder="Valor (opcional)"
                          value={item.valor}
                          onChange={(e) => setCampo(idx, "valor", e.target.value)}
                          className="h-11 text-[0.9375rem]"
                        />
                        <Input
                          placeholder="Observación (opcional)"
                          value={item.observacion}
                          onChange={(e) => setCampo(idx, "observacion", e.target.value)}
                          className="h-11 text-[0.9375rem]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              !loadingPlantillas && (
                <p className="rounded-2xl bg-subtle p-4 text-base text-foreground-2">
                  No hay plantilla activa para esta etapa. Podés registrar el control igual,
                  sin checklist.
                </p>
              )
            )
          )}

          {/* Resultado */}
          {etapa && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-foreground-2">
                Resultado
                {!resultadoManual && checklist.length > 0 && (
                  <span className="ml-1.5 text-muted-foreground">(sugerido: {sugerido})</span>
                )}
              </label>
              <div className="flex gap-2">
                {RESULTADOS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => { setResultado(r.value); setResultadoManual(true) }}
                    className={`min-h-12 flex-1 rounded-full px-3 text-[0.9375rem] font-semibold transition-colors ${
                      resultado === r.value
                        ? r.className
                        : "bg-subtle text-foreground-2 hover:text-foreground"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Observaciones generales */}
          {etapa && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-foreground-2">Observaciones generales</label>
              <textarea
                rows={2}
                placeholder="Observaciones (opcional)"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                className="w-full resize-none rounded-2xl border border-input bg-input px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-lila/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila/20"
              />
            </div>
          )}

          {error && <p className="text-[0.9375rem] font-semibold text-bad">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving || !etapa}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              Guardar control
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
