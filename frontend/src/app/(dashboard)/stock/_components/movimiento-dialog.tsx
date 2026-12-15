"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { StockItem, TipoStockMovimiento } from "@/lib/api/types"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { AlertCircle, Loader2, ArrowDownToLine, ArrowUpFromLine, Equal } from "lucide-react"

const TIPOS: { value: TipoStockMovimiento; label: string; descripcion: string }[] = [
  { value: "ingreso", label: "Ingreso", descripcion: "Suma la cantidad al stock actual." },
  { value: "egreso",  label: "Egreso",  descripcion: "Resta la cantidad del stock actual." },
  { value: "ajuste",  label: "Ajuste",  descripcion: "Fija el stock en el valor absoluto indicado (no suma ni resta)." },
]

const MOTIVOS = ["compra", "producción", "despacho", "devolución", "rotura", "inventario", "otro"]

interface MovimientoDialogProps {
  item: StockItem | null
  onClose: () => void
  onSaved: () => void
}

export function MovimientoDialog({ item, onClose, onSaved }: MovimientoDialogProps) {
  const [tipo, setTipo] = useState<TipoStockMovimiento>("ingreso")
  const [cantidad, setCantidad] = useState("")
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [lote, setLote] = useState("")
  const [observaciones, setObservaciones] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item) return
    setTipo("ingreso")
    setCantidad("")
    setMotivo(MOTIVOS[0])
    setLote("")
    setObservaciones("")
    setError(null)
    setSaving(false)
  }, [item])

  const tipoInfo = TIPOS.find((t) => t.value === tipo)
  const nf = new Intl.NumberFormat("es-AR")

  const handleSubmit = async () => {
    if (!item) return
    const cant = Number(cantidad)
    if (cantidad === "" || Number.isNaN(cant)) {
      setError("Ingresá una cantidad válida")
      return
    }
    setSaving(true)
    setError(null)
    try {
      await api.stock.crearMovimiento(item.id, {
        stock_item_id: item.id,
        tipo,
        cantidad: cant,
        motivo,
        lote: lote.trim() || undefined,
        observaciones: observaciones.trim() || undefined,
      })
      toast.success("Movimiento registrado")
      onSaved()
    } catch (err) {
      // El mensaje del backend (400) se muestra tal cual
      const msg = err instanceof Error ? err.message : "Error al registrar el movimiento"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const labelCls = "mb-1.5 block text-[0.9375rem] font-semibold text-foreground-2"

  return (
    <Dialog open={!!item} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar movimiento</DialogTitle>
          <DialogDescription>
            {item ? (
              <>
                {item.codigo ? <span className="font-mono">{item.codigo}</span> : null}
                {item.codigo ? " · " : ""}
                {item.nombre} — stock actual:{" "}
                <span className="font-semibold tabular-nums text-foreground">
                  {nf.format(item.stock_actual ?? 0)} {item.unidad || ""}
                </span>
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="flex items-start gap-2.5 rounded-2xl bg-bad-soft px-4 py-3.5">
            <AlertCircle className="mt-0.5 size-5 shrink-0 text-bad" />
            <p className="text-base font-semibold text-bad">{error}</p>
          </div>
        )}

        {/* ── Tipo de movimiento ── */}
        <div>
          <label className={labelCls}>Tipo de movimiento</label>
          <div className="grid grid-cols-3 gap-2">
            {TIPOS.map((t) => {
              const Icon = t.value === "ingreso" ? ArrowDownToLine : t.value === "egreso" ? ArrowUpFromLine : Equal
              const activo = tipo === t.value
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTipo(t.value)}
                  aria-pressed={activo}
                  className={`flex min-h-12 items-center justify-center gap-1.5 rounded-2xl px-3 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    activo
                      ? t.value === "ingreso"
                        ? "bg-ok-soft text-ok ring-2 ring-ok"
                        : t.value === "egreso"
                          ? "bg-bad-soft text-bad ring-2 ring-bad"
                          : "bg-info-soft text-info ring-2 ring-info"
                      : "bg-subtle text-foreground-2 hover:text-foreground"
                  }`}
                >
                  <Icon className="size-4" />
                  {t.label}
                </button>
              )
            })}
          </div>
          {tipoInfo && (
            <p className="mt-2 text-[0.9375rem] text-foreground-2">{tipoInfo.descripcion}</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>
              {tipo === "ajuste" ? "Nuevo stock (valor absoluto)" : "Cantidad"}
            </label>
            <Input
              autoFocus
              type="number"
              min="0"
              step="any"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              placeholder="0"
              
            />
          </div>
          <div>
            <label className={labelCls}>Motivo</label>
            <Select
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              aria-label="Motivo del movimiento"
              
            >
              {MOTIVOS.map((m) => (
                <option key={m} value={m}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Lote (opcional)</label>
            <Input
              value={lote}
              onChange={(e) => setLote(e.target.value)}
              placeholder="L-2026-001"
              className="font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Observaciones (opcional)</label>
            <textarea
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              rows={2}
              placeholder="Detalle del movimiento…"
              className="w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none transition-[color,box-shadow,background-color] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={saving || !cantidad.trim()}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            Registrar movimiento
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
