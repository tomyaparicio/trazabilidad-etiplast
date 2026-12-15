"use client"

import { AlertCircle, RefreshCw } from "lucide-react"
import type { ClienteTop } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Avatar, TARJETA, TarjetaCabecera } from "./estados"

const nf = new Intl.NumberFormat("es-AR")

/** Ranking de clientes por cantidad de OTs: número, avatar, nombre con barra y totales. */
export function TopClientesCard({
  data, cargando, error, onRetry,
}: {
  data: ClienteTop[]
  cargando: boolean
  error: string | null
  onRetry: () => void
}) {
  const max = data[0]?.ots || 1

  return (
    <section className={TARJETA}>
      <TarjetaCabecera titulo="Top clientes" subtitulo="Por cantidad de órdenes de trabajo" />

      {cargando ? (
        <div className="mt-5 space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-32 rounded-full" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
          <AlertCircle className="size-7 text-bad" strokeWidth={1.75} />
          <p className="max-w-sm text-base text-foreground-2">{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-4" />
            Reintentar
          </Button>
        </div>
      ) : data.length === 0 ? (
        <div className="py-10 text-center text-base text-foreground-2">Sin órdenes registradas</div>
      ) : (
        <ol className="mt-3.5 flex flex-col">
          {data.map((c, i) => (
            <li
              key={c.cliente_id}
              className="grid grid-cols-[1.375rem_2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-b border-border py-3 last:border-0 last:pb-0 md:grid-cols-[1.375rem_2.5rem_minmax(0,1fr)_auto]"
            >
              <span className="text-[0.9375rem] font-bold tabular-nums text-muted-foreground">{i + 1}</span>
              <Avatar nombre={c.marca} />
              <div className="min-w-0">
                <b className="mb-1.5 block truncate text-base font-semibold text-foreground">{c.marca}</b>
                <div className="h-2 overflow-hidden rounded-full bg-subtle">
                  <div className="h-full rounded-full bg-lila" style={{ width: `${Math.round((c.ots / max) * 100)}%` }} />
                </div>
              </div>
              <span className="col-start-3 whitespace-nowrap text-[0.9375rem] tabular-nums text-foreground-2 md:col-start-auto md:text-right">
                <b className="text-base font-bold text-foreground">{nf.format(c.ots)} OTs</b> · {nf.format(c.cantidad)} u.
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
