"use client"

import type { ProduccionPunto } from "@/lib/api/types"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorBlock, Pestanas, TARJETA, TarjetaCabecera } from "./estados"

export const AGRUPACIONES = [
  { value: "maquina", label: "Máquina" },
  { value: "cliente", label: "Cliente" },
  { value: "operador", label: "Operador" },
  { value: "mes", label: "Mes" },
] as const
export type Agrupacion = (typeof AGRUPACIONES)[number]["value"]

const nf = new Intl.NumberFormat("es-AR")

/**
 * Producción por máquina / cliente / operador / mes: barras horizontales como
 * la maqueta (la más larga en lila pleno, el resto en lila suave). El selector
 * va en la cabecera de la tarjeta.
 */
export function ProduccionCard({
  data, agrupar, onAgrupar, cargando, error, onRetry,
}: {
  data: ProduccionPunto[]
  agrupar: Agrupacion
  onAgrupar: (a: Agrupacion) => void
  cargando: boolean
  error: string | null
  onRetry: () => void
}) {
  // Por mes el orden cronológico es lo que se lee; en el resto, de mayor a menor.
  const filas = agrupar === "mes" ? data : [...data].sort((a, b) => b.cantidad - a.cantidad)
  const maximo = Math.max(1, ...filas.map((f) => f.cantidad))
  const unidad = AGRUPACIONES.find((a) => a.value === agrupar)?.label.toLowerCase()

  return (
    <section className={`${TARJETA} flex flex-col`}>
      <TarjetaCabecera titulo="Producción" subtitulo={`Unidades por ${unidad}`}>
        <Pestanas items={AGRUPACIONES} value={agrupar} onChange={onAgrupar} label="Agrupar producción" />
      </TarjetaCabecera>

      {cargando ? (
        <Skeleton className="mt-5 h-[18rem] w-full rounded-2xl" />
      ) : error ? (
        <ErrorBlock message={error} onRetry={onRetry} />
      ) : filas.length === 0 ? (
        <p className="py-16 text-center text-base text-foreground-2">Sin datos para el rango seleccionado</p>
      ) : (
        <ul className="mt-[1.375rem] flex flex-col gap-[2.5rem]">
          {filas.map((f, i) => (
            <li
              key={f.grupo}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4.875rem] md:gap-x-3.5"
            >
              <span className="min-w-0 text-base font-semibold text-foreground md:whitespace-nowrap">{f.grupo}</span>
              <b className="text-right text-base font-bold tabular-nums text-foreground md:order-3">{nf.format(f.cantidad)}</b>
              <span className="col-span-2 h-5 overflow-hidden rounded-full bg-subtle md:order-2 md:col-span-1">
                <i
                  className={`block h-full rounded-full ${f.cantidad === maximo && i === 0 ? "bg-lila" : "bg-lila-soft"}`}
                  style={{ width: `${Math.round((f.cantidad / maximo) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
