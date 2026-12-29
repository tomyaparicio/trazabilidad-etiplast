"use client"

import { useCallback, useEffect, useState } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { api } from "@/lib/api"
import type { StockItem, TipoStockItem } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { usePermisos } from "@/components/permisos-provider"
import { Plus, AlertTriangle } from "lucide-react"
import { StockTable } from "./_components/stock-table"
import { StockItemDialog } from "./_components/stock-item-dialog"

const TABS: { value: TipoStockItem; label: string }[] = [
  { value: "materia_prima",      label: "Materias primas" },
  { value: "producto_terminado", label: "Producto terminado" },
  { value: "insumo",             label: "Insumos" },
]

export default function StockPage() {
  const { can } = usePermisos()
  const [tab, setTab] = useState<TipoStockItem>("materia_prima")
  const [alertas, setAlertas] = useState<StockItem[]>([])
  const [nuevoOpen, setNuevoOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  const cargarAlertas = useCallback(() => {
    api.stock.alertas().then(setAlertas).catch(() => {})
  }, [])

  useEffect(() => {
    cargarAlertas()
  }, [cargarAlertas, refreshKey])

  const handleChanged = useCallback(() => setRefreshKey((k) => k + 1), [])

  return (
    <PageContainer>

      {/* ── Header ── */}
      <PageHeader
        title="Stock"
        subtitle="Materias primas, producto terminado e insumos"
        actions={
          can("stock:crear") ? (
            <Button onClick={() => setNuevoOpen(true)} className="w-full sm:w-auto">
              <Plus className="size-5" />
              Nuevo ítem
            </Button>
          ) : undefined
        }
      />

      {/* ── Banner de alertas de stock bajo mínimo ── */}
      {alertas.length > 0 && (
        <div className="flex items-center gap-4 rounded-3xl bg-card p-[1.125rem_1.5rem] shadow-card dark:border dark:border-border">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
            <AlertTriangle className="size-6" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[1.1875rem] font-bold text-foreground">
              {alertas.length} {alertas.length === 1 ? "ítem" : "ítems"} bajo stock mínimo
            </p>
            <p className="mt-0.5 flex flex-wrap font-mono text-[0.9375rem] font-medium text-lila">
              {alertas.slice(0, 4).map((a, i) => (
                <span key={a.id ?? i}>
                  {i > 0 && <i className="mr-2 not-italic text-muted-foreground">·</i>}
                  {a.codigo || a.nombre}
                </span>
              ))}
              {alertas.length > 4 && <span>…</span>}
            </p>
          </div>
        </div>
      )}

      {/* ── Tabla (con las pestañas por tipo y los filtros) ── */}
      <StockTable
        tipo={tab}
        refreshKey={refreshKey}
        onChanged={handleChanged}
        tabs={
          <div className="sin-barra flex max-w-full overflow-x-auto rounded-full bg-card p-[0.3125rem] shadow-card dark:border dark:border-border">
            {TABS.map((t) => {
              const activa = tab === t.value
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTab(t.value)}
                  aria-pressed={activa}
                  className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    activa ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:text-foreground"
                  }`}
                >
                  {activa && <span className="size-2 rounded-full bg-nav-dot" />}
                  {t.label}
                </button>
              )
            })}
          </div>
        }
      />

      {/* ── Dialog: nuevo ítem ── */}
      <StockItemDialog
        open={nuevoOpen}
        item={null}
        tipoInicial={tab}
        onClose={() => setNuevoOpen(false)}
        onSaved={() => {
          setNuevoOpen(false)
          handleChanged()
        }}
      />
    </PageContainer>
  )
}
