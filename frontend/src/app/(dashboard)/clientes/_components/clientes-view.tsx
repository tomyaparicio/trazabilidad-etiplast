"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Building2, FileSpreadsheet, Loader2, PackageCheck, Plus, RefreshCw, TriangleAlert, UsersRound } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { usePermisos } from "@/components/permisos-provider"
import { MESES_LARGOS } from "../../_components/piezas"
import { useClientes } from "../_hooks/use-clientes"
import { ClientesTable } from "./clientes-table"
import { ClienteNuevoDialog } from "./cliente-nuevo-dialog"
import { ClientesFiltros } from "./clientes-filtros"

const nf = new Intl.NumberFormat("es-AR")

/**
 * Orquestador de la vista Clientes: conecta el hook de datos con los componentes
 * presentacionales (filtros, tabla) y los diálogos. Sin lógica de fetch propia.
 */
export function ClientesView() {
  const c = useClientes()
  const { can } = usePermisos()
  const router = useRouter()
  const [nuevoOpen, setNuevoOpen] = useState(false)
  const [exportando, setExportando] = useState(false)

  const handleExportExcel = async () => {
    if (exportando) return
    setExportando(true)
    try {
      await api.clientes.exportExcel(c.activos)
      toast.success(c.hasFilters ? "Planilla descargada con lo que filtraste" : "Planilla descargada")
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo exportar la planilla")
    } finally {
      setExportando(false)
    }
  }

  // Los filtros de órdenes dichos en palabras: «con órdenes en marzo de 2026, a
  // cargo de Ana». Es lo que explica por qué aparece cada marca.
  const aCargo = c.filtros.responsables?.find((r) => String(r.id) === c.responsable)?.nombre
  const conOrdenes = (c.anio || c.mes || c.responsable) && [
    "con órdenes",
    c.mes ? ` en ${[MESES_LARGOS[Number(c.mes) - 1], c.anio].filter(Boolean).join(" de ")}` : c.anio && ` en ${c.anio}`,
    aCargo && `${c.anio || c.mes ? "," : ""} a cargo de ${aCargo}`,
  ].filter(Boolean).join("")
  const otrosFiltros = c.search || c.rubro || c.provincia || c.razonSocial

  const conRazonSocial = c.clientes.filter((cliente) => cliente.razon_social_id || cliente.razon_social).length
  const conProductos = c.clientes.filter((cliente) => cliente.productos?.length || cliente.producto).length
  const pageCount = c.clientes.length
  // Primera carga: los números todavía no llegaron. Se muestra el molde, no un
  // «0» que después salta al valor real (se veía como si cargara dos veces).
  const primeraCarga = c.loading && pageCount === 0
  // <span> y no <Skeleton> (que es un <div>): va dentro de un <p> y HTML no
  // deja poner un <div> adentro de un párrafo.
  const molde = <span aria-hidden className="inline-block h-[0.8em] w-[1.6em] animate-pulse rounded-lg bg-skeleton align-middle" />

  return (
    <PageContainer>
      <PageHeader
        title="Clientes"
        subtitle="Marcas, datos fiscales y productos configurados en un solo lugar."
        actions={
          <>
            <Button variant="outline" onClick={handleExportExcel} disabled={exportando}>
              {exportando ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}
              Exportar Excel
            </Button>
            {can("clientes:crear") && (
              <Button onClick={() => setNuevoOpen(true)}>
                <Plus /> Nuevo cliente
              </Button>
            )}
          </>
        }
      />

      <ClientesFiltros c={c} />

      {/* Resumen de cartera: 3 tarjetas bento (mockup `.kpis`) */}
      <section className="kpis grid gap-5 md:grid-cols-3">
        <div className="kpi-ancha stat-card flex flex-col gap-2 p-[1.125rem_1.25rem]">
          <div className="flex items-center justify-between">
            <span className="stat-label">Cartera</span>
            <span className="flex size-9 items-center justify-center rounded-full bg-subtle text-lila"><UsersRound className="size-[1.1875rem]" /></span>
          </div>
          <p className="stat-num">{primeraCarga ? molde : nf.format(c.total)}</p>
          <p className="text-[0.9375rem] text-foreground-2">{conOrdenes ? `${c.total === 1 ? "marca" : "marcas"} ${conOrdenes}` : c.hasFilters ? "coinciden con los filtros activos" : "marcas registradas en el sistema"}</p>
        </div>

        <div className="stat-card flex flex-col gap-2 p-[1.125rem_1.25rem]">
          <div className="flex items-center justify-between">
            <span className="stat-label">Con razón social</span>
            <span className="flex size-9 items-center justify-center rounded-full bg-subtle text-lila"><Building2 className="size-[1.1875rem]" /></span>
          </div>
          <p className="stat-num">
            {primeraCarga ? molde : <>{conRazonSocial}<span className="ml-2 text-base font-semibold text-foreground-2 md:text-xl">de {pageCount}</span></>}
          </p>
          <div className="my-1.5 h-2.5 overflow-hidden rounded-full bg-subtle">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${pageCount ? (conRazonSocial / pageCount) * 100 : 0}%` }} />
          </div>
          <p className="text-[0.9375rem] text-foreground-2">en esta página</p>
        </div>

        <div className="stat-card flex flex-col gap-2 p-[1.125rem_1.25rem]">
          <div className="flex items-center justify-between">
            <span className="stat-label">Con productos</span>
            <span className="flex size-9 items-center justify-center rounded-full bg-subtle text-lila"><PackageCheck className="size-[1.1875rem]" /></span>
          </div>
          <p className="stat-num">
            {primeraCarga ? molde : <>{conProductos}<span className="ml-2 text-base font-semibold text-foreground-2 md:text-xl">de {pageCount}</span></>}
          </p>
          <div className="my-1.5 grid grid-cols-10 gap-1.5" aria-hidden>
            {Array.from({ length: 10 }).map((_, i) => (
              <span key={i} className={`h-2.5 rounded-full ${i < Math.round((pageCount ? conProductos / pageCount : 0) * 10) ? "bg-primary" : "bg-subtle"}`} />
            ))}
          </div>
          <p className="text-[0.9375rem] text-foreground-2">en esta página</p>
        </div>
      </section>

      {c.error ? (
        <EmptyState
          icon={<TriangleAlert className="size-7 text-destructive" strokeWidth={1.75} />}
          title="No se pudieron cargar los clientes"
          description="Puede ser un problema de conexión o que el servidor esté iniciando. Intentá de nuevo."
          action={
            <Button onClick={c.refetch} variant="outline">
              <RefreshCw /> Reintentar
            </Button>
          }
        />
      ) : (
        <ClientesTable
          clientes={c.clientes} loading={c.loading}
          sortBy={c.sortBy} sortDir={c.sortDir} onSort={c.toggleSort}
          onRowClick={(cli) => router.push(`/clientes/${cli.id}`)}
          page={c.page} perPage={c.perPage} total={c.total} onPageChange={c.setPage}
          vacio={conOrdenes
            ? `No hay marcas ${conOrdenes}${otrosFiltros ? ", con los demás filtros que pusiste" : ""}`
            : "No se encontraron clientes con los filtros aplicados"}
        />
      )}

      <ClienteNuevoDialog
        open={nuevoOpen}
        onClose={() => setNuevoOpen(false)}
        onCreated={c.onCreated}
        filtros={c.filtros}
      />
    </PageContainer>
  )
}
