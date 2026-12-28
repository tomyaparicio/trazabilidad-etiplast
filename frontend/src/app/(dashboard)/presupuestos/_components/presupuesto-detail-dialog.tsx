"use client"

import { useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { EstadoPresupuesto, OrdenTrabajo } from "@/lib/api/types"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { EnlaceHoja } from "@/components/enlace-hoja"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  ArrowRight, CheckCircle2, FileText, List, Loader2, Pencil, Printer, type LucideIcon,
} from "lucide-react"
import {
  ESTADO_PRESUPUESTO, estadoPresupuestoBadge, fmtImporte, type PresupuestoRow,
} from "./presupuestos-table"

// ─── Helpers ───────────────────────────────────────────────────────────────

const fmtFecha = (d?: string | null) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : null

function Field({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "") return null
  return (
    <div className="space-y-1">
      <p className="text-[0.9375rem] text-foreground-2">{label}</p>
      <p className="text-[1.0625rem] font-semibold text-foreground">{value}</p>
    </div>
  )
}

/** Tarjeta del detalle (mockup `.ch`): ícono en círculo suave + título + contenido. */
function Seccion({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-subtle p-5 sm:p-6">
      <h3 className="mb-4 flex items-center gap-3 font-display text-[1.3125rem] font-bold text-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-card text-lila">
          <Icon className="size-[1.1875rem]" />
        </span>
        {title}
      </h3>
      {children}
    </section>
  )
}

// ─── Dialog ────────────────────────────────────────────────────────────────

interface Props {
  presupuesto: PresupuestoRow | null
  onClose: () => void
  onEdit: (p: PresupuestoRow) => void
  onUpdated: (p: PresupuestoRow) => void
  /** Se llama después de una conversión exitosa para refrescar el listado */
  onConverted: () => void
}

