"use client"

import { Box, CheckCircle2, ClipboardList, Clock, TriangleAlert, Wrench, type LucideIcon } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"

export interface KpiData {
  totalOts: number
  completadas: number
  enProceso: number
  /**
   * Porcentaje a tiempo (0-100), o null cuando ninguna orden del rango tiene
   * plazo cargado. Null y no 0: un 0% afirma que ninguna salió en término, y
   * no tener con qué medir es otra cosa.
   */
  pctATiempo: number | null
  /** Sobre cuántas órdenes se calculó. Va SIEMPRE junto al porcentaje. */
  muestrasATiempo: number
  /** Órdenes sin terminar con el plazo ya vencido. */
  atrasadasAbiertas: number
  itemsBajoStock: number
}

type Tono = "neutral" | "ok" | "bad" | "warn"

const TONO_ICONO: Record<Tono, string> = {
  neutral: "bg-subtle text-lila",
  ok: "bg-ok-soft text-ok",
  bad: "bg-bad-soft text-bad",
  warn: "bg-warn-soft text-warn",
}

const TONO_NUMERO: Record<Tono, string> = {
  neutral: "text-foreground",
  ok: "text-ok",
  bad: "text-bad",
  warn: "text-warn",
}

// Tarjeta KPI de la maqueta (`.kp6`): etiqueta + ícono en círculo, número
// grande en Century Gothic liviano (peso 400, NO negrita) y una línea de
// contexto. El número toma el color del tono: verde lo bueno, rojo lo que hay
// que atender, amarillo oscuro el stock.
function KpiCard({
  label, value, sub, icon: Icon, tono = "neutral",
}: {
  label: string
  value: number | string
  sub?: string
  icon: LucideIcon
  tono?: Tono
}) {
  const nf = new Intl.NumberFormat("es-AR")
  return (
    <section className="rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card dark:border dark:border-border">
      <div className="flex items-center justify-between gap-2 text-base font-semibold text-foreground-2">
        <span>{label}</span>
        <span className={`flex size-[2.375rem] shrink-0 items-center justify-center rounded-full ${TONO_ICONO[tono]}`}>
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
      </div>
      <p className={`stat-num mt-1 text-[2.875rem] font-normal ${TONO_NUMERO[tono]}`}>
        {typeof value === "number" ? nf.format(value) : value}
      </p>
      {sub && <p className="mt-1.5 text-[0.875rem] leading-[1.35] text-muted-foreground">{sub}</p>}
    </section>
  )
}

/**
 * Skeleton del grid de KPIs — mismas dimensiones/grid que KpiCards para que no
 * haya salto de layout cuando los datos reales reemplazan el placeholder.
 */
export function KpiCardsSkeleton() {
  return (
    <div className="kpis grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card dark:border dark:border-border">
          <Skeleton className="h-4 w-24 rounded-full" />
          <Skeleton className="mt-4 h-9 w-16 rounded-full" />
          <Skeleton className="mt-3 h-4 w-32 rounded-full" />
        </div>
      ))}
    </div>
  )
}

/** Grid de tarjetas KPI del reporte. */
export function KpiCards({ data }: { data: KpiData }) {
  const nf = new Intl.NumberFormat("es-AR")
  const pctTexto = data.pctATiempo != null ? `${data.pctATiempo}%` : "—"

  return (
    <div className="kpis grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <KpiCard
        label="Total OTs"
        icon={ClipboardList}
        value={data.totalOts}
        sub="En el rango seleccionado"
      />
      <KpiCard
        label="Completadas"
        icon={CheckCircle2}
        tono="ok"
        value={data.completadas}
        sub={
          data.totalOts > 0
            ? `${Math.round((data.completadas / data.totalOts) * 100)}% del total`
            : "Sin órdenes"
        }
      />
      <KpiCard
        label="En proceso"
        icon={Wrench}
        value={data.enProceso}
        sub="Órdenes activas"
      />
      {/* El porcentaje NUNCA va solo: sin el denominador, un 100% sobre dos
          órdenes se lee igual que sobre doscientas. Las órdenes cargadas antes
          de que existiera el campo de plazo no tienen con qué medirse y quedan
          fuera de la cuenta, así que la muestra puede ser mucho menor que el
          total de OTs del rango — y eso tiene que verse. */}
      <KpiCard
        label="A tiempo"
        icon={Clock}
        tono="ok"
        value={pctTexto}
        sub={
          data.pctATiempo != null
            ? `Sobre ${nf.format(data.muestrasATiempo)} ${data.muestrasATiempo === 1 ? "orden con plazo" : "órdenes con plazo"}`
            : "Ninguna orden del rango tiene plazo cargado"
        }
      />
      <KpiCard
        label="Atrasadas"
        icon={TriangleAlert}
        value={data.atrasadasAbiertas}
        tono={data.atrasadasAbiertas > 0 ? "bad" : "neutral"}
        sub={
          data.atrasadasAbiertas > 0
            ? "Sin terminar y con el plazo vencido"
            : "Ninguna abierta pasada de fecha"
        }
      />
      <KpiCard
        label="Bajo stock"
        icon={Box}
        tono="warn"
        value={data.itemsBajoStock}
        sub={
          data.itemsBajoStock > 0
            ? `${nf.format(data.itemsBajoStock)} ítems bajo mínimo`
            : "Stock en niveles"
        }
      />
    </div>
  )
}
