"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "@/lib/api"
import { useAlAbrir } from "@/lib/al-abrir"
import type { EstadoPresupuesto, Presupuesto } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { usePermisos } from "@/components/permisos-provider"
import { Badge } from "@/components/ui/badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Pagination } from "@/components/ui/pagination"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  AlertTriangle, ChevronRight, FileText, Plus, RefreshCw, Search, X,
} from "lucide-react"
import { PresupuestoFormDialog } from "./presupuesto-form-dialog"
import { PresupuestoDetailDialog } from "./presupuesto-detail-dialog"

/** El backend devuelve cliente_nombre/creador_nombre — el tipo base aún no los expone */
export type PresupuestoRow = Presupuesto & {
  cliente_nombre?: string | null
  creador_nombre?: string | null
  created_at?: string | null
  updated_at?: string | null
}

type VarianteEstado = "ok" | "warn" | "bad" | "info" | "neutral" | "lleno"

export const ESTADO_PRESUPUESTO: Record<EstadoPresupuesto, { label: string; variant: VarianteEstado }> = {
  borrador:   { label: "Borrador",   variant: "neutral" },
  enviado:    { label: "Enviado",    variant: "info" },
  aprobado:   { label: "Aprobado",   variant: "ok" },
  rechazado:  { label: "Rechazado",  variant: "bad" },
  vencido:    { label: "Vencido",    variant: "warn" },
  convertido: { label: "Convertido", variant: "lleno" },
}

export function estadoPresupuestoBadge(estado: EstadoPresupuesto) {
  const s = ESTADO_PRESUPUESTO[estado] ?? { label: estado, variant: "neutral" as const }
  return <Badge variant={s.variant}>{s.label}</Badge>
}

const fmtARS = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 })
const fmtUSD = new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", minimumFractionDigits: 2 })

/** Importe en la moneda del presupuesto (ARS por defecto): «$ 1.200,00» / «US$ 1.275,00». */
export const fmtImporte = (v: number, moneda?: string | null) => (moneda === "USD" ? fmtUSD : fmtARS).format(v)

const fmtFecha = (d?: string | null) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—"

const skel = (w: string) => <div className={`h-3 ${w} animate-pulse rounded-full bg-skeleton`} />

const COLUMNS: ColumnDef<PresupuestoRow>[] = [
  {
    key: "numero", movil: "sub",
    header: "Número",
    skeleton: skel("w-20"),
    cell: (p) => <span className="ot-code">{p.numero}</span>,
  },
  {
    key: "cliente", movil: "titulo",
    header: "Cliente / Prospecto",
    cellClassName: "max-w-[320px]",
    skeleton: skel("w-32"),
    cell: (p) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="truncate text-base font-semibold text-foreground">
          {p.cliente_nombre ?? p.prospecto_nombre ?? "—"}
        </span>
        {!p.cliente_id && p.prospecto_nombre && <Badge variant="neutral" className="shrink-0">Prospecto</Badge>}
      </div>
    ),
  },
  {
    key: "fecha", movil: "sub",
    header: "Fecha",
    skeleton: skel("w-20"),
    cell: (p) => <span className="text-[0.9375rem] tabular-nums text-foreground-2">{fmtFecha(p.fecha)}</span>,
  },
  {
    key: "estado", movil: "aparte",
    header: "Estado",
    skeleton: <div className="h-[1.875rem] w-24 animate-pulse rounded-full bg-skeleton" />,
    cell: (p) => estadoPresupuestoBadge(p.estado),
  },
  {
    key: "total",
    header: "Total",
    headerClassName: "md:text-right",
    cellClassName: "md:text-right",
    skeleton: skel("w-24"),
    cell: (p) => (
      <span className="inline-flex items-center justify-end gap-2 text-[1.0625rem] font-bold tabular-nums text-foreground">
        {p.moneda && p.moneda !== "ARS" && <Badge variant="neutral" className="h-6 px-2 text-sm">{p.moneda}</Badge>}
        {p.total != null ? fmtImporte(p.total, p.moneda) : "—"}
      </span>
    ),
  },
  {
    key: "arrow", movil: "oculta",
    header: "",
    skeleton: <div className="size-4 animate-pulse rounded bg-skeleton" />,
    cell: () => (
      <ChevronRight className="size-5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
    ),
  },
]

