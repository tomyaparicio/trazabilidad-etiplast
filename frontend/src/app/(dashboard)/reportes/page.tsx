"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { descargarCSV } from "@/lib/csv"
import { KpiCards, KpiCardsSkeleton, type KpiData } from "./_components/kpi-cards"
import { ReportesToolbar } from "./_components/reportes-toolbar"
import { PageHeader } from "@/components/ui/page-header"
import { ProduccionCard, type Agrupacion } from "./_components/produccion-card"
import { OrdenesTiempoCard } from "./_components/ordenes-tiempo-card"
import { TiemposEtapasCard } from "./_components/tiempos-etapas-card"
import { TopClientesCard } from "./_components/top-clientes-card"
import { EstimacionesTabla } from "./_components/estimaciones-tabla"
import { EsperasTabla } from "./_components/esperas-tabla"
import { ChartSkeleton, ErrorBlock } from "./_components/estados"
import type {
  ClienteTop, ReporteTiempos, ReporteEstimaciones, ReporteEsperas,
  EsperaAgrupacion, OrdenesSeriePunto, ProduccionPunto,
} from "@/lib/api/types"

// ─── Helpers de fecha ───────────────────────────────────────────────────────
function isoHoy(): string {
  return new Date().toISOString().slice(0, 10)
}
function isoHaceMeses(n: number): string {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return d.toISOString().slice(0, 10)
}

