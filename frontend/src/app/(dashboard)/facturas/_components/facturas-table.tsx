"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Factura, EstadoFactura } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { usePermisos } from "@/components/permisos-provider"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Pagination } from "@/components/ui/pagination"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  Plus, Search, Pencil, Trash2, TriangleAlert, RefreshCw, CircleCheck, Wallet, Clock,
} from "lucide-react"
import { SkeletonTexto } from "@/components/ui/skeleton"
import { FacturaFormDialog } from "./factura-form-dialog"
import { ClienteAvatar } from "./cliente-avatar"
import { KpiIcono, KpiMonto } from "./kpi-monto"

const nf = new Intl.NumberFormat("es-AR")
const money = (v?: number | null) => "$ " + nf.format(Math.round(v ?? 0))
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]

const ESTADO_FACTURA: Record<EstadoFactura, { label: string; variant: "warn" | "ok" | "bad" }> = {
  pendiente: { label: "Pendiente", variant: "warn" },
  cobrada: { label: "Cobrada", variant: "ok" },
  anulada: { label: "Anulada", variant: "bad" },
}

function estadoBadge(estado: EstadoFactura) {
  const s = ESTADO_FACTURA[estado]
  return <Badge variant={s?.variant ?? "neutral"}>{s?.label ?? estado}</Badge>
}

const ICONO_BTN =
  "grid size-11 shrink-0 place-items-center rounded-full border border-border text-foreground-2 transition-colors hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

const fmtFecha = (f?: string | null) => {
  if (!f) return "—"
  const [y, m, d] = f.split("-").map(Number)
  return `${d}/${m}/${y}`
}

