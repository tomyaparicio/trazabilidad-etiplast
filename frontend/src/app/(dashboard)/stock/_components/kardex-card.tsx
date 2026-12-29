"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { api } from "@/lib/api"
import type { StockItem, StockMovimiento, TipoStockMovimiento } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Pagination } from "@/components/ui/pagination"
import { AlertTriangle, History, RefreshCw } from "lucide-react"

/** El backend devuelve usuario_nombre en el to_dict aunque el tipo no lo declare */
type MovimientoConUsuario = StockMovimiento & { usuario_nombre?: string | null }

const TIPO_BADGE: Record<TipoStockMovimiento, { label: string; variant: "ok" | "bad" | "info"; color: string }> = {
  ingreso: { label: "Ingreso", variant: "ok",   color: "text-ok" },
  egreso:  { label: "Egreso",  variant: "bad",  color: "text-bad" },
  ajuste:  { label: "Ajuste",  variant: "info", color: "text-info" },
}

const nf = new Intl.NumberFormat("es-AR")

/** Columnas del kardex (maqueta): movimiento · cantidad · fecha · stock resultante · motivo · lote · usuario. */
const COLS = "xl:grid-cols-[6.875rem_8.125rem_10rem_9.375rem_minmax(0,1fr)_9.375rem_9.375rem]"

function formatFecha(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString("es-AR", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      })
    : "—"
}

/** Celda: en pantallas chicas lleva su rótulo arriba; desde `xl` el rótulo vive en el encabezado. */
function Celda({ rotulo, className = "", children }: { rotulo: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span className="mb-0.5 block text-sm font-semibold text-muted-foreground xl:hidden">{rotulo}</span>
      {children}
    </div>
  )
}

interface KardexCardProps {
  item: StockItem | null
  /** Cambia cuando se registra/edita algo: el historial se vuelve a pedir. */
  refreshKey: number
}

/**
 * Kardex del ítem elegido, como tarjeta debajo de la tabla (maqueta): el
 * historial de movimientos con tipo, cantidad con signo, stock resultante,
 * motivo, lote y usuario. Antes vivía en un panel lateral.
 */
