"use client"

import { useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { EnlaceHoja } from "@/components/enlace-hoja"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Pencil, Printer, Send, PackageCheck, AlertTriangle } from "lucide-react"
import { estadoRemitoBadge, type RemitoX } from "./remitos-table"

interface Props {
  remito: RemitoX
  onEdit: () => void
  onChanged: (remito: RemitoX) => void
}

function Dato({ label, value, ancho = false }: { label: string; value: React.ReactNode; ancho?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${ancho ? "col-span-2" : ""}`}>
      <span className="text-[0.9375rem] text-foreground-2">{label}</span>
      <span className="text-base font-semibold leading-snug text-foreground">{value || "—"}</span>
    </div>
  )
}

const COLUMNAS = "grid-cols-[minmax(0,1fr)_auto] min-[480px]:grid-cols-[minmax(0,1fr)_5.625rem_9.375rem]"

const cantidadTxt = (cantidad?: number | null, unidad?: string | null) =>
  cantidad != null ? `${cantidad.toLocaleString("es-AR")} ${unidad ?? ""}`.trim() : "—"

/**
 * Ficha de un remito (maqueta `Remitos.dc.html`, columna derecha): código +
 * estado, datos, ítems con lote y las acciones. Es el MISMO contenido en el
 * panel lateral de escritorio y en el diálogo del celular; el que lo monta le
 * pone `key={remito.id}` para que las advertencias de stock no pasen de un
 * remito a otro.
 */
export function RemitoDetalle({ remito, onEdit, onChanged }: Props) {
  const [warnings, setWarnings] = useState<string[]>([])
  const [despacharOpen, setDespacharOpen] = useState(false)
  const [entregarOpen, setEntregarOpen] = useState(false)

  /** Ejecutadas como onConfirm de ConfirmDialog: no envolver en try/catch, dejar que lancen. */
  const handleDespachar = async () => {
    setWarnings([])
    const res = (await api.remitos.despachar(remito.id)) as RemitoX
    setWarnings(res.warnings ?? [])
    onChanged(res)
    toast.success(`Remito ${remito.numero} despachado`)
  }

  const handleEntregado = async () => {
    const res = (await api.remitos.update(remito.id, { estado: "entregado" })) as RemitoX
    onChanged(res)
    toast.success(`Remito ${remito.numero} marcado como entregado`)
  }

  return (
    <div className="flex flex-col gap-[1.125rem]">
      {/* ── Código + estado ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 pr-10 lg:pr-0">
        <h2 className="ot-code !text-[1.625rem] leading-none">{remito.numero}</h2>
        {estadoRemitoBadge(remito.estado)}
      </div>

      {/* ── Datos ── */}
      <div className="grid grid-cols-2 gap-x-[1.125rem] gap-y-4">
        <Dato label="Cliente" value={remito.cliente_nombre ?? `Cliente #${remito.cliente_id}`} />
        <Dato
          label="Fecha"
          value={remito.fecha ? new Date(remito.fecha + "T00:00:00").toLocaleDateString("es-AR") : "—"}
        />
        <Dato label="Transporte" value={remito.transporte} ancho />
        <Dato label="Domicilio de entrega" value={remito.domicilio_entrega} ancho />
        <Dato label="Creado por" value={remito.creador_nombre} ancho />
        {remito.observaciones && <Dato label="Observaciones" value={remito.observaciones} ancho />}
      </div>

      {/* ── Ítems ── */}
      {remito.items.length === 0 ? (
        <p className="rounded-2xl bg-subtle px-4 py-6 text-center text-base text-foreground-2">Sin ítems</p>
      ) : (
        <div>
          <div
            className={`hidden gap-3 border-y border-border py-3 text-sm font-semibold text-muted-foreground min-[480px]:grid ${COLUMNAS}`}
          >
            <span>Descripción</span>
            <span className="text-right">Cantidad</span>
            <span>Lote</span>
          </div>
          <ul>
            {remito.items.map((item) => (
              <li
                key={item.id}
                className={`grid items-center gap-x-3 gap-y-1 border-b border-border py-3 last:border-0 ${COLUMNAS}`}
              >
                <span className="min-w-0 text-base font-semibold leading-snug text-foreground">
                  {item.descripcion ?? "—"}
                  {item.orden_numero && <span className="ot-code mt-0.5 block !text-sm">{item.orden_numero}</span>}
                </span>
                <span className="text-right text-base font-bold tabular-nums text-foreground">
                  {cantidadTxt(item.cantidad, item.unidad)}
                </span>
                <span className="col-span-2 font-mono text-[0.9375rem] text-foreground-2 min-[480px]:col-span-1">
                  {item.lote ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── Warnings de stock al despachar ── */}
      {warnings.length > 0 && (
        <div className="space-y-1.5 rounded-2xl bg-warn-soft px-4 py-3.5">
          <p className="flex items-center gap-2 text-base font-semibold text-warn">
            <AlertTriangle className="size-5" /> Despachado con advertencias de stock
          </p>
          {warnings.map((w, i) => (
            <p key={i} className="text-[0.9375rem] text-warn">• {w}</p>
          ))}
        </div>
      )}

      {/* ── Acciones ── */}
      <div className="flex flex-wrap gap-2.5">
        <Button asChild variant="outline" className="flex-1">
          <EnlaceHoja tipo="remitos" id={remito.id}>
            <Printer /> Imprimir
          </EnlaceHoja>
        </Button>
        {remito.estado === "pendiente" && (
          <Button variant="soft" className="flex-1" onClick={onEdit}>
            <Pencil /> Editar
          </Button>
        )}
        {remito.estado === "pendiente" && (
          <Button className="flex-1" onClick={() => setDespacharOpen(true)}>
            <Send /> Despachar
          </Button>
        )}
        {remito.estado === "despachado" && (
          <Button className="flex-1" onClick={() => setEntregarOpen(true)}>
            <PackageCheck /> Marcar entregado
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={despacharOpen}
        onOpenChange={setDespacharOpen}
        title={`¿Despachar el remito ${remito.numero}?`}
        description="Se registrarán los egresos de stock vinculados a este remito."
        confirmLabel="Despachar"
        variant="default"
        onConfirm={handleDespachar}
      />
      <ConfirmDialog
        open={entregarOpen}
        onOpenChange={setEntregarOpen}
        title={`¿Marcar el remito ${remito.numero} como entregado?`}
        confirmLabel="Marcar entregado"
        variant="default"
        onConfirm={handleEntregado}
      />
    </div>
  )
}
