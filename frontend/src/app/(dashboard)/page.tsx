"use client"

/**
 * Panel de control — maquetas «Inicio» (Producción), «InicioAdmin»
 * (Administrativo) e «InicioComercial» (Comercial) del rediseño 2027.
 *
 * Esta página trae los datos (stats, serie de órdenes y, con filtro, las
 * finanzas del período) y arma el encabezado; cada pestaña vive en su
 * componente de `_components/`. El encabezado va a lo ancho en las tres, con
 * las pestañas al medio (así no se mueven al cambiar de pestaña).
 *
 * Desde 1280px de ancho y 600px de alto el panel ocupa exactamente el alto de
 * la ventana (100dvh menos la barra de arriba: `pt-3` + `h-16` = 4.75rem) y
 * las listas largas scrollean dentro de su tarjeta.
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { BarChart3, LayoutDashboard, Loader2, Plus, RefreshCw, TriangleAlert } from "lucide-react"
import { Select } from "@/components/ui/select"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { usePermisos } from "@/components/permisos-provider"
import type { DashboardStats, DashboardFinanzas, NumerosComerciales } from "@/types/database"
import type { OrdenesSeriePunto } from "@/lib/api/types"
import { cn } from "@/lib/utils"
import { MESES } from "./_components/piezas"
import { AdministrativoSkeleton, HUECO_FILTRO } from "./_components/administrativo-skeleton"
import { TabProduccion } from "./_components/tab-produccion"
import { TabAdministrativo } from "./_components/tab-administrativo"
import { TabComercial } from "./_components/tab-comercial"
import DashboardLoading from "./loading"

type TabKey = "admin" | "prod" | "comercial"
/** Cada pestaña es una vista del rol (/admin/roles); `llego`: el servidor mandó sus números. */
const TABS: { key: TabKey; label: string; vista: string; llego: (s: DashboardStats) => boolean }[] = [
  { key: "prod", label: "Producción", vista: "panel_produccion", llego: (s) => !!s.ordenes_por_estado },
  { key: "admin", label: "Administrativo", vista: "panel_administrativo", llego: (s) => !!s.finanzas },
  { key: "comercial", label: "Comercial", vista: "panel_comercial", llego: (s) => !!s.rubros },
]

