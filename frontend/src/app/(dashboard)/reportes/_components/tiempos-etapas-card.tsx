"use client"

import { Clock } from "lucide-react"
import type { TiempoEtapa } from "@/lib/api/types"
import { ChartSkeleton, ErrorBlock, TARJETA, TarjetaCabecera } from "./estados"

const nf1 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 })

/** Días promedio entre etapas: barras horizontales con el valor a la derecha. */
export function TiemposEtapasCard({
  etapas, disponible, cargando, error, onRetry,
}: {
  etapas: TiempoEtapa[]
  disponible: boolean
  cargando: boolean
  error: string | null
  onRetry: () => void
}) {
  if (cargando) return <ChartSkeleton />
  if (error) return <ErrorBlock message={error} onRetry={onRetry} />

  // Sólo etapas con muestras y promedio válido.
  const filas = etapas.filter((e) => e.muestras > 0 && e.dias_promedio !== null)
  const maximo = Math.max(0.1, ...filas.map((e) => e.dias_promedio ?? 0))

  return (
    <section className={`${TARJETA} flex flex-col`}>
      <TarjetaCabecera titulo="Tiempos entre etapas" subtitulo="Días promedio por transición" />
      {!disponible || filas.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <Clock className="mb-3 size-8 text-muted-foreground" strokeWidth={1.5} />
          <p className="text-[0.9375rem] text-foreground-2">
            No hay suficientes fechas de etapas registradas para calcular tiempos.
          </p>
          <p className="mt-1 text-[0.9375rem] text-foreground-2">
            Cargá las fechas de extrusión, impresión, troquelado y entrega en las órdenes.
          </p>
        </div>
      ) : (
        <ul className="mt-5 flex flex-col gap-[2.5rem]">
          {filas.map((e) => (
            <li
              key={e.clave}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(0,11.875rem)_minmax(0,1fr)_3.625rem] md:gap-x-3.5"
              title={`${e.muestras} ${e.muestras === 1 ? "orden" : "órdenes"}`}
            >
              <span className="min-w-0 text-base font-semibold text-foreground md:whitespace-nowrap">{e.etapa}</span>
              <b className="text-right text-base font-bold tabular-nums text-foreground md:order-3">
                {nf1.format(e.dias_promedio ?? 0)} d
              </b>
              <span className="col-span-2 h-5 overflow-hidden rounded-full bg-subtle md:order-2 md:col-span-1">
                <i
                  className="block h-full rounded-full bg-lila"
                  style={{ width: `${Math.round(((e.dias_promedio ?? 0) / maximo) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