export function KardexCard({ item, refreshKey }: KardexCardProps) {
  const [movimientos, setMovimientos] = useState<MovimientoConUsuario[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const requestIdRef = useRef(0)

  const perPage = 20

  const itemId = item?.id

  useEffect(() => {
    setPage(1)
  }, [itemId])

  const fetchMovimientos = useCallback(() => {
    if (itemId == null) return
    // Token de request en vuelo: ignora respuestas fuera de orden (item/página
    // cambiados antes de que resuelva) y también sirve como retry manual.
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(false)
    return api.stock.movimientos(itemId, { page, per_page: perPage })
      .then((res) => {
        if (requestIdRef.current !== requestId) return
        setMovimientos((res.data as MovimientoConUsuario[]) || [])
        setTotal(res.total || 0)
      })
      .catch((err) => {
        if (requestIdRef.current !== requestId) return
        console.error(err)
        setError(true)
      })
      .finally(() => {
        if (requestIdRef.current === requestId) setLoading(false)
      })
    // refreshKey: pedir de nuevo tras registrar un movimiento.
  }, [itemId, page, refreshKey])

  useEffect(() => {
    fetchMovimientos()
  }, [fetchMovimientos])

  if (!item) return null
  const unidad = item.unidad || ""

  /** Cambio real del stock: en un ajuste `cantidad` es el valor nuevo, no la diferencia. */
  function delta(m: MovimientoConUsuario): number | null {
    if (m.stock_anterior != null && m.stock_resultante != null) return m.stock_resultante - m.stock_anterior
    if (m.cantidad == null) return null
    return m.tipo === "egreso" ? -m.cantidad : m.cantidad
  }
  const conSigno = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf.format(Math.abs(n))}`

  return (
    <section
      id="kardex"
      className="scroll-mt-24 overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border"
    >
      <div className="p-[1.375rem_1.5rem]">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 font-display text-[1.3125rem] font-bold text-foreground">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-lila">
              <History className="size-5" strokeWidth={1.75} />
            </span>
            Kardex
            <span className="ml-1 min-w-0 font-sans text-[0.875rem] font-semibold text-muted-foreground">
              {item.codigo ? <span className="font-mono text-lila">{item.codigo}</span> : null}
              {item.codigo ? " · " : ""}
              {item.nombre}
            </span>
          </h2>
          <div className="text-right">
            <small className="block text-sm text-muted-foreground">Stock actual</small>
            <b className="font-display text-[1.875rem] font-normal leading-tight tabular-nums text-foreground">
              {nf.format(item.stock_actual ?? 0)} {unidad}
            </b>
          </div>
        </div>

        <div className="mt-2.5">
          {loading ? (
            <div className="space-y-3 pt-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-2xl bg-skeleton" />
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <div className="flex size-16 items-center justify-center rounded-full bg-bad-soft text-bad">
                <AlertTriangle className="size-7" strokeWidth={1.75} />
              </div>
              <p className="text-lg font-semibold text-foreground">No se pudo cargar el kardex</p>
              <p className="max-w-[16.25rem] text-base text-foreground-2">Puede ser un problema de conexión. Intentá de nuevo.</p>
              <Button onClick={fetchMovimientos} variant="outline" className="mt-1">
                <RefreshCw className="size-4" />
                Reintentar
              </Button>
            </div>
          ) : movimientos.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <div className="flex size-16 items-center justify-center rounded-full bg-subtle text-muted-foreground">
                <History className="size-7" strokeWidth={1.75} />
              </div>
              <p className="text-lg font-semibold text-foreground">Sin movimientos</p>
              <p className="text-base text-foreground-2">Este ítem todavía no registra movimientos de stock</p>
            </div>
          ) : (
            <>
              <div className={`hidden h-10 items-center gap-3.5 border-b border-border px-1 text-sm font-semibold text-muted-foreground xl:grid ${COLS}`}>
                <span>Movimiento</span>
                <span>Cantidad</span>
                <span>Fecha</span>
                <span className="text-right">Stock resultante</span>
                <span>Motivo</span>
                <span>Lote</span>
                <span>Usuario</span>
              </div>
              <ul>
                {movimientos.map((m) => {
                  const badge = TIPO_BADGE[m.tipo] ?? TIPO_BADGE.ajuste
                  const d = delta(m)
                  return (
                    <li
                      key={m.id}
                      className={`grid grid-cols-2 items-center gap-x-3.5 gap-y-3 border-b border-border px-1 py-4 last:border-0 sm:grid-cols-3 xl:min-h-[4.375rem] xl:py-2.5 ${COLS}`}
                    >
                      <div className="min-w-0">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>
                      <Celda rotulo="Cantidad">
                        <b className={`text-base font-bold tabular-nums ${badge.color}`}>
                          {d == null ? "—" : `${conSigno(d)} ${unidad}`}
                        </b>
                      </Celda>
                      <Celda rotulo="Fecha" className="col-span-2 sm:col-span-1">
                        <span className="text-[0.9375rem] tabular-nums text-foreground-2">{formatFecha(m.created_at)}</span>
                      </Celda>
                      <Celda rotulo="Stock resultante" className="xl:text-right">
                        <b className="text-base font-bold tabular-nums text-foreground">
                          {nf.format(m.stock_resultante ?? 0)} {unidad}
                        </b>
                      </Celda>
                      <Celda rotulo="Motivo" className="col-span-2 sm:col-span-2 xl:col-span-1">
                        <span className="text-base text-foreground">{m.motivo || "—"}</span>
                        {m.observaciones && (
                          <span className="mt-0.5 block text-[0.9375rem] italic text-foreground-2">{m.observaciones}</span>
                        )}
                      </Celda>
                      <Celda rotulo="Lote">
                        <span className="font-mono text-sm text-foreground-2">{m.lote || "—"}</span>
                      </Celda>
                      <Celda rotulo="Usuario">
                        <span className="text-[0.9375rem] text-foreground-2">{m.usuario_nombre || "—"}</span>
                      </Celda>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </div>

      {!loading && !error && <Pagination page={page} perPage={perPage} total={total} onPageChange={setPage} />}
    </section>
  )
}