export function FacturasTable() {
  const { can } = usePermisos()
  const [facturas, setFacturas] = useState<Factura[]>([])
  const [total, setTotal] = useState(0)
  const [montoTotal, setMontoTotal] = useState(0)
  const [montoCobrado, setMontoCobrado] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [estado, setEstado] = useState<EstadoFactura | "">("")
  const [anio, setAnio] = useState<number | "">("")
  const [mes, setMes] = useState<number | "">("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editar, setEditar] = useState<Factura | null>(null)
  const [borrar, setBorrar] = useState<Factura | null>(null)

  const PER_PAGE = 20
  const anioActual = new Date().getFullYear()
  const anios = [anioActual, anioActual - 1, anioActual - 2, anioActual - 3]

  const fetchFacturas = useCallback(async () => {
    setLoading(true); setError(false)
    try {
      const r = await api.facturas.list({
        page, per_page: PER_PAGE,
        search: search || undefined,
        estado: estado || undefined,
        year: anio || undefined,
        month: anio && mes ? mes : undefined,
      })
      setFacturas(r.data)
      setTotal(r.total)
      setMontoTotal(r.monto_total ?? 0)
      setMontoCobrado(r.monto_cobrado ?? 0)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [page, search, estado, anio, mes])

  useEffect(() => {
    const t = setTimeout(fetchFacturas, search ? 300 : 0)
    return () => clearTimeout(t)
  }, [fetchFacturas, search])

  // Al cambiar cualquier filtro se vuelve a la primera página.
  useEffect(() => { setPage(1) }, [search, estado, anio, mes])

  const marcarCobrada = async (f: Factura) => {
    try {
      await api.facturas.update(f.id, { estado: "cobrada" })
      toast.success(`${f.numero} marcada como cobrada`)
      fetchFacturas()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo actualizar")
    }
  }

  const confirmarBorrado = async () => {
    if (!borrar) return
    try {
      await api.facturas.delete(borrar.id)
      toast.success(`Factura ${borrar.numero} eliminada`)
      setBorrar(null)
      fetchFacturas()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo eliminar")
    }
  }

  // Los números todavía no llegaron: va su molde, no un «$ 0».
  const primeraCarga = loading && total === 0

  const columns: ColumnDef<Factura>[] = [
    { key: "numero", movil: "sub", header: "N°", skeleton: <div className="h-4 w-24 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => (
        <div className="flex items-center gap-2.5">
          <span className="ot-code">{f.numero || "—"}</span>
          <span className="rounded-lg border border-border bg-subtle px-2 py-0.5 text-sm font-bold text-foreground-2">{f.tipo}</span>
        </div>
      ) },
    { key: "cliente", movil: "titulo", header: "Cliente", cellClassName: "max-w-[300px]",
      skeleton: <div className="h-4 w-40 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => (
        <span className="flex items-center gap-3">
          <ClienteAvatar nombre={f.cliente_nombre} className="hidden md:grid" />
          <span className="block truncate font-bold text-foreground">{f.cliente_nombre || "—"}</span>
        </span>
      ) },
    { key: "fecha", movil: "sub", header: "Fecha", skeleton: <div className="h-4 w-20 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => <span className="text-foreground-2">{fmtFecha(f.fecha)}</span> },
    { key: "estado", movil: "aparte", header: "Estado", skeleton: <div className="h-[1.875rem] w-24 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => estadoBadge(f.estado) },
    { key: "total", header: "Total", cellClassName: "md:text-right", headerClassName: "md:text-right",
      skeleton: <div className="ml-auto h-4 w-28 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => (
        <span className={`block text-lg font-bold tabular-nums md:text-right ${f.estado === "anulada" ? "text-muted-foreground line-through" : "text-foreground"}`}>
          {money(f.total)}
        </span>
      ) },
    { key: "acciones", header: "", cellClassName: "md:w-[10.625rem]",
      skeleton: <div className="h-11 w-28 animate-pulse rounded-full bg-skeleton" />,
      cell: (f) => (
        <div className="flex items-center justify-end gap-2">
          {can("facturas:editar") && f.estado === "pendiente" && (
            <button type="button" title="Marcar como cobrada" aria-label={`Marcar ${f.numero} como cobrada`}
              onClick={(e) => { e.stopPropagation(); marcarCobrada(f) }}
              className={`${ICONO_BTN} border-ok text-ok hover:bg-ok-soft hover:text-ok`}>
              <CircleCheck className="size-5" />
            </button>
          )}
          {can("facturas:editar") && (
            <button type="button" title="Editar" aria-label={`Editar ${f.numero}`}
              onClick={(e) => { e.stopPropagation(); setEditar(f); setFormOpen(true) }}
              className={ICONO_BTN}>
              <Pencil className="size-5" />
            </button>
          )}
          {can("facturas:borrar") && (
            <button type="button" title="Eliminar" aria-label={`Eliminar ${f.numero}`}
              onClick={(e) => { e.stopPropagation(); setBorrar(f) }}
              className={`${ICONO_BTN} hover:border-bad hover:bg-bad-soft hover:text-bad`}>
              <Trash2 className="size-5" />
            </button>
          )}
        </div>
      ) },
  ]

  const pendiente = Math.max(montoTotal - montoCobrado, 0)
  const campo = "bg-card shadow-card border-transparent"

  return (
    <PageContainer>
      <PageHeader
        title="Facturas"
        subtitle="Lo facturado alimenta los números del panel Administrativo."
        actions={
          can("facturas:crear") ? (
            <Button size="lg" onClick={() => { setEditar(null); setFormOpen(true) }}>
              <Plus className="size-5" /> Nueva factura
            </Button>
          ) : undefined
        }
      />

      {/* Totales del listado filtrado */}
      <section className="kpis kpis-plata grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="kpi-ancha stat-card flex flex-col gap-1.5 p-[1.25rem_1.375rem]">
          <div className="flex items-center justify-between gap-3">
            <p className="stat-label">Facturado</p>
            <KpiIcono><Wallet className="size-5" /></KpiIcono>
          </div>
          <KpiMonto texto={money(montoTotal)} cargando={primeraCarga} />
          <p className="text-sm text-muted-foreground">{primeraCarga ? <SkeletonTexto className="w-20" /> : `${nf.format(total)} facturas`}</p>
        </div>
        <div className="stat-card flex flex-col gap-1.5 p-[1.25rem_1.375rem]">
          <div className="flex items-center justify-between gap-3">
            <p className="stat-label">Cobrado</p>
            <KpiIcono><CircleCheck className="size-5" /></KpiIcono>
          </div>
          <KpiMonto texto={money(montoCobrado)} cargando={primeraCarga} />
          <p className="text-sm text-muted-foreground">ya ingresado</p>
        </div>
        <div className="stat-card flex flex-col gap-1.5 p-[1.25rem_1.375rem]">
          <div className="flex items-center justify-between gap-3">
            <p className="stat-label">Pendiente de cobro</p>
            <KpiIcono><Clock className="size-5" /></KpiIcono>
          </div>
          <KpiMonto texto={money(pendiente)} cargando={primeraCarga} />
          <p className="text-sm text-muted-foreground">por cobrar</p>
        </div>
      </section>

      {/* Filtros */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <div className="relative col-span-2 lg:col-span-1">
          <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search" autoComplete="off" value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número o cliente…"
            className={`${campo} rounded-full pl-12`}
          />
        </div>
        <div className="max-lg:col-span-2">
        <Select value={estado} onChange={(e) => setEstado(e.target.value as EstadoFactura | "")}
          aria-label="Filtrar por estado" className={`${campo} rounded-full lg:w-auto lg:min-w-fit`}>
          <option value="">Todos los estados</option>
          <option value="pendiente">Pendientes</option>
          <option value="cobrada">Cobradas</option>
          <option value="anulada">Anuladas</option>
        </Select>
        </div>
        <Select value={String(anio)} onChange={(e) => { const v = e.target.value; setAnio(v ? Number(v) : ""); if (!v) setMes("") }}
          aria-label="Filtrar por año" className={`${campo} rounded-full lg:w-auto lg:min-w-fit`}>
          <option value="">Año: todos</option>
          {anios.map((a) => <option key={a} value={a}>{a}</option>)}
        </Select>
        <Select value={String(mes)} onChange={(e) => setMes(e.target.value ? Number(e.target.value) : "")}
          disabled={!anio} aria-label="Filtrar por mes" className={`${campo} rounded-full lg:w-auto lg:min-w-fit disabled:opacity-40`}>
          <option value="">Mes: todos</option>
          {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </Select>
      </div>

      {error ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-16 text-center shadow-card">
          <div className="grid size-16 place-items-center rounded-full bg-bad-soft text-bad">
            <TriangleAlert className="size-7" strokeWidth={1.75} />
          </div>
          <p className="text-lg font-semibold text-foreground">No se pudieron cargar las facturas</p>
          <Button onClick={fetchFacturas} variant="outline" className="mt-1">
            <RefreshCw className="size-4" /> Reintentar
          </Button>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={facturas}
          loading={loading}
          keyExtractor={(f) => f.id}
          emptyTitle="Sin facturas"
          emptyDescription="Cargá la primera factura para que impacte en el panel Administrativo."
        >
          <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
        </DataTable>
      )}

      <FacturaFormDialog
        open={formOpen}
        onOpenChange={(o) => { setFormOpen(o); if (!o) setEditar(null) }}
        factura={editar}
        onSaved={fetchFacturas}
      />

      <ConfirmDialog
        open={!!borrar}
        onOpenChange={(o) => { if (!o) setBorrar(null) }}
        title={borrar ? `¿Eliminar la factura ${borrar.numero}?` : "¿Eliminar factura?"}
        description="Deja de verse en el sistema, pero queda guardada. Si sólo querés anularla, editala y ponela en estado Anulada."
        confirmLabel="Eliminar"
        onConfirm={confirmarBorrado}
      />
    </PageContainer>
  )
}
