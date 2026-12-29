"use client"

import { useEffect, useState, useCallback } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { AuditEntry } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pagination } from "@/components/ui/pagination"
import { PageHeader } from "@/components/ui/page-header"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { EmptyState } from "@/components/ui/empty-state"
import { Select } from "@/components/ui/select"
import { ScrollText, Search, AlertCircle, RefreshCw, Wrench } from "lucide-react"

const PER_PAGE = 20

/** Nombre lindo por entidad. La LISTA la manda el backend (`entidades` en la
 *  respuesta): hardcodearla ya nos jugó una mala pasada — ofrecía "user"
 *  cuando el backend escribe "usuario" y ese filtro no devolvía nada. Si
 *  aparece una entidad sin etiqueta acá, se muestra su clave tal cual. */
const ETIQUETAS: Record<string, string> = {
  orden_trabajo:    "Órdenes de trabajo",
  presupuesto:      "Presupuestos",
  remito:           "Remitos",
  factura:          "Facturas",
  stock_item:       "Stock",
  movimiento_stock: "Movimientos de stock",
  cliente:          "Clientes",
  cliente_producto: "Presentaciones",
  cliente_producto_foto: "Fotos de etiquetas",
  razon_social:     "Razones sociales",
  usuario:          "Usuarios",
  rol:              "Roles",
  rubro:            "Rubros",
  envase:           "Envases",
  maquina:          "Máquinas",
  qc_plantilla:     "Plantillas de calidad",
  qc_registro:      "Controles de calidad",
}

const etiquetaEntidad = (e: string) => ETIQUETAS[e] ?? e

/** Variante del Badge por acción. */
const ACCION_VARIANT: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  crear: "ok",
  actualizar: "info",
  eliminar: "bad",
  convertir: "info",
  despachar: "warn",
}

function accionLabel(a: string) {
  return a.charAt(0).toUpperCase() + a.slice(1)
}

function fechaHora(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return d.toLocaleString("es-AR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  })
}

export default function AuditoriaPage() {
  const [items, setItems] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [entidad, setEntidad] = useState("")
  const [entidades, setEntidades] = useState<string[]>([])
  const [search, setSearch] = useState("")

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.admin.auditoria.list({
        entidad: entidad || undefined,
        page,
        per_page: PER_PAGE,
      })
      setItems(res.data ?? [])
      setTotal(res.total ?? 0)
      // Sólo cuando no hay filtro: filtrando, la lista vendría recortada a una.
      if (!entidad && res.entidades) setEntidades(res.entidades)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudieron cargar los datos"
      setError(msg)
      toast.error(msg)
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [entidad, page])

  useEffect(() => { fetchData() }, [fetchData])

  // Reset de página al cambiar el filtro de entidad
  const handleEntidad = (v: string) => { setEntidad(v); setPage(1) }

  // Búsqueda client-side sobre la página actual (descripción / usuario / acción)
  const q = search.trim().toLowerCase()
  const filtered = q
    ? items.filter((it) =>
        [it.descripcion, it.user_email, it.accion, it.entidad]
          .filter(Boolean)
          .some((f) => f!.toLowerCase().includes(q)),
      )
    : items

  const columns: ColumnDef<AuditEntry>[] = [
    {
      key: "created_at", movil: "sub",
      header: "Fecha",
      cellClassName: "whitespace-nowrap font-mono text-sm text-foreground-2 tabular-nums",
      cell: (r) => fechaHora(r.created_at),
    },
    {
      key: "user_email", movil: "sub",
      header: "Usuario",
      cell: (r) => (
        r.user_email
          ? <span className="text-[0.9375rem] text-foreground-2">{r.user_email}</span>
          : <span className="inline-flex items-center gap-1.5 font-mono text-[0.9375rem] font-bold text-lila"><Wrench className="size-4" />Sistema</span>
      ),
    },
    {
      key: "accion", movil: "aparte",
      header: "Acción",
      cell: (r) => (
        <Badge variant={ACCION_VARIANT[r.accion] ?? "neutral"}>{accionLabel(r.accion)}</Badge>
      ),
    },
    {
      key: "entidad",
      header: "Entidad",
      cell: (r) => (
        <span className="text-[0.9375rem] font-semibold text-foreground">
          {etiquetaEntidad(r.entidad)}
          {r.entidad_id != null && (
            <span className="ml-1 font-mono text-foreground-2">#{r.entidad_id}</span>
          )}
        </span>
      ),
    },
    {
      key: "descripcion", movil: "titulo",
      header: "Descripción",
      cellClassName: "max-w-[420px]",
      cell: (r) => (
        <span className="text-[0.9375rem] max-md:font-semibold max-md:text-foreground md:text-foreground-2">{r.descripcion ?? "—"}</span>
      ),
    },
  ]

  return (
    <PageContainer>
      {/* ── Header ── */}
      <PageHeader
        title="Auditoría"
        subtitle={total > 0 ? `${total.toLocaleString("es-AR")} registros de actividad` : "Registro de actividad del sistema"}
        cargando={loading && total === 0}
      />

      {/* ── Filtros ── */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[13.75rem] flex-1">
          <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-foreground-2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por descripción, usuario o acción..."
            aria-label="Buscar en la página actual"
            className="h-[3.25rem] rounded-full border-0 bg-card pl-12 shadow-card"
          />
        </div>
        <div className="w-full sm:w-64">
          <Select
            value={entidad}
            onChange={(e) => handleEntidad(e.target.value)}
            disabled={loading}
            aria-label="Filtrar por entidad"
            className="h-[3.25rem] rounded-full border-0 bg-card px-5 font-semibold shadow-card"
          >
            <option value="">Todas las entidades</option>
            {entidades.map((e) => (
              <option key={e} value={e}>{etiquetaEntidad(e)}</option>
            ))}
          </Select>
        </div>
      </div>

      {/* ── Error + reintentar ── */}
      {error ? (
        <EmptyState
          icon={<AlertCircle className="w-8 h-8" strokeWidth={1.5} />}
          title="No se pudieron cargar los datos"
          description={error}
          action={
            <Button variant="outline" size="sm" onClick={fetchData}>
              <RefreshCw />
              Reintentar
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          loading={loading}
          keyExtractor={(r) => r.id}
          emptyIcon={<ScrollText className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />}
          emptyTitle="Sin registros de auditoría"
          emptyDescription={
            search || entidad
              ? "No hay registros que coincidan con los filtros aplicados."
              : "Todavía no se registró actividad en el sistema."
          }
        >
          <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
        </DataTable>
      )}
    </PageContainer>
  )
}
