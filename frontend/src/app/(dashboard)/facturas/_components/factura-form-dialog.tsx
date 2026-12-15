"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente } from "@/types/database"
import type { Factura } from "@/lib/api/types"
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Loader2, Check, X, Search, Receipt } from "lucide-react"

const hoy = () => new Date().toISOString().slice(0, 10)

/** Buscador de cliente (mismo patrón que el resto del sistema). */
function ClienteSelector({ value, nombre, onSelect }: {
  value: number | null
  nombre?: string | null
  onSelect: (c: Cliente | null) => void
}) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Cliente[]>([])
  const [open, setOpen] = useState(false)
  const [sel, setSel] = useState<string>(nombre ?? "")
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => { setSel(nombre ?? "") }, [nombre])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(async () => {
      try {
        const r = await api.clientes.list({ search: query, per_page: 8 })
        setResults(r.data)
      } catch { setResults([]) }
    }, 250)
    return () => clearTimeout(t)
  }, [query, open])

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("mousedown", h)
    return () => document.removeEventListener("mousedown", h)
  }, [])

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={open ? query : sel}
          placeholder="Buscar cliente…"
          autoComplete="off"
          onFocus={() => { setOpen(true); setQuery("") }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          className="pl-11"
        />
        {value != null && !open && (
          <button type="button" aria-label="Quitar cliente"
            onClick={() => { onSelect(null); setSel("") }}
            className="absolute right-1.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-60 overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-xl">
          {results.map((c) => (
            <button key={c.id} type="button"
              onMouseDown={() => { onSelect(c); setSel(c.marca || ""); setOpen(false) }}
              className="flex min-h-12 w-full flex-col justify-center gap-0.5 rounded-xl px-4 py-2 text-left hover:bg-subtle">
              <span className="text-base font-semibold text-foreground">{c.marca}</span>
              {c.razon_social && <span className="text-sm text-foreground-2">{c.razon_social}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  factura: Factura | null
  onSaved: () => void
}

export function FacturaFormDialog({ open, onOpenChange, factura, onSaved }: Props) {
  const [numero, setNumero] = useState("")
  const [tipo, setTipo] = useState("B")
  const [clienteId, setClienteId] = useState<number | null>(null)
  const [clienteNombre, setClienteNombre] = useState<string | null>(null)
  const [fecha, setFecha] = useState(hoy())
  const [vencimiento, setVencimiento] = useState("")
  const [estado, setEstado] = useState("pendiente")
  const [subtotal, setSubtotal] = useState("")
  const [iva, setIva] = useState("21")
  const [observaciones, setObservaciones] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (factura) {
      setNumero(factura.numero ?? "")
      setTipo(factura.tipo ?? "B")
      setClienteId(factura.cliente_id)
      setClienteNombre(factura.cliente_nombre ?? null)
      setFecha(factura.fecha ?? hoy())
      setVencimiento(factura.fecha_vencimiento ?? "")
      setEstado(factura.estado ?? "pendiente")
      setSubtotal(factura.subtotal != null ? String(factura.subtotal) : "")
      setIva(factura.iva_porcentaje != null ? String(factura.iva_porcentaje) : "21")
      setObservaciones(factura.observaciones ?? "")
    } else {
      setNumero(""); setTipo("B"); setClienteId(null); setClienteNombre(null)
      setFecha(hoy()); setVencimiento(""); setEstado("pendiente")
      setSubtotal(""); setIva("21"); setObservaciones("")
    }
  }, [open, factura])

  // Vista previa del total (el backend lo recalcula igual: subtotal + IVA).
  const total = useMemo(() => {
    const s = Number(subtotal) || 0
    const i = Number(iva) || 0
    return s + (s * i) / 100
  }, [subtotal, iva])

  const money = (v: number) => "$ " + new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2 }).format(v)

  const guardar = async () => {
    if (saving) return
    if (!clienteId) { toast.error("Elegí el cliente de la factura"); return }
    if (!subtotal || Number(subtotal) <= 0) { toast.error("Cargá el importe (subtotal)"); return }
    setSaving(true)
    try {
      const body = {
        numero: numero.trim() || undefined,
        tipo,
        cliente_id: clienteId,
        fecha: fecha || undefined,
        fecha_vencimiento: vencimiento || null,
        estado,
        subtotal: Number(subtotal),
        iva_porcentaje: Number(iva) || 0,
        observaciones: observaciones.trim() || null,
      }
      if (factura) await api.facturas.update(factura.id, body)
      else await api.facturas.create(body)
      toast.success(factura ? "Factura actualizada" : "Factura creada")
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la factura")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-[680px] gap-5">
        <DialogHeader>
          <p className="text-[0.9375rem] font-semibold text-foreground-2">{factura ? "Editar factura" : "Nueva factura"}</p>
          <DialogTitle className={factura ? "ot-code !text-[1.75rem]" : "text-[1.75rem]"}>
            {factura ? factura.numero : "Cargar factura"}
          </DialogTitle>
          <DialogDescription className="sr-only">Formulario de factura emitida</DialogDescription>
        </DialogHeader>

        <div className="-mx-1 max-h-[60vh] overflow-y-auto px-1 py-1">
          <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
            <div className="sm:col-span-4">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Cliente</label>
              <ClienteSelector
                value={clienteId} nombre={clienteNombre}
                onSelect={(c) => { setClienteId(c?.id ?? null); setClienteNombre(c?.marca ?? null) }}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Tipo</label>
              <Select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                {["A", "B", "C", "X"].map((t) => <option key={t} value={t}>Factura {t}</option>)}
              </Select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">
                N° <span className="font-normal text-muted-foreground">· vacío = automático</span>
              </label>
              <Input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="FC-0001" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Fecha</label>
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Vencimiento</label>
              <Input type="date" value={vencimiento} onChange={(e) => setVencimiento(e.target.value)} />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Importe (sin IVA)</label>
              <Input type="number" step="0.01" inputMode="decimal" value={subtotal}
                onChange={(e) => setSubtotal(e.target.value)} placeholder="0.00" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">IVA %</label>
              <Select value={iva} onChange={(e) => setIva(e.target.value)}>
                {["21", "10.5", "0"].map((v) => <option key={v} value={v}>{v}%</option>)}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Estado</label>
              <Select value={estado} onChange={(e) => setEstado(e.target.value)}>
                <option value="pendiente">Pendiente de cobro</option>
                <option value="cobrada">Cobrada</option>
                <option value="anulada">Anulada</option>
              </Select>
            </div>

            {/* Total calculado */}
            <div className="sm:col-span-6 flex items-center justify-between rounded-2xl bg-subtle px-5 py-4">
              <span className="flex items-center gap-2 text-base font-semibold text-foreground-2">
                <Receipt className="size-5 text-lila" /> Total con IVA
              </span>
              <span className="font-display text-[1.875rem] font-bold tabular-nums text-foreground">{money(total)}</span>
            </div>

            <div className="sm:col-span-6">
              <label className="mb-2 block text-[0.9375rem] font-semibold text-foreground-2">Observaciones</label>
              <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2}
                placeholder="Notas de la factura…"
                className="w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40" />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={guardar} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Check />}
            {factura ? "Guardar cambios" : "Crear factura"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
