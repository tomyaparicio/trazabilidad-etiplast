"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente, EstadoPresupuesto } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Check, ChevronDown, Loader2, Plus, Search, Trash2 } from "lucide-react"
import { ESTADO_PRESUPUESTO, type PresupuestoRow } from "./presupuestos-table"

// ─── Helpers ───────────────────────────────────────────────────────────────

const fmtMoneda = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 })

function num(v: string | number | null | undefined): number {
  if (v == null || v === "") return 0
  const n = typeof v === "number" ? v : parseFloat(v)
  return isNaN(n) ? 0 : n
}

type ItemForm = {
  id?: number
  descripcion: string
  cantidad: string
  unidad: string
  precio_unitario: string
}

function emptyItem(): ItemForm {
  return { descripcion: "", cantidad: "", unidad: "un", precio_unitario: "" }
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label className="text-[0.9375rem] font-semibold text-foreground-2">{label}</label>
      {children}
    </div>
  )
}

// ─── Selector de cliente (patrón de orden-form-dialog) ─────────────────────

function ClienteSelector({ value, onSelect, initialName }: {
  value: number | null
  onSelect: (c: Cliente) => void
  initialName?: string
}) {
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
        className="flex h-12 cursor-pointer items-center gap-2 rounded-2xl border border-border bg-subtle px-4 transition-colors hover:border-foreground/30 focus-visible:border-ring focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen((o) => !o) }
          else if (e.key === "Escape") setOpen(false)
        }}
      >
        {value
          ? <span className="flex-1 truncate text-base font-semibold">{displayName}</span>
          : <span className="flex-1 text-base text-muted-foreground">Seleccionar marca...</span>
        }
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </div>
      {open && (
        <div className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl">
          <div className="p-2 border-b border-border">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus type="text" value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por marca o razón social..."
                className="h-11 w-full rounded-xl border border-border bg-subtle pl-10 pr-3 text-base outline-none focus:border-ring focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Buscando...
              </div>
            ) : results.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                {query ? "Sin resultados" : "Escribí para buscar"}
              </div>
            ) : (
              results.map((c) => (
                <button key={c.id} type="button"
                  onClick={() => { onSelect(c); setSelectedName(c.marca || c.razon_social || `#${c.id}`); setOpen(false); setQuery("") }}
                  className={`flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-subtle ${c.id === value ? "bg-subtle" : ""}`}
                >
                  {c.id === value && <Check className="size-4 shrink-0 text-lila" />}
                  <div>
                    <p className="text-base font-semibold">{c.marca || c.razon_social}</p>
                    {c.razon_social && c.marca && (
                      <p className="mt-0.5 text-sm text-muted-foreground">{c.razon_social}</p>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Dialog principal ──────────────────────────────────────────────────────

interface Props {
  /** null = crear nuevo */
  presupuesto: PresupuestoRow | null
  onClose: () => void
  onSaved: (p: PresupuestoRow) => void
}

export function PresupuestoFormDialog({ presupuesto, onClose, onSaved }: Props) {
  const editing = presupuesto != null

  const [tipoCliente, setTipoCliente] = useState<"cliente" | "prospecto">(
    presupuesto && !presupuesto.cliente_id && presupuesto.prospecto_nombre ? "prospecto" : "cliente"
  )
  const [clienteId, setClienteId] = useState<number | null>(presupuesto?.cliente_id ?? null)
  const [clienteNombre, setClienteNombre] = useState<string>(presupuesto?.cliente_nombre ?? "")
  const [prospectoNombre, setProspectoNombre] = useState(presupuesto?.prospecto_nombre ?? "")
  const [fecha, setFecha] = useState(presupuesto?.fecha ?? new Date().toISOString().split("T")[0])
  const [validezDias, setValidezDias] = useState(String(presupuesto?.validez_dias ?? 30))
  const [estado, setEstado] = useState<EstadoPresupuesto>(presupuesto?.estado ?? "borrador")
  const [moneda, setMoneda] = useState(presupuesto?.moneda ?? "ARS")
  const [condicionesPago, setCondicionesPago] = useState(presupuesto?.condiciones_pago ?? "")
  const [descuento, setDescuento] = useState(String(presupuesto?.descuento_porcentaje ?? 0))
  const [iva, setIva] = useState(String(presupuesto?.iva_porcentaje ?? 21))
  const [observaciones, setObservaciones] = useState(presupuesto?.observaciones ?? "")
  const [items, setItems] = useState<ItemForm[]>(
    presupuesto?.items?.length
      ? presupuesto.items.map((i) => ({
          id: i.id,
          descripcion: i.descripcion ?? "",
          cantidad: i.cantidad != null ? String(i.cantidad) : "",
          unidad: i.unidad ?? "un",
          precio_unitario: i.precio_unitario != null ? String(i.precio_unitario) : "",
        }))
      : [emptyItem()]
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  // Totales en vivo
  const totales = useMemo(() => {
    const subtotal = items.reduce((acc, i) => acc + num(i.cantidad) * num(i.precio_unitario), 0)
    const total = subtotal * (1 - num(descuento) / 100) * (1 + num(iva) / 100)
    return { subtotal, total }
  }, [items, descuento, iva])

  // Habilita el submit solo si los campos obligatorios están completos (misma regla que handleSubmit)
  const isValid =
    (tipoCliente === "cliente" ? !!clienteId : prospectoNombre.trim().length > 0) &&
    items.some((i) => i.descripcion.trim() || num(i.cantidad) > 0 || num(i.precio_unitario) > 0)

  const setItem = (idx: number, patch: Partial<ItemForm>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const handleSubmit = async () => {
    if (saving) return
    setError("")

    if (tipoCliente === "cliente" && !clienteId) {
      setError("Seleccioná un cliente o cambiá a prospecto")
      return
    }
    if (tipoCliente === "prospecto" && !prospectoNombre.trim()) {
      setError("Indicá el nombre del prospecto")
      return
    }
    const itemsValidos = items.filter((i) => i.descripcion.trim() || num(i.cantidad) > 0 || num(i.precio_unitario) > 0)
    if (itemsValidos.length === 0) {
      setError("Agregá al menos un ítem al presupuesto")
      return
    }

    const payload = {
      cliente_id: tipoCliente === "cliente" ? clienteId : null,
      prospecto_nombre: tipoCliente === "prospecto" ? prospectoNombre.trim() : null,
      fecha,
      validez_dias: parseInt(validezDias) || 30,
      estado,
      moneda,
      condiciones_pago: condicionesPago.trim() || null,
      descuento_porcentaje: num(descuento),
      iva_porcentaje: num(iva),
      observaciones: observaciones.trim() || null,
      items: itemsValidos.map((i) => ({
        ...(i.id != null ? { id: i.id } : {}),
        descripcion: i.descripcion.trim() || null,
        cantidad: num(i.cantidad),
        unidad: i.unidad.trim() || null,
        precio_unitario: num(i.precio_unitario),
      })),
    }

    setSaving(true)
    try {
      const saved = editing
        ? await api.presupuestos.update(presupuesto!.id, payload)
        : await api.presupuestos.create(payload)
      toast.success(editing ? "Presupuesto actualizado" : "Presupuesto creado")
      onSaved(saved as PresupuestoRow)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al guardar el presupuesto"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose() }}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b border-border px-5 py-5 pr-16 sm:px-6">
          <DialogTitle className="font-display text-[1.625rem] font-bold">
            {editing ? `Editar ${presupuesto!.numero}` : "Nuevo presupuesto"}
          </DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">

          {/* ── Cliente / Prospecto ── */}
          <div className="space-y-3">
            <div className="flex gap-2">
              {([
                { value: "cliente",   label: "Cliente existente" },
                { value: "prospecto", label: "Prospecto" },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTipoCliente(opt.value)}
                  aria-pressed={tipoCliente === opt.value}
                  className={`inline-flex h-11 items-center gap-2 rounded-full px-5 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tipoCliente === opt.value
                      ? "bg-nav-on text-nav-on-foreground"
                      : "bg-subtle text-foreground-2 hover:text-foreground"
                  }`}
                >
                  {tipoCliente === opt.value && <span aria-hidden className="size-2 rounded-full bg-nav-dot" />}
                  {opt.label}
                </button>
              ))}
            </div>
            {tipoCliente === "cliente" ? (
              <Field label="Cliente">
                <ClienteSelector
                  value={clienteId}
                  initialName={clienteNombre}
                  onSelect={(c) => { setClienteId(c.id); setClienteNombre(c.marca || c.razon_social || `#${c.id}`) }}
                />
              </Field>
            ) : (
              <Field label="Nombre del prospecto">
                <Input
                  value={prospectoNombre}
                  onChange={(e) => setProspectoNombre(e.target.value)}
                  placeholder="Cliente potencial aún no cargado…"
                />
              </Field>
            )}
          </div>

          {/* ── Datos generales ── */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Fecha">
              <Input type="date" value={fecha ?? ""} onChange={(e) => setFecha(e.target.value)} />
            </Field>
            <Field label="Validez (días)">
              <Input type="number" min={1} value={validezDias} onChange={(e) => setValidezDias(e.target.value)} />
            </Field>
            <Field label="Moneda">
              <Select value={moneda ?? "ARS"} onChange={(e) => setMoneda(e.target.value)}>
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </Select>
            </Field>
            <Field label="Estado">
              <Select value={estado} onChange={(e) => setEstado(e.target.value as EstadoPresupuesto)}>
                {(Object.keys(ESTADO_PRESUPUESTO) as EstadoPresupuesto[])
                  .filter((e) => e !== "convertido")
                  .map((e) => (
                    <option key={e} value={e}>{ESTADO_PRESUPUESTO[e].label}</option>
                  ))}
              </Select>
            </Field>
          </div>

          {/* ── Ítems ── */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-[1.3125rem] font-bold">Ítems</h3>
              <Button
                type="button" variant="soft"
                onClick={() => setItems((prev) => [...prev, emptyItem()])}
              >
                <Plus /> Agregar ítem
              </Button>
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-3 rounded-3xl bg-subtle p-4 sm:grid-cols-[1fr_1fr_1fr] sm:p-5">
                  <Field label="Descripción" className="col-span-2 sm:col-span-3">
                    <Input
                      value={item.descripcion}
                      onChange={(e) => setItem(idx, { descripcion: e.target.value })}
                      placeholder="Descripción del ítem…"
                      className="bg-card"
                    />
                  </Field>
                  <Field label="Cantidad">
                    <Input
                      type="number" min={0} step="any" inputMode="decimal"
                      value={item.cantidad}
                      onChange={(e) => setItem(idx, { cantidad: e.target.value })}
                      className="bg-card tabular-nums"
                    />
                  </Field>
                  <Field label="Unidad">
                    <Input
                      value={item.unidad}
                      onChange={(e) => setItem(idx, { unidad: e.target.value })}
                      placeholder="un"
                      className="bg-card"
                    />
                  </Field>
                  <Field label="P. unitario" className="col-span-2 sm:col-span-1">
                    <Input
                      type="number" min={0} step="any" inputMode="decimal"
                      value={item.precio_unitario}
                      onChange={(e) => setItem(idx, { precio_unitario: e.target.value })}
                      className="bg-card tabular-nums"
                    />
                  </Field>
                  <div className="col-span-2 flex items-center justify-between gap-3 border-t border-border pt-3 sm:col-span-3">
                    <p className="text-base text-foreground-2">
                      Subtotal{" "}
                      <span className="text-[1.0625rem] font-bold tabular-nums text-foreground">
                        {fmtMoneda.format(num(item.cantidad) * num(item.precio_unitario))}
                      </span>
                    </p>
                    <Button
                      type="button" variant="ghost" size="icon"
                      onClick={() => setItems((prev) => prev.length > 1 ? prev.filter((_, i) => i !== idx) : [emptyItem()])}
                      aria-label="Eliminar ítem"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── Totales ── */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Descuento (%)">
                <Input type="number" min={0} max={100} step="any" inputMode="decimal" value={descuento} onChange={(e) => setDescuento(e.target.value)} className="tabular-nums" />
              </Field>
              <Field label="IVA (%)">
                <Input type="number" min={0} step="any" inputMode="decimal" value={iva} onChange={(e) => setIva(e.target.value)} className="tabular-nums" />
              </Field>
            </div>
            <div className="space-y-2.5 rounded-3xl bg-subtle p-5">
              <div className="flex items-baseline justify-between gap-3 text-base">
                <span className="text-foreground-2">Subtotal</span>
                <span className="font-semibold tabular-nums">{fmtMoneda.format(totales.subtotal)}</span>
              </div>
              <div className="text-base text-foreground-2">Desc. {num(descuento)}% · IVA {num(iva)}%</div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
                <span className="text-[1.0625rem] font-bold">Total</span>
                <span className="font-display text-[1.625rem] font-bold tabular-nums">{fmtMoneda.format(totales.total)}</span>
              </div>
            </div>
          </div>

          {/* ── Condiciones / Observaciones ── */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Condiciones de pago">
              <Input
                value={condicionesPago}
                onChange={(e) => setCondicionesPago(e.target.value)}
                placeholder="Ej: 50% anticipo, saldo contra entrega"
               
              />
            </Field>
            <Field label="Observaciones">
              <Input
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                placeholder="Notas internas o para el cliente…"
               
              />
            </Field>
          </div>

          {error && (
            <p className="rounded-2xl bg-bad-soft px-4 py-3 text-base font-semibold text-bad">{error}</p>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t border-border px-5 py-4 sm:px-6">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !isValid}>
            {saving && <Loader2 className="animate-spin" />}
            {editing ? "Guardar cambios" : "Crear presupuesto"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