export function PresupuestoDetailDialog({ presupuesto, onClose, onEdit, onUpdated, onConverted }: Props) {
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [confirmConvertirOpen, setConfirmConvertirOpen] = useState(false)
  const [error, setError] = useState("")
  const [ordenCreada, setOrdenCreada] = useState<OrdenTrabajo | null>(null)

  if (!presupuesto) return null

  const p = presupuesto
  const convertido = p.estado === "convertido"

  const handleEstadoChange = async (nuevo: EstadoPresupuesto) => {
    if (nuevo === p.estado) return
    setError("")
    setCambiandoEstado(true)
    try {
      const updated = await api.presupuestos.update(p.id, { estado: nuevo })
      onUpdated(updated as PresupuestoRow)
      toast.success("Estado actualizado")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al cambiar el estado"
      setError(msg)
      toast.error(msg)
    } finally {
      setCambiandoEstado(false)
    }
  }

  /** Ejecutada como onConfirm de ConfirmDialog: no envolver en try/catch, dejar que lance. */
  const handleConvertir = async () => {
    const orden = await api.presupuestos.convertir(p.id) as unknown as OrdenTrabajo
    setOrdenCreada(orden)
    onUpdated({ ...p, estado: "convertido", orden_trabajo_id: orden.id })
    onConverted()
    toast.success(`Orden de trabajo ${orden.numero} creada`)
  }

  const handleClose = () => {
    setOrdenCreada(null)
    setError("")
    setConfirmConvertirOpen(false)
    onClose()
  }

  const items = p.items ?? []

  return (
    <>
    <Dialog open onOpenChange={(o) => { if (!o && !cambiandoEstado) handleClose() }}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] max-w-4xl flex-col gap-4 overflow-y-auto sm:max-w-4xl">

        {/* ── Encabezado: código + estado + acciones ── */}
        <DialogHeader className="gap-4 pr-12 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <span className="font-mono text-[1.875rem] font-medium leading-none tracking-tight text-foreground sm:text-[2.5rem]">
              {p.numero}
            </span>
            {estadoPresupuestoBadge(p.estado)}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="outline">
              <EnlaceHoja tipo="presupuestos" id={p.id}>
                <Printer /> Imprimir
              </EnlaceHoja>
            </Button>
            {!convertido && (
              <Button onClick={() => onEdit(p)}>
                <Pencil /> Editar
              </Button>
            )}
          </div>
          <DialogTitle className="sr-only">Detalle del presupuesto {p.numero}</DialogTitle>
        </DialogHeader>

        {/* ── Orden creada (resultado de conversión) ── */}
        {ordenCreada && (
          <div className="flex items-start gap-3 rounded-3xl bg-ok-soft px-5 py-4">
            <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-ok" />
            <div className="text-base">
              <p className="font-bold text-ok">
                Orden de trabajo {ordenCreada.numero} creada
              </p>
              <p className="mt-0.5 text-foreground-2">
                El presupuesto quedó marcado como convertido.{" "}
                <Link href="/ordenes" className="inline-flex items-center gap-1 font-semibold text-lila hover:underline">
                  Ver órdenes <ArrowRight className="size-4" />
                </Link>
              </p>
            </div>
          </div>
        )}

        {/* ── Datos generales ── */}
        <Seccion icon={FileText} title="Datos Generales">
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label={p.cliente_id ? "Cliente" : "Prospecto"}
              value={p.cliente_nombre ?? p.prospecto_nombre ?? "—"}
            />
            <Field label="Fecha" value={fmtFecha(p.fecha)} />
            <Field label="Validez" value={p.validez_dias != null ? `${p.validez_dias} días` : null} />
            <Field label="Moneda" value={p.moneda} />
            <Field label="Condiciones de pago" value={p.condiciones_pago} />
            <Field label="Creado por" value={p.creador_nombre} />
          </div>
        </Seccion>

        {/* ── Ítems ── */}
        <Seccion icon={List} title="Ítems">
          {items.length === 0 ? (
            <p className="text-base text-foreground-2">Sin ítems cargados.</p>
          ) : (
            <>
              {/* Escritorio: tabla */}
              <table className="hidden w-full text-base md:table">
                <thead>
                  <tr className="border-b border-border text-sm font-semibold text-muted-foreground">
                    <th className="py-2 pr-3 text-left">Descripción</th>
                    <th className="px-3 py-2 text-right">Cantidad</th>
                    <th className="px-3 py-2 text-left">Unidad</th>
                    <th className="px-3 py-2 text-right">P. unitario</th>
                    <th className="py-2 pl-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className="border-b border-border last:border-0">
                      <td className="py-3.5 pr-3 font-semibold text-foreground">{item.descripcion ?? "—"}</td>
                      <td className="px-3 py-3.5 text-right tabular-nums">
                        {item.cantidad != null ? new Intl.NumberFormat("es-AR").format(item.cantidad) : "—"}
                      </td>
                      <td className="px-3 py-3.5 text-foreground-2">{item.unidad ?? "—"}</td>
                      <td className="px-3 py-3.5 text-right tabular-nums">
                        {item.precio_unitario != null ? fmtImporte(item.precio_unitario, p.moneda) : "—"}
                      </td>
                      <td className="py-3.5 pl-3 text-right font-bold tabular-nums">
                        {item.subtotal != null ? fmtImporte(item.subtotal, p.moneda) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Celular: una tarjeta por ítem */}
              <ul className="divide-y divide-border md:hidden">
                {items.map((item) => (
                  <li key={item.id} className="space-y-1.5 py-3.5 first:pt-0 last:pb-0">
                    <p className="text-base font-semibold text-foreground">{item.descripcion ?? "—"}</p>
                    <p className="text-[0.9375rem] text-foreground-2">
                      {item.cantidad != null ? new Intl.NumberFormat("es-AR").format(item.cantidad) : "—"} {item.unidad ?? ""}
                      {" × "}
                      {item.precio_unitario != null ? fmtImporte(item.precio_unitario, p.moneda) : "—"}
                    </p>
                    <p className="text-[1.0625rem] font-bold tabular-nums text-foreground">
                      {item.subtotal != null ? fmtImporte(item.subtotal, p.moneda) : "—"}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Seccion>

        {/* ── Observaciones + Totales ── */}
        <div className="grid gap-4 md:grid-cols-[1fr_minmax(0,22rem)]">
          {p.observaciones ? (
            <section className="rounded-3xl bg-subtle p-5 sm:p-6">
              <p className="mb-2 text-sm font-semibold text-muted-foreground">Observaciones</p>
              <p className="text-[1.0625rem] leading-relaxed text-foreground">{p.observaciones}</p>
            </section>
          ) : <span className="hidden md:block" />}

          <section className="space-y-2.5 rounded-3xl bg-subtle p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-3 text-base">
              <span className="text-foreground-2">Subtotal</span>
              <span className="font-semibold tabular-nums">
                {p.subtotal != null ? fmtImporte(p.subtotal, p.moneda) : "—"}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-base">
              <span className="text-foreground-2">
                Desc. {p.descuento_porcentaje ?? 0}% · IVA {p.iva_porcentaje ?? 0}%
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
              <span className="text-[1.0625rem] font-bold">Total</span>
              <span className="font-display text-[2rem] font-normal tabular-nums text-foreground">
                {p.total != null ? fmtImporte(p.total, p.moneda) : "—"}
              </span>
            </div>
          </section>
        </div>

        {error && (
          <p className="rounded-2xl bg-bad-soft px-4 py-3 text-base font-semibold text-bad">{error}</p>
        )}

        {/* ── Estado + conversión ── */}
        <section className="flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-subtle p-5 sm:p-6">
          <div className="w-full space-y-2 sm:w-72">
            <p className="flex items-center gap-2 text-[0.9375rem] font-semibold text-foreground-2">
              Estado
              {cambiandoEstado && <Loader2 className="size-4 animate-spin" />}
            </p>
            <Select
              value={p.estado}
              disabled={convertido || cambiandoEstado}
              onChange={(e) => handleEstadoChange(e.target.value as EstadoPresupuesto)}
              aria-label="Cambiar estado del presupuesto"
            >
              {(Object.keys(ESTADO_PRESUPUESTO) as EstadoPresupuesto[])
                .filter((e) => e !== "convertido" || convertido)
                .map((e) => (
                  <option key={e} value={e}>{ESTADO_PRESUPUESTO[e].label}</option>
                ))}
            </Select>
          </div>

          {convertido ? (
            <Link
              href="/ordenes"
              className="inline-flex min-h-12 items-center gap-2 text-base font-semibold text-lila hover:underline"
            >
              <FileText className="size-5" /> Ver orden de trabajo <ArrowRight className="size-4" />
            </Link>
          ) : (
            <Button onClick={() => setConfirmConvertirOpen(true)} className="w-full sm:w-auto">
              <ArrowRight />
              Convertir a Orden de Trabajo
            </Button>
          )}
        </section>
      </DialogContent>
    </Dialog>

    <ConfirmDialog
      open={confirmConvertirOpen}
      onOpenChange={setConfirmConvertirOpen}
      title={`Convertir ${p.numero} a orden de trabajo`}
      description="Esta acción no se puede deshacer: el presupuesto quedará bloqueado para edición y se creará una nueva orden de trabajo en borrador."
      confirmLabel="Convertir"
      variant="default"
      onConfirm={handleConvertir}
    />
    </>
  )
}