export default function ReportesPage() {
  const [desde, setDesde] = useState(() => isoHaceMeses(3))
  const [hasta, setHasta] = useState(() => isoHoy())
  const [agrupar, setAgrupar] = useState<Agrupacion>("maquina")

  const [kpi, setKpi] = useState<KpiData | null>(null)
  const [produccion, setProduccion] = useState<ProduccionPunto[]>([])
  const [tiempos, setTiempos] = useState<ReporteTiempos>({ disponible: false, etapas: [] })
  const [estimaciones, setEstimaciones] = useState<ReporteEstimaciones>({
    disponible: false, promedios_etapa: {}, muestras_etapa: {}, ordenes: [],
  })
  // La agrupación de las esperas es independiente de la del chart de producción:
  // una es «por qué recurso se acumula el trabajo» y la otra «cuánto se produjo
  // por máquina». Compartir el selector mezclaría dos preguntas distintas.
  const [agruparEsperas, setAgruparEsperas] = useState<EsperaAgrupacion>("etapa")
  const [esperas, setEsperas] = useState<ReporteEsperas>({
    agrupar: "etapa", filas: [], cuello: null,
  })
  const [serie, setSerie] = useState<OrdenesSeriePunto[]>([])
  const [topClientes, setTopClientes] = useState<ClienteTop[]>([])

  // resumen + producción + tiempos (dependen del rango de fechas y del agrupador).
  const [cargando, setCargando] = useState(true)
  const [errorRango, setErrorRango] = useState<string | null>(null)
  // Serie temporal y top clientes: independientes del rango (últimos 12 meses), cada uno con su propio fetch.
  const [cargandoSerie, setCargandoSerie] = useState(true)
  const [errorSerie, setErrorSerie] = useState<string | null>(null)
  const [cargandoTop, setCargandoTop] = useState(true)
  const [errorTop, setErrorTop] = useState<string | null>(null)

  const rango = useMemo(() => ({ desde, hasta }), [desde, hasta])

  // Carga de KPIs + datos dependientes del rango.
  const cargarRango = useCallback(() => {
    setCargando(true)
    setErrorRango(null)
    Promise.allSettled([
      api.reportes.resumen(rango),
      api.reportes.produccion({ ...rango, agrupar }),
      api.reportes.tiempos(rango),
      api.reportes.estimaciones(desde, hasta),
    ]).then(([resR, prodR, tiempoR, estimR]) => {
      if (resR.status === "fulfilled") {
        const r = resR.value
        setKpi({
          totalOts: r.total_ots ?? 0,
          completadas: r.completadas ?? 0,
          enProceso: r.en_proceso ?? 0,
          pctATiempo: r.pct_a_tiempo ?? null,
          muestrasATiempo: r.muestras_a_tiempo ?? 0,
          atrasadasAbiertas: r.atrasadas_abiertas ?? 0,
          itemsBajoStock: r.items_bajo_stock ?? 0,
        })
      } else {
        setKpi({
          totalOts: 0, completadas: 0, enProceso: 0,
          pctATiempo: null, muestrasATiempo: 0, atrasadasAbiertas: 0,
          itemsBajoStock: 0,
        })
      }
      setProduccion(prodR.status === "fulfilled" ? prodR.value.data ?? [] : [])
      setTiempos(tiempoR.status === "fulfilled" ? tiempoR.value : { disponible: false, etapas: [] })
      setEstimaciones(
        estimR.status === "fulfilled"
          ? estimR.value
          : { disponible: false, promedios_etapa: {}, muestras_etapa: {}, ordenes: [] }
      )
      setCargando(false)

      const fallos = [resR, prodR, tiempoR, estimR].filter(
        (r): r is PromiseRejectedResult => r.status === "rejected"
      )
      if (fallos.length > 0) {
        const msg = fallos[0].reason instanceof Error
          ? fallos[0].reason.message
          : "No se pudieron cargar los datos del reporte"
        setErrorRango(msg)
        toast.error(msg)
      }
    })
  }, [rango, desde, hasta, agrupar])

  // Las esperas tienen su propio fetch: cambiar la agrupación no tiene que
  // volver a pedir el resumen, la producción y las estimaciones.
  const cargarEsperas = useCallback(() => {
    api.reportes
      .esperas(agruparEsperas, desde, hasta)
      .then(setEsperas)
      .catch(() => setEsperas({ agrupar: agruparEsperas, filas: [], cuello: null }))
  }, [agruparEsperas, desde, hasta])

  useEffect(() => {
    cargarEsperas()
  }, [cargarEsperas])

  // Serie temporal de órdenes (independiente del rango: últimos 12 meses).
  const cargarSerie = useCallback(() => {
    setCargandoSerie(true)
    setErrorSerie(null)
    api.reportes.ordenesSeries(12)
      .then((r) => setSerie(r.data ?? []))
      .catch((err) => {
        setSerie([])
        const msg = err instanceof Error ? err.message : "No se pudo cargar la serie de órdenes"
        setErrorSerie(msg)
        toast.error(msg)
      })
      .finally(() => setCargandoSerie(false))
  }, [])

  // Top clientes por cantidad de OTs (independiente del rango).
  const cargarTopClientes = useCallback(() => {
    setCargandoTop(true)
    setErrorTop(null)
    api.reportes.clientesTop(8)
      .then((r) => setTopClientes(r.data ?? []))
      .catch((err) => {
        setTopClientes([])
        const msg = err instanceof Error ? err.message : "No se pudo cargar el top de clientes"
        setErrorTop(msg)
        toast.error(msg)
      })
      .finally(() => setCargandoTop(false))
  }, [])

  useEffect(() => {
    cargarSerie()
    cargarTopClientes()
  }, [cargarSerie, cargarTopClientes])

  useEffect(() => {
    cargarRango()
  }, [cargarRango])

  // Exportar la producción del rango actual a CSV.
  const handleExport = useCallback(() => {
    try {
      const filas = produccion.map((p) => ({
        grupo: p.grupo,
        ots: p.ots,
        cantidad: p.cantidad,
        kg: p.kg,
      }))
      descargarCSV(`produccion_${agrupar}_${desde}_a_${hasta}`, filas)
      toast.success("CSV exportado")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo exportar el CSV")
    }
  }, [produccion, agrupar, desde, hasta])

  return (
    <PageContainer>

      {/* ── Header ── */}
      <PageHeader title="Reportes" subtitle="KPIs de producción, tiempos y stock" />

      {/* ── Toolbar: rango + export ── */}
      <ReportesToolbar
        desde={desde}
        hasta={hasta}
        onDesde={setDesde}
        onHasta={setHasta}
        onExport={handleExport}
        exportDisabled={produccion.length === 0}
        loading={cargando}
      />

      {/* ── KPI cards ── */}
      {cargando ? (
        <KpiCardsSkeleton />
      ) : errorRango ? (
        <ErrorBlock message={errorRango} onRetry={cargarRango} />
      ) : (
        kpi && <KpiCards data={kpi} />
      )}

      {/* ── Producción (con su selector) · serie temporal + tiempos entre etapas ── */}
      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <ProduccionCard
          data={produccion}
          agrupar={agrupar}
          onAgrupar={setAgrupar}
          cargando={cargando}
          error={errorRango}
          onRetry={cargarRango}
        />
        <div className="grid grid-cols-1 gap-5 xl:grid-rows-2">
          <OrdenesTiempoCard data={serie} cargando={cargandoSerie} error={errorSerie} onRetry={cargarSerie} />
          <TiemposEtapasCard
            etapas={tiempos.etapas ?? []}
            disponible={!!tiempos.disponible}
            cargando={cargando}
            error={errorRango}
            onRetry={cargarRango}
          />
        </div>
      </div>

      {/* ── Cumplimiento de plazos: cuándo termina cada orden (RF-13 · RF-14) ── */}
      {cargando ? (
        <ChartSkeleton />
      ) : errorRango ? (
        <ErrorBlock message={errorRango} onRetry={cargarRango} />
      ) : (
        <EstimacionesTabla datos={estimaciones} />
      )}

      {/* ── Cuellos de botella (RF-15) · Top clientes ── */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <EsperasTabla
          datos={esperas}
          agrupar={agruparEsperas}
          onAgrupar={setAgruparEsperas}
        />
        <TopClientesCard data={topClientes ?? []} cargando={cargandoTop} error={errorTop} onRetry={cargarTopClientes} />
      </div>

    </PageContainer>
  )
}