export function PresupuestosTable() {
  const { can } = usePermisos()
  const [presupuestos, setPresupuestos] = useState<PresupuestoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [estado, setEstado] = useState("")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [searchDebounced, setSearchDebounced] = useState(search)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const [selected, setSelected] = useState<PresupuestoRow | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<PresupuestoRow | null>(null)
  const [error, setError] = useState("")

  // «Nuevo presupuesto» desde la búsqueda de la barra: llega acá y se abre solo.
  useAlAbrir("presupuesto-nuevo", () => { setEditTarget(null); setFormOpen(true) })

  useEffect(() => {
    debounceRef.current = setTimeout(() => setSearchDebounced(search), 300)
    return () => { clearTimeout(debounceRef.current) }
  }, [search])

  const perPage = 20
  const nf = new Intl.NumberFormat("es-AR")

  const fetchPresupuestos = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await api.presupuestos.list({
        page,
        per_page: perPage,
        search: searchDebounced?.trim() || undefined,
        estado: estado || undefined,
      })
      setPresupuestos((res.data as PresupuestoRow[]) || [])
      setTotal(res.total || 0)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : "No se pudieron cargar los presupuestos")
    } finally {
      setLoading(false)
    }
  }, [page, searchDebounced, estado])

  useEffect(() => {
    fetchPresupuestos()
  }, [fetchPresupuestos])

  const handleSaved = (saved: PresupuestoRow) => {
    setPresupuestos((prev) => {
      const exists = prev.some((p) => p.id === saved.id)
      if (exists) return prev.map((p) => (p.id === saved.id ? saved : p))
      return [saved, ...prev]
    })
    if (!editTarget) setTotal((t) => t + 1)
    setSelected((prev) => (prev?.id === saved.id ? saved : prev))
  }

  const handleUpdated = (updated: PresupuestoRow) => {
    setPresupuestos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    setSelected((prev) => (prev?.id === updated.id ? updated : prev))
  }

  return (
    <PageContainer>

      {/* ── Header ── */}
      <PageHeader
        title="Presupuestos"
        subtitle={`${nf.format(total)} registros encontrados`}
        cargando={loading && total === 0}
        actions={
          can("presupuestos:crear") ? (
            <Button onClick={() => { setEditTarget(null); setFormOpen(true) }}>
              <Plus />
              Nuevo presupuesto
            </Button>
          ) : undefined
        }
      />

      {/* ── Filtros ── */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
        <div className="relative md:flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            autoComplete="off"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder="Número, marca de cliente o prospecto…"
            className="h-[3.125rem] rounded-full border-0 bg-card pl-[3.25rem] pr-5 text-base shadow-card focus-visible:bg-card dark:border dark:border-border"
          />
        </div>
        <div className="md:w-auto md:shrink-0">
          <Select
            value={estado}
            onChange={(e) => { setEstado(e.target.value); setPage(1) }}
            aria-label="Filtrar por estado"
            className="h-[3.125rem] w-full rounded-full md:w-auto md:min-w-fit border-0 bg-card px-5 text-[0.9375rem] font-semibold shadow-card focus-visible:bg-card dark:border dark:border-border"
          >
            <option value="">Todos los estados</option>
            {(Object.keys(ESTADO_PRESUPUESTO) as EstadoPresupuesto[]).map((e) => (
              <option key={e} value={e}>{ESTADO_PRESUPUESTO[e].label}</option>
            ))}
          </Select>
        </div>
        {(search || estado) && (
          <Button variant="outline" onClick={() => { setSearch(""); setEstado(""); setPage(1) }} className="shrink-0">
            <X /> Limpiar todo
          </Button>
        )}
      </div>

      {/* ── Tabla ── */}
      {error ? (
        <EmptyState
          icon={<AlertTriangle className="size-7 text-destructive" strokeWidth={1.75} />}
          title="No se pudieron cargar los presupuestos"
          description={error}
          action={
            <Button onClick={fetchPresupuestos}>
              <RefreshCw />
              Reintentar
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={COLUMNS}
          data={presupuestos}
          loading={loading}
          keyExtractor={(p) => p.id}
          onRowClick={setSelected}
          emptyIcon={<FileText className="size-7" strokeWidth={1.75} />}
          emptyTitle="Sin presupuestos"
          emptyDescription="No se encontraron presupuestos con los filtros aplicados"
        >
          <Pagination page={page} perPage={perPage} total={total} onPageChange={setPage} />
        </DataTable>
      )}

      {/* ── Dialogs ── */}
      {formOpen && (
        <PresupuestoFormDialog
          presupuesto={editTarget}
          onClose={() => { setFormOpen(false); setEditTarget(null) }}
          onSaved={(p) => { handleSaved(p); setFormOpen(false); setEditTarget(null) }}
        />
      )}

      <PresupuestoDetailDialog
        presupuesto={selected}
        onClose={() => setSelected(null)}
        onEdit={(p) => { setSelected(null); setEditTarget(p); setFormOpen(true) }}
        onUpdated={handleUpdated}
        onConverted={() => fetchPresupuestos()}
      />
    </PageContainer>
  )
}