/** Pestañas del panel (maqueta `.tabs` de Inicio: la activa en gris, sin punto). */
function Tabs({ tabs, tab, onChange }: { tabs: { key: TabKey; label: string }[]; tab: TabKey; onChange: (k: TabKey) => void }) {
  return (
    <div className="flex w-full gap-0.5 rounded-full bg-card p-1 shadow-card sm:inline-flex sm:w-auto">
      {tabs.map((t) => {
        const active = tab === t.key
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            aria-pressed={active}
            className={cn(
              "inline-flex h-11 flex-auto items-center justify-center rounded-full px-2 text-[0.9375rem] font-semibold sm:flex-none sm:text-base outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-4",
              active ? "bg-subtle text-foreground" : "text-foreground-2 hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

/** Filtro en pastilla (maqueta `.filt`): rótulo gris + valor, con el desplegable del kit. */
function Filtro({ rotulo, className, children }: { rotulo: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex h-[3.25rem] min-w-[10.75rem] flex-1 items-center rounded-full bg-card pl-5 pr-1 shadow-card sm:min-w-0 sm:flex-none", className)}>
      <span className="shrink-0 text-base font-medium text-muted-foreground">{rotulo}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
const filtroDisparador =
  "h-11 border-0 bg-transparent px-2 text-base font-semibold focus-visible:bg-transparent focus-visible:ring-0"

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [serie, setSerie] = useState<OrdenesSeriePunto[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const { can, canVer, isAdmin, loading: buscandoPermisos } = usePermisos()
  const puedeCrearOrden = can("ordenes:crear")
  const veReportes = canVer("reportes")
  // Manda lo que llegó del servidor; hasta entonces, lo que dice el rol.
  const tabsVisibles = TABS.filter((t) => (stats ? t.llego(stats) : canVer(t.vista)))
  const [tabElegido, setTab] = useState<TabKey>("admin")
  // Si el rol no ve la elegida, se abre en la primera que sí.
  const tab: TabKey | undefined = (tabsVisibles.find((t) => t.key === tabElegido) ?? tabsVisibles[0])?.key

  // Filtro de período de las finanzas (Administrativo): año + mes opcionales.
  const [anioF, setAnioF] = useState<number | "">("")
  const [mesF, setMesF] = useState<number | "">("")
  // Lo último que llegó, con el período al que corresponde: «cargando» es que
  // el período elegido todavía no llegó (sin un setState dentro del efecto).
  const [finPeriodo, setFinPeriodo] = useState<{ clave: string; datos: DashboardFinanzas | null } | null>(null)
  const claveFin = anioF ? `${anioF}-${mesF}` : ""
  const finLoading = !!anioF && finPeriodo?.clave !== claveFin

  useEffect(() => {
    if (!anioF) return
    let vivo = true
    const clave = `${anioF}-${mesF}`
    api.dashboard.finanzas({ year: anioF, month: mesF || undefined })
      .then((d) => { if (vivo) setFinPeriodo({ clave, datos: d }) })
      .catch(() => { if (vivo) setFinPeriodo({ clave, datos: null }) })
    return () => { vivo = false }
  }, [anioF, mesF])

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    api.reportes.ordenesSeries(12).then((r) => setSerie(r.data ?? [])).catch(() => {})
    api.dashboard.stats().then((s) => setStats(s)).catch(() => setError(true)).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const t = window.setTimeout(load, 0)
    return () => window.clearTimeout(t)
  }, [load])

  // Sólo datos reales del backend: si hay año elegido, pisa los del histórico.
  const finBase = stats?.finanzas ?? null
  // Sin año elegido manda el histórico aunque haya quedado un período cargado.
  // Mientras llega un período nuevo queda a la vista el anterior, con la ruedita.
  const fin = (anioF ? finPeriodo?.datos : null) ?? finBase
  const aniosDisponibles = fin?.anios_disponibles ?? finBase?.anios_disponibles ?? [new Date().getFullYear()]

  // «Martes 15 de diciembre», como la maqueta.
  const hoy = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }).replace(",", "")
  const today = hoy.charAt(0).toUpperCase() + hoy.slice(1)

  if (error && !stats && !loading) return <DashboardError onRetry={load} />
  // Sin saber todavía qué ve el rol va el molde, no pestañas que después se van.
  if (!stats && buscandoPermisos && !isAdmin) return <DashboardLoading />

  const header = (
    <PageHeader
      className="pt-0 pb-0 xl:[@media(min-height:600px)]:shrink-0"
      title="Panel de control"
      grande
      subtitle={today}
      cargando={!stats}
      // Las pestañas, al medio de la página y en el mismo lugar en las tres.
      // Con una sola vista no hay nada que elegir.
      centro={tab && tabsVisibles.length > 1 && <Tabs tabs={tabsVisibles} tab={tab} onChange={setTab} />}
      actions={(tab === "admin" || veReportes || puedeCrearOrden) && (
        <>
          {/* Filtro de período de finanzas (solo aplica al tab Administrativo) */}
          {tab === "admin" && !stats && <><Skeleton className={cn(HUECO_FILTRO, "sm:w-[12rem]")} /><Skeleton className={cn(HUECO_FILTRO, "sm:w-[13.25rem]")} /></>}
          {tab === "admin" && stats && (
            <>
              {finLoading && <Loader2 className="size-5 animate-spin text-muted-foreground max-sm:hidden" aria-label="Cargando el período" />}
              <Filtro rotulo="Año" className="sm:w-[12rem]">
                <Select
                  value={String(anioF)}
                  onChange={(e) => { const v = e.target.value; setAnioF(v ? Number(v) : ""); if (!v) setMesF("") }}
                  aria-label="Filtrar finanzas por año"
                  className={filtroDisparador}
                >
                  <option value="">Histórico</option>
                  {aniosDisponibles.map((a) => <option key={a} value={a}>{a}</option>)}
                </Select>
              </Filtro>
              <Filtro rotulo="Mes" className="sm:w-[13.25rem]">
                <Select
                  value={String(mesF)}
                  onChange={(e) => setMesF(e.target.value ? Number(e.target.value) : "")}
                  disabled={!anioF}
                  aria-label="Filtrar finanzas por mes"
                  className={filtroDisparador}
                >
                  <option value="">Todos</option>
                  {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </Select>
              </Filtro>
            </>
          )}
          {veReportes && <Link
            href="/reportes"
            aria-label="Reportes"
            title="Reportes"
            className={cn(
              "flex h-[3.25rem] shrink-0 items-center justify-center gap-2 rounded-full bg-card font-semibold text-foreground-2 sm:size-[3.25rem] shadow-card transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              // En Administrativo ya están Año y Mes en el renglón: en el celular va solo el ícono.
              tab === "admin" && "max-sm:max-w-[3.25rem]",
            )}
          >
            <BarChart3 className="size-5 shrink-0" strokeWidth={2.2} />
            {tab !== "admin" && <span className="sm:hidden">Reportes</span>}
          </Link>}
          {/* En Administrativo la tarjeta «Nueva orden de trabajo» ya es el acceso. */}
          {tab !== "admin" && puedeCrearOrden && (
            <Button asChild className="flex-1 sm:flex-none">
              <Link href="/ordenes/nueva"><Plus className="size-5" strokeWidth={2.6} /> Nueva orden</Link>
            </Button>
          )}
        </>
      )}
    />
  )

  return (
    <PageContainer
      // Los márgenes de las maquetas aprobadas (PanelProd, PanelAdmin, PanelCom).
      className="gap-[1.125rem] pb-[1.125rem] xl:[@media(min-height:600px)]:h-[calc(100dvh-4.75rem)]"
    >
      {/* El encabezado (título, pestañas, filtros) queda fijo: no se vuelve a armar al cambiar de pestaña. */}
      {header}
      {/* Sólo el contenido de la pestaña reanima ("emerge") al cambiar (key={tab}) */}
      <div key={tab} className="eti-emerge flex flex-col gap-[1.125rem] xl:[@media(min-height:600px)]:min-h-0 xl:[@media(min-height:600px)]:flex-1">
        {tab === "prod" && <TabProduccion stats={stats} serie={serie} />}
        {tab === "admin" && !stats && <AdministrativoSkeleton />}
        {tab === "admin" && stats && <TabAdministrativo fin={fin} anio={anioF} mes={mesF} puedeCrearOrden={puedeCrearOrden} />}
        {tab === "comercial" && <TabComercial stats={stats as NumerosComerciales | null} />}
        {!tab && (
          <EmptyState
            icon={<LayoutDashboard className="size-7" strokeWidth={1.8} />}
            title="Tu rol no tiene vistas del panel"
            description="Entrá a tus secciones desde el menú. Las vistas del panel las elige un administrador en Roles y permisos."
          />
        )}
      </div>
    </PageContainer>
  )
}

function DashboardError({ onRetry }: { onRetry: () => void }) {
  return (
    <PageContainer>
      <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-20 text-center shadow-card">
        <div className="grid size-16 place-items-center rounded-full bg-bad-soft text-bad"><TriangleAlert className="size-7" strokeWidth={1.6} /></div>
        <p className="text-lg font-semibold text-foreground">No se pudo cargar el panel</p>
        <p className="max-w-sm text-base text-foreground-2">El servidor puede estar iniciando (cold-start) o hubo un problema de conexión. Intentá de nuevo.</p>
        <Button onClick={onRetry} variant="outline" className="mt-1 gap-2"><RefreshCw className="size-4" /> Reintentar</Button>
      </div>
    </PageContainer>
  )
}
