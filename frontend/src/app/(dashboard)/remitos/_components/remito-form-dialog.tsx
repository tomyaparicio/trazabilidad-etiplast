"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente, OrdenTrabajo } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Loader2, Plus, Trash2, Search, ChevronDown, Check } from "lucide-react"
import type { RemitoX } from "./remitos-table"

// ─── Tipos ─────────────────────────────────────────────────────────────────

type ItemForm = {
  orden_trabajo_id: number | null
  descripcion: string
  cantidad: number | null
  unidad: string
  lote: string
}

function emptyItem(): ItemForm {
  return { orden_trabajo_id: null, descripcion: "", cantidad: null, unidad: "un", lote: "" }
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label className="text-[0.9375rem] font-semibold text-foreground-2">{label}</label>
      {children}
    </div>
  )
}

// ─── Selector de cliente (patrón orden-form-dialog) ────────────────────────

function ClienteSelector({ value, onSelect, initialName }: { value: number | null; onSelect: (c: Cliente) => void; initialName?: string }) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Cliente[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedName, setSelectedName] = useState<string>(initialName ?? "")
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (initialName) setSelectedName(initialName)
  }, [initialName])

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  useEffect(() => {
    if (!query.trim()) { setResults([]); return }
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.clientes.list({ search: query, per_page: 10 })
        setResults((res.data as Cliente[]) ?? [])
      } catch { setResults([]) }
      finally { setLoading(false) }
    }, 250)
    return () => clearTimeout(t)
  }, [query])

  const displayName = selectedName || (value ? `Cliente #${value}` : "")

  return (
    <div ref={ref} className="relative">
      <div
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        tabIndex={0}
        className="flex h-12 cursor-pointer items-center gap-2 rounded-2xl border border-border bg-subtle px-4 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen((o) => !o) }
          else if (e.key === "Escape") setOpen(false)
        }}
      >
        {value
          ? <span className="flex-1 truncate text-base font-semibold text-foreground">{displayName}</span>
          : <span className="flex-1 text-base text-muted-foreground">Seleccionar cliente…</span>
        }
        <ChevronDown className="size-5 shrink-0 text-muted-foreground" />
      </div>
      {open && (
        <div className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-2xl border border-border bg-popover shadow-xl">
          <div className="border-b border-border p-2">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus type="text" value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por marca o razón social..."
                className="h-11 w-full rounded-xl border border-border bg-subtle pl-12 pr-3 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-4 text-sm text-foreground-2">
                <Loader2 className="size-4 animate-spin" /> Buscando...
              </div>
            ) : results.length === 0 ? (
              <div className="py-4 text-center text-sm text-foreground-2">
                {query ? "Sin resultados" : "Escribí para buscar"}
              </div>
            ) : results.map((c) => (
              <button key={c.id} type="button"
                onClick={() => { onSelect(c); setSelectedName(c.marca || c.razon_social || `#${c.id}`); setOpen(false); setQuery("") }}
                className={`flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-subtle ${c.id === value ? "bg-lila-soft" : ""}`}
              >
                {c.id === value && <Check className="size-4 shrink-0 text-lila" />}
                <div>
                  <p className="text-base font-semibold text-foreground">{c.marca || c.razon_social}</p>
                  {c.razon_social && c.marca && (
                    <p className="mt-0.5 text-sm text-foreground-2">{c.razon_social}</p>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Componente principal ──────────────────────────────────────────────────

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  remito: RemitoX | null
  onSaved: (remito: RemitoX) => void
}

export function RemitoFormDialog({ open, onOpenChange, remito, onSaved }: Props) {
  const [clienteId, setClienteId] = useState<number | null>(null)
  const [clienteName, setClienteName] = useState("")
  const [fecha, setFecha] = useState("")
  const [transporte, setTransporte] = useState("")
  const [domicilio, setDomicilio] = useState("")
  const [observaciones, setObservaciones] = useState("")
  const [items, setItems] = useState<ItemForm[]>([emptyItem()])
  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const fetchOrdenes = (cid: number) => {
    api.ordenes.list({ cliente_id: cid, estado: "completada", per_page: 100 })
      .then((res) => setOrdenes(res.data as OrdenTrabajo[]))
      .catch(() => {
        setOrdenes([])
        toast.error("No se pudieron cargar las órdenes del cliente")
      })
  }

  useEffect(() => {
    if (!open) return
    setError("")
    if (remito) {
      setClienteId(remito.cliente_id)
      setClienteName(remito.cliente_nombre ?? "")
      setFecha(remito.fecha ?? new Date().toISOString().split("T")[0])
      setTransporte(remito.transporte ?? "")
      setDomicilio(remito.domicilio_entrega ?? "")
      setObservaciones(remito.observaciones ?? "")
      setItems(
        remito.items.length > 0
          ? remito.items.map((i) => ({
              orden_trabajo_id: i.orden_trabajo_id,
              descripcion: i.descripcion ?? "",
              cantidad: i.cantidad,
              unidad: i.unidad ?? "un",
              lote: i.lote ?? "",
            }))
          : [emptyItem()]
      )
      if (remito.cliente_id) fetchOrdenes(remito.cliente_id)
    } else {
      setClienteId(null)
      setClienteName("")
      setFecha(new Date().toISOString().split("T")[0])
      setTransporte("")
      setDomicilio("")
      setObservaciones("")
      setItems([emptyItem()])
      setOrdenes([])
    }
  }, [open, remito])

  const handleSelectCliente = (c: Cliente) => {
    setClienteId(c.id)
    setClienteName(c.marca || c.razon_social || "")
    // Prefill domicilio de entrega y transporte desde la ficha del cliente
    const dom = [c.domicilio, c.localidad].filter(Boolean).join(", ")
    setDomicilio(dom)
    if (c.transporte) setTransporte(c.transporte)
    fetchOrdenes(c.id)
  }

  const updateItem = (i: number, patch: Partial<ItemForm>) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)))

  const handleSelectOrden = (i: number, value: string) => {
    const id = value === "" ? null : Number(value)
    if (id === null) {
      updateItem(i, { orden_trabajo_id: null })
      return
    }
    const ot = ordenes.find((o) => o.id === id)
    if (!ot) {
      updateItem(i, { orden_trabajo_id: id })
      return
    }
    setItems((prev) => prev.map((it, idx) => {
      if (idx !== i) return it
      return {
        ...it,
        orden_trabajo_id: id,
        // Prefill desde la OT elegida
        lote: ot.lote ?? it.lote,
        descripcion: it.descripcion || ot.troquelado_envase || `Producción ${ot.numero}`,
        cantidad: it.cantidad ?? ot.cantidad,
      }
    }))
  }

  const isValid = !!clienteId && items.some((i) => i.descripcion.trim() || i.orden_trabajo_id)

  const handleSubmit = async () => {
    if (saving) return
    if (!clienteId) { setError("Seleccioná un cliente"); return }
    const itemsValidos = items.filter((i) => i.descripcion.trim() || i.orden_trabajo_id)
    if (itemsValidos.length === 0) { setError("Agregá al menos un ítem con descripción u OT"); return }

    setSaving(true); setError("")
    try {
      const payload = {
        cliente_id: clienteId,
        fecha: fecha || undefined,
        transporte: transporte || null,
        domicilio_entrega: domicilio || null,
        observaciones: observaciones || null,
        items: itemsValidos.map((i) => ({
          orden_trabajo_id: i.orden_trabajo_id,
          descripcion: i.descripcion || null,
          cantidad: i.cantidad,
          unidad: i.unidad || null,
          lote: i.lote || null,
        })),
      }
      const saved = remito
        ? await api.remitos.update(remito.id, payload)
        : await api.remitos.create(payload)
      onSaved(saved as RemitoX)
      toast.success(remito ? "Remito actualizado" : "Remito creado")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al guardar"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && saving) return; onOpenChange(o) }}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">

        {/* ── Header ── */}
        <div className="shrink-0 px-5 pb-4 pt-5 pr-16 sm:px-6 sm:pt-6">
          <DialogTitle className="text-[1.75rem]">
            {remito ? `Editar ${remito.numero}` : "Nuevo Remito"}
          </DialogTitle>
          {clienteName && <p className="mt-1 text-base text-foreground-2">{clienteName}</p>}
          <DialogDescription className="sr-only">Formulario de remito de entrega</DialogDescription>
        </div>

        {/* ── Content ── */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-5 sm:px-6">

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Cliente" className="sm:col-span-2">
              <ClienteSelector value={clienteId} onSelect={handleSelectCliente} initialName={clienteName} />
            </Field>
            <Field label="Fecha">
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Transporte">
              <Input placeholder="Nombre del transporte" value={transporte}
                onChange={(e) => setTransporte(e.target.value)} />
            </Field>
            <Field label="Domicilio de entrega">
              <Input placeholder="Domicilio del cliente por defecto" value={domicilio}
                onChange={(e) => setDomicilio(e.target.value)} />
            </Field>
          </div>

          {/* ── Ítems ── */}
          <div>
            <h3 className="mb-3 font-display text-[1.3125rem] font-bold text-foreground">Ítems del remito</h3>
            <ul className="flex flex-col gap-3">
              {items.map((item, i) => (
                <li key={i} className="grid grid-cols-2 gap-3 rounded-2xl bg-subtle p-4 sm:grid-cols-[9.375rem_minmax(0,1fr)_6.25rem_5rem_9.375rem_2.75rem] sm:items-end">
                  <Field label="OT" className="col-span-2 sm:col-span-1">
                    <Select
                      value={item.orden_trabajo_id ?? ""}
                      onChange={(e) => handleSelectOrden(i, e.target.value)}
                      disabled={!clienteId}
                      aria-label={`Orden de trabajo del ítem ${i + 1}`}
                    >
                      <option value="">Texto libre</option>
                      {ordenes.map((o) => (
                        <option key={o.id} value={o.id}>{o.numero}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Descripción" className="col-span-2 sm:col-span-1">
                    <Input placeholder="Descripción de la mercadería" value={item.descripcion}
                      onChange={(e) => updateItem(i, { descripcion: e.target.value })} className="bg-card" />
                  </Field>
                  <Field label="Cant.">
                    <Input type="number" step="0.01" inputMode="decimal" placeholder="0" value={item.cantidad ?? ""}
                      onChange={(e) => updateItem(i, { cantidad: e.target.value === "" ? null : Number(e.target.value) })}
                      className="bg-card" />
                  </Field>
                  <Field label="Unidad">
                    <Input placeholder="un" value={item.unidad}
                      onChange={(e) => updateItem(i, { unidad: e.target.value })} className="bg-card" />
                  </Field>
                  <Field label="Lote" className="col-span-2 sm:col-span-1">
                    <Input placeholder="Lote" value={item.lote}
                      onChange={(e) => updateItem(i, { lote: e.target.value })} className="bg-card" />
                  </Field>
                  <div className="col-span-2 flex justify-end sm:col-span-1">
                    {items.length > 1 && (
                      <button type="button" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
                        className="grid size-11 place-items-center rounded-full border border-border text-foreground-2 transition-colors hover:border-bad hover:bg-bad-soft hover:text-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`Eliminar ítem ${i + 1}`}>
                        <Trash2 className="size-5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Button type="button" variant="soft" onClick={() => setItems((prev) => [...prev, emptyItem()])} className="mt-3">
              <Plus /> Agregar ítem
            </Button>
            {clienteId && ordenes.length === 0 && (
              <p className="mt-2 text-[0.9375rem] text-foreground-2">
                El cliente no tiene órdenes completadas — podés cargar los ítems como texto libre.
              </p>
            )}
          </div>

          <Field label="Observaciones">
            <textarea value={observaciones} placeholder="Notas del remito"
              onChange={(e) => setObservaciones(e.target.value)} rows={2}
              className="w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40" />
          </Field>

          {error && (
            <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-base font-semibold text-bad">{error}</p>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={saving || !isValid}>
            {saving && <Loader2 className="animate-spin" />}
            {remito ? "Guardar cambios" : "Crear remito"}
          </Button>
        </div>

      </DialogContent>
    </Dialog>
  )
}
