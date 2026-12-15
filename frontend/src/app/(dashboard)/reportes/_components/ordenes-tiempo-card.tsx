"use client"

import type { OrdenesSeriePunto } from "@/lib/api/types"
import { TrendingUp } from "lucide-react"
import { EmptyState } from "@/components/ui/empty-state"
import { ChartSkeleton, ErrorBlock, TARJETA, TarjetaCabecera } from "./estados"

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
const MESES_A_MOSTRAR = 6

/** "2026-06" → "Jun". */
function mesCorto(clave: string): string {
  return MESES[Number(clave.split("-")[1]) - 1] ?? clave
}

/**
 * OTs creadas por mes: columnas con la cantidad en una píldora debajo; el mes
 * actual (el último) va en lila pleno. Se muestran los últimos seis meses.
 */
export function OrdenesTiempoCard({
  data, cargando, error, onRetry,
}: {
  data: OrdenesSeriePunto[]
  cargando: boolean
  error: string | null
  onRetry: () => void
}) {
  if (cargando) return <ChartSkeleton />
  if (error) return <ErrorBlock message={error} onRetry={onRetry} />
  if (data.length === 0) {
    return (
      <EmptyState
        icon={<TrendingUp className="size-7" strokeWidth={1.75} />}
        title="Sin datos de órdenes"
        description="Todavía no hay órdenes registradas en los últimos 12 meses."
      />
    )
  }

  const meses = data.slice(-MESES_A_MOSTRAR)
  const maximo = Math.max(1, ...meses.map((m) => m.cantidad))

  return (
    <section className={`${TARJETA} flex flex-col`}>
      <TarjetaCabecera titulo="Órdenes en el tiempo" subtitulo="OTs creadas por mes" />
      <ol
        className="mt-[1.375rem] grid gap-2 sm:gap-3"
        style={{ gridTemplateColumns: `repeat(${meses.length}, minmax(0, 1fr))` }}
      >
        {meses.map((m, i) => {
          const actual = i === meses.length - 1
          return (
            <li key={m.mes} className="flex flex-col items-center gap-2">
              <div className="flex h-[9.375rem] w-full items-end">
                <i
                  className={`block w-full rounded-2xl ${actual ? "bg-lila" : "bg-lila-soft"}`}
                  style={{ height: `${Math.max(4, Math.round((m.cantidad / maximo) * 100))}%` }}
                />
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${
                  actual ? "bg-lila text-card" : "bg-subtle text-foreground-2"
                }`}
              >
                {m.cantidad}
              </span>
              <span className="text-sm font-semibold text-muted-foreground">{mesCorto(m.mes)}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
