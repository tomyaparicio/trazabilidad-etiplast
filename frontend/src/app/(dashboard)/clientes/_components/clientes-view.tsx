"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Building2, FileSpreadsheet, Loader2, PackageCheck, Plus, RefreshCw, Search, TriangleAlert, UsersRound, X } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { EmptyState } from "@/components/ui/empty-state"
import { usePermisos } from "@/components/permisos-provider"
import { useClientes } from "../_hooks/use-clientes"
import { ClientesTable } from "./clientes-table"
import { ClienteNuevoDialog } from "./cliente-nuevo-dialog"
import { RazonSocialFilter } from "./razon-social-filter"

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
      await api.clientes.exportExcel()
      toast.success("Planilla descargada")
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo exportar la planilla")
    } finally {
      setExportando(false)
    }
  }

  const conRazonSocial = c.clientes.filter((cliente) => cliente.razon_social_id || cliente.razon_social).length
  const conProductos = c.clientes.filter((cliente) => cliente.productos?.length || cliente.producto).length
  const pageCount = c.clientes.length
  // Primera carga: los números todavía no llegaron. Se muestra el molde, no un
  // «0» que después salta al valor real (se veía como si cargara dos veces).
  const primeraCarga = c.loading && pageCount === 0
  // <span> y no <Skeleton> (que es un <div>): va dentro de un <p> y HTML no
  // deja poner un <div> adentro de un párrafo.
  const molde = <span aria-hidden className="inline-block h-[0.8em] w-[1.6em] animate-pulse rounded-lg bg-skeleton align-middle" />

  // Mismo molde para el buscador y los filtros: píldora blanca con sombra, 50px (mockup `.busq` / `.filt`).
  const pildora = "h-[3.125rem] rounded-full border-0 bg-card shadow-card text-[0.9375rem] font-semibold focus-visible:bg-card dark:border dark:border-border"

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

      {/* Buscador + filtros (en celular: una columna) */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative lg:min-w-[16.25rem] lg:flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search" autoComplete="off" value={c.search}
            onChange={(e) => c.setSearch(e.target.value)}
            placeholder="Buscar marca, razón social, localidad o producto…"
            className={`${pildora} pl-[3.25rem] pr-5 font-normal`}
          />
        </div>
        <RazonSocialFilter
          value={c.razonSocial}
          onChange={c.setRazonSocial}
          opciones={c.filtros.razones_sociales}
        />
        <div className="grid grid-cols-2 gap-2.5 lg:contents">
        <div className="min-w-0 lg:w-56">
          <Select value={c.rubro} onChange={(e) => c.setRubro(e.target.value)} aria-label="Filtrar por rubro" className={`${pildora} px-5`}>
            <option value="">Rubro</option>
            {c.filtros.rubros.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <div className="min-w-0 lg:w-56">
          <Select value={c.provincia} onChange={(e) => c.setProvincia(e.target.value)} aria-label="Filtrar por provincia" className={`${pildora} px-5`}>
            <option value="">Provincia</option>
            {c.filtros.provincias.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
        </div>
        </div>
        {c.hasFilters && (
          <Button variant="outline" onClick={c.clearFilters} aria-label="Limpiar filtros" className="shrink-0">
            <X /> Limpiar
          </Button>
        )}
      </div>

      {/* Resumen de cartera: 3 tarjetas bento (mockup `.kpis`) */}
      <section className="kpis grid gap-5 md:grid-cols-3">
        <div className="kpi-ancha stat-card flex flex-col gap-2 p-[1.125rem_1.25rem]">
          <div className="flex items-center justify-between">
            <span className="stat-label">Cartera</span>
            <span className="flex size-9 items-center justify-center rounded-full bg-subtle text-lila"><UsersRound className="size-[1.1875rem]" /></span>
          </div>
          <p className="stat-num">{primeraCarga ? molde : nf.format(c.total)}</p>
          <p className="text-[0.9375rem] text-foreground-2">{c.hasFilters ? "coinciden con los filtros activos" : "marcas registradas en el sistema"}</p>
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
