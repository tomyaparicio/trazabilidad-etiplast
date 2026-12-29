"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Remito, EstadoRemito } from "@/lib/api/types"
import { EnlaceHoja } from "@/components/enlace-hoja"
import { Button } from "@/components/ui/button"
import { usePermisos } from "@/components/permisos-provider"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Pagination } from "@/components/ui/pagination"
import { EmptyState } from "@/components/ui/empty-state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  Truck, Plus, Search, Pencil, Trash2, Printer, AlertTriangle, RefreshCw,
} from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { RemitoFormDialog } from "./remito-form-dialog"
import { RemitoDetailDialog } from "./remito-detail-dialog"
import { RemitoDetalle } from "./remito-detalle"

// ─── Tipos extendidos (el backend devuelve más campos que el tipo base) ─────

export type RemitoX = Remito & {
  cliente_nombre?: string | null
  cliente_razon_social?: string | null
  cliente_cuit?: string | null
  creador_nombre?: string | null
  created_at?: string | null
  updated_at?: string | null
  warnings?: string[]
}

// ─── Helpers de estado ─────────────────────────────────────────────────────

const ESTADOS: { value: EstadoRemito | ""; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "pendiente", label: "Pendiente" },
  { value: "despachado", label: "Despachado" },
  { value: "entregado", label: "Entregado" },
  { value: "anulado", label: "Anulado" },
]

const ESTADO_REMITO: Record<EstadoRemito, { label: string; variant: "warn" | "info" | "ok" | "bad" }> = {
  pendiente: { label: "Pendiente", variant: "warn" },
  despachado: { label: "Despachado", variant: "info" },
  entregado: { label: "Entregado", variant: "ok" },
  anulado: { label: "Anulado", variant: "bad" },
}

export function estadoRemitoBadge(estado: EstadoRemito) {
  const s = ESTADO_REMITO[estado]
  return <Badge variant={s?.variant ?? "neutral"}>{s?.label ?? estado}</Badge>
}

const ICONO_BTN =
  "grid size-11 shrink-0 place-items-center rounded-full border border-border text-foreground-2 transition-colors hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

// ─── Componente principal ──────────────────────────────────────────────────

export function RemitosTable() {
  const { can } = usePermisos()
  const [remitos, setRemitos] = useState<RemitoX[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [estadoFilter, setEstadoFilter] = useState<EstadoRemito | "">("")
  const [loading, setLoading] = useState(true)

  const [formOpen, setFormOpen] = useState(false)
  const [editRemito, setEditRemito] = useState<RemitoX | null>(null)
  const [detailRemito, setDetailRemito] = useState<RemitoX | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RemitoX | null>(null)
  const [error, setError] = useState("")

  // Escritorio: lista + panel de detalle a la derecha (maqueta). Debajo de `lg`
  // el detalle es un diálogo, o sea dos pasos: lista → ficha.
  const [esEscritorio, setEsEscritorio] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)")
    const sync = () => setEsEscritorio(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

  const PER_PAGE = 20

  const fetchRemitos = useCallback(async (p: number, s: string, estado: string) => {
    setLoading(true)
    setError("")
    try {
      const params: { page: number; per_page: number; search?: string; estado?: string } = {
        page: p,
        per_page: PER_PAGE,
      }
      if (s) params.search = s
      if (estado) params.estado = estado
      const res = await api.remitos.list(params)
      setRemitos(res.data as RemitoX[])
      setTotal(res.total)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : "No se pudieron cargar los remitos")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchRemitos(1, search, estadoFilter)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); fetchRemitos(1, search, estadoFilter) }, 300)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, estadoFilter])

  const goToPage = (p: number) => {
    setPage(p)
    fetchRemitos(p, search, estadoFilter)
  }

  const handleSaved = (remito: RemitoX) => {
    if (editRemito) {
      setRemitos((prev) => prev.map((r) => (r.id === remito.id ? remito : r)))
    } else {
      setRemitos((prev) => [remito, ...prev])
      setTotal((t) => t + 1)
    }
    setEditRemito(null)
    setFormOpen(false)
  }

  const handleChanged = (remito: RemitoX) => {
    setRemitos((prev) => prev.map((r) => (r.id === remito.id ? remito : r)))
    setDetailRemito(remito)
  }

  // El remito del panel: el elegido si sigue en la lista; si no, el primero.
  const panelRemito = esEscritorio
    ? remitos.find((r) => r.id === detailRemito?.id) ?? remitos[0] ?? null
    : null

  const handleEdit = (remito: RemitoX) => {
    setEditRemito(remito)
    setFormOpen(true)
  }

  const columns: ColumnDef<RemitoX>[] = [
    {
      key: "numero", movil: "sub",
      header: "Número",
      skeleton: <div className="h-4 w-24 rounded-full bg-skeleton animate-pulse" />,
      cell: (r) => (
        <span className={`ot-code ${esEscritorio && panelRemito?.id === r.id ? "rounded-full bg-lila-soft px-2.5 py-1" : ""}`}>
          {r.numero}
        </span>
      ),
    },
    {
      key: "cliente", movil: "titulo",
      header: "Cliente",
      skeleton: <div className="h-4 w-40 rounded-full bg-skeleton animate-pulse" />,
      cell: (r) => (
        <span className="font-bold text-foreground">
          {r.cliente_nombre ?? `Cliente #${r.cliente_id}`}
        </span>
      ),
    },
    {
      key: "fecha", movil: "sub",
      header: "Fecha",
      skeleton: <div className="h-4 w-20 rounded-full bg-skeleton animate-pulse" />,
      cell: (r) => (
        <span className="text-foreground-2">
          {r.fecha ? new Date(r.fecha + "T00:00:00").toLocaleDateString("es-AR") : "—"}
        </span>
      ),
    },
    {
      key: "estado", movil: "aparte",
      header: "Estado",
      skeleton: <div className="h-[1.875rem] w-24 rounded-full bg-skeleton animate-pulse" />,
      cell: (r) => estadoRemitoBadge(r.estado),
    },
    {
      key: "items",
      header: "Ítems",
      skeleton: <div className="h-4 w-8 rounded-full bg-skeleton animate-pulse" />,
      cell: (r) => (
        <span className="font-bold tabular-nums text-foreground">{r.items?.length ?? 0}</span>
      ),
    },
    {
      key: "acciones",
      header: "",
      cellClassName: "md:w-[10.625rem]",
      cell: (r) => (
        <div
          className="flex items-center justify-end gap-2"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <EnlaceHoja
            tipo="remitos"
            id={r.id}
            className={ICONO_BTN}
            title="Imprimir"
            aria-label={`Imprimir remito ${r.numero}`}
          >
            <Printer className="size-5" />
          </EnlaceHoja>
          {r.estado === "pendiente" && (
            <>
              <button
                onClick={() => handleEdit(r)}
                className={ICONO_BTN}
                title="Editar"
                aria-label={`Editar remito ${r.numero}`}
              >
                <Pencil className="size-5" />
              </button>
              <button
                onClick={() => setDeleteTarget(r)}
                className={`${ICONO_BTN} hover:border-bad hover:bg-bad-soft hover:text-bad`}
                title="Eliminar (solo admin)"
                aria-label={`Eliminar remito ${r.numero}`}
              >
                <Trash2 className="size-5" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ]

  return (
    <PageContainer>

      {/* ── Header ── */}
      <PageHeader
        title="Remitos"
        subtitle={`${total} remito${total !== 1 ? "s" : ""} registrado${total !== 1 ? "s" : ""}`}
        cargando={loading && total === 0}
        actions={
          can("remitos:crear") ? (
            <Button size="lg" onClick={() => { setEditRemito(null); setFormOpen(true) }}>
              <Plus className="size-5" />
              Nuevo Remito
            </Button>
          ) : undefined
        }
      />

      {/* ── Filtros ── */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Buscar por número o cliente…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full border-transparent bg-card pl-12 shadow-card"
          />
        </div>

        <div
          role="group"
          aria-label="Filtrar por estado"
          className="sin-barra flex max-w-full gap-1 overflow-x-auto rounded-full bg-card p-[0.3125rem] shadow-card"
        >
          {ESTADOS.map(({ value, label }) => {
            const activo = estadoFilter === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => setEstadoFilter(value as EstadoRemito | "")}
                aria-pressed={activo}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activo ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:text-foreground"
                }`}
              >
                {activo && <span className="size-2 rounded-full bg-nav-dot" aria-hidden />}
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Lista + panel de detalle ── */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_27.5rem]">
        <div className="min-w-0">
          {error ? (
            <EmptyState
              icon={<AlertTriangle className="size-7 text-bad" strokeWidth={1.75} />}
              title="No se pudieron cargar los remitos"
              description={error}
              action={
                <Button onClick={() => fetchRemitos(page, search, estadoFilter)}>
                  <RefreshCw className="size-4" />
                  Reintentar
                </Button>
              }
            />
          ) : (
            <DataTable
              columns={columns}
              data={remitos}
              loading={loading}
              keyExtractor={(r) => r.id}
              onRowClick={setDetailRemito}
              emptyIcon={<Truck className="size-7" strokeWidth={1.75} />}
              emptyTitle="No hay remitos"
              emptyDescription="Creá el primer remito de entrega"
              skeletonRows={8}
            >
              <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={goToPage} />
            </DataTable>
          )}
        </div>

        {esEscritorio && (
          <aside className="rounded-3xl bg-card p-6 shadow-card dark:border dark:border-border">
            {panelRemito ? (
              <RemitoDetalle
                key={panelRemito.id}
                remito={panelRemito}
                onEdit={() => handleEdit(panelRemito)}
                onChanged={handleChanged}
              />
            ) : loading ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-6 w-28 rounded-full" />
                  <Skeleton className="h-7 w-24 rounded-full" />
                </div>
                {["w-4/5", "w-3/5", "w-2/3"].map((ancho) => (
                  <div key={ancho} className="space-y-2.5">
                    <Skeleton className="h-3.5 w-24 rounded-full" />
                    <Skeleton className={`h-4 ${ancho} rounded-full`} />
                  </div>
                ))}
                <Skeleton className="h-20 w-full" />
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 px-2 py-12 text-center">
                <div className="flex size-16 items-center justify-center rounded-full bg-subtle text-muted-foreground">
                  <Truck className="size-7" strokeWidth={1.75} />
                </div>
                <p className="text-lg font-semibold text-foreground">Sin remito para mostrar</p>
                <p className="text-base text-foreground-2">Cuando haya remitos, el detalle del elegido aparece acá.</p>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* ── Dialogs ── */}
      <RemitoFormDialog
        open={formOpen}
        onOpenChange={(o) => { setFormOpen(o); if (!o) setEditRemito(null) }}
        remito={editRemito}
        onSaved={handleSaved}
      />
      {!esEscritorio && detailRemito && (
        <RemitoDetailDialog
          remito={detailRemito}
          open={!!detailRemito}
          onOpenChange={(o) => { if (!o) setDetailRemito(null) }}
          onEdit={() => { handleEdit(detailRemito); setDetailRemito(null) }}
          onChanged={handleChanged}
        />
      )}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}
        title={`¿Eliminar el remito ${deleteTarget?.numero ?? ""}?`}
        description="Deja de verse en el sistema, pero queda guardado."
        confirmLabel="Eliminar"
        variant="destructive"
        onConfirm={async () => {
          if (!deleteTarget) return
          await api.remitos.delete(deleteTarget.id)
          setRemitos((prev) => prev.filter((r) => r.id !== deleteTarget.id))
          setTotal((t) => t - 1)
          toast.success(`Remito ${deleteTarget.numero} eliminado`)
        }}
      />
    </PageContainer>
  )
}
