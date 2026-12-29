"use client"

import { useState } from "react"
import { PageContainer } from "@/components/ui/page-container"
import Link from "next/link"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Trazabilidad } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty-state"
import {
  PackageSearch, Search, Loader2, ClipboardList, Truck, ListChecks, CalendarDays,
  AlertCircle, RefreshCw,
} from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import { PageHeader } from "@/components/ui/page-header"
import { Iniciales } from "./_components/iniciales"

// ─── Helpers ────────────────────────────────────────────────────────────────

const ESTADO_OT: Record<string, string> = {
  borrador: "Borrador", pendiente: "Pendiente", en_proceso: "En Proceso",
  completada: "Completada", cancelada: "Cancelada",
}

const ESTADO_REMITO: Record<string, string> = {
  pendiente: "Pendiente", despachado: "Despachado", entregado: "Entregado", anulado: "Anulado",
}

function fmtFecha(f: string | null | undefined, conHora = false) {
  if (!f) return "—"
  const d = f.includes("T") ? new Date(f) : new Date(f + "T00:00:00")
  return conHora
    ? d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("es-AR")
}

/** Un tramo de la cadena: círculo con ícono, título con su contador y la línea que baja al siguiente. */
function TimelineSection({
  icon, title, count, ultimo, children,
}: { icon: React.ReactNode; title: string; count: number; ultimo?: boolean; children: React.ReactNode }) {
  return (
    <div className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 pb-8 last:pb-0 sm:grid-cols-[3rem_minmax(0,1fr)] sm:gap-x-5">
      {/* Línea vertical hacia el tramo siguiente */}
      {!ultimo && (
        <div className="absolute bottom-1.5 left-[1.1875rem] top-11 w-0.5 rounded-full bg-border sm:left-[1.4375rem] sm:top-[3.25rem]" />
      )}
      <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground sm:size-12">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="flex min-h-10 items-center gap-3 sm:min-h-12">
          <h3 className="font-display text-[1.3125rem] font-bold text-foreground">{title}</h3>
          <Badge variant="lleno" className="min-w-7 justify-center">{count}</Badge>
        </div>
        <div className="mt-1.5 space-y-2.5">{children}</div>
      </div>
    </div>
  )
}

/** Cliente con sus iniciales, como en la ficha del tablero. */
function ClienteChip({ nombre }: { nombre: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 sm:min-w-[12.5rem]">
      <Iniciales nombre={nombre} />
      <b className="min-w-0 truncate text-base font-semibold text-foreground">{nombre}</b>
    </span>
  )
}

function Fecha({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-base text-foreground-2">
      <CalendarDays aria-hidden="true" className="size-[1.125rem] text-muted-foreground" />
      {children}
    </span>
  )
}

function Tile({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[1.375rem] bg-subtle px-[1.125rem] py-4">{children}</div>
}

function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="text-base text-foreground-2">{children}</p>
}

const BADGE_OT: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  borrador: "neutral", pendiente: "warn", en_proceso: "info", completada: "ok", cancelada: "bad",
}
const BADGE_REMITO: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  pendiente: "warn", despachado: "info", entregado: "ok", anulado: "bad",
}

// ─── Página ─────────────────────────────────────────────────────────────────

export default function TrazabilidadPage() {
  const [lote, setLote] = useState("")
  const [resultado, setResultado] = useState<Trazabilidad | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [buscado, setBuscado] = useState(false)

  const buscar = async () => {
    const q = lote.trim()
    if (!q || loading) return // evita doble submit (Enter + click, o Enter repetido)
    setLoading(true); setError(""); setResultado(null)
    try {
      const res = await api.trazabilidad.porLote(q)
      setResultado(res)
      setBuscado(true)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al buscar el lote"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  const sinResultados =
    resultado &&
    resultado.ordenes.length === 0 &&
    resultado.remitos.length === 0 &&
    resultado.movimientos_stock.length === 0

  return (
    <PageContainer className="max-w-[70rem]">
      {/* ── Header ── */}
      <PageHeader title="Trazabilidad" subtitle="Seguimiento por lote: órdenes, bobinas, stock y remitos" />

      {/* ── Búsqueda: el rótulo chico arriba y el lote grande, como en la maqueta ── */}
      <div className="flex flex-col gap-3 rounded-[2rem] bg-card p-3 shadow-card sm:flex-row sm:items-center sm:rounded-full sm:py-2.5 sm:pl-[1.625rem] sm:pr-2.5">
        <label className="flex min-w-0 flex-1 items-center gap-4 text-muted-foreground max-sm:px-3 max-sm:pt-2">
          <Search aria-hidden="true" className="size-6 shrink-0" />
          <span className="min-w-0 flex-1">
            <small className="block text-sm text-muted-foreground">Número de lote (ej: L-20260610-0042)</small>
            <Input
              placeholder="L-20260610-0042"
              value={lote}
              onChange={(e) => setLote(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") buscar() }}
              disabled={loading}
              aria-label="Número de lote"
              className="mt-0.5 h-9 border-0 bg-transparent px-0 font-mono text-2xl tracking-[0.02em] text-foreground shadow-none focus-visible:ring-0"
            />
          </span>
        </label>
        <Button onClick={buscar} disabled={loading || !lote.trim()} size="lg" className="h-[3.875rem] w-full gap-2 px-[2.125rem] text-lg sm:w-auto">
          {loading ? <Loader2 className="size-5 animate-spin" /> : <Search className="size-5" />}
          Buscar
        </Button>
      </div>

      {/* ── Error + reintentar ── */}
      {error && (
        <EmptyState
          icon={<AlertCircle className="size-8" strokeWidth={1.5} />}
          title="No se pudo buscar el lote"
          description={error}
          action={
            <Button variant="outline" onClick={buscar} className="gap-2">
              <RefreshCw className="size-4" />
              Reintentar
            </Button>
          }
        />
      )}

      {/* ── Estado inicial ── */}
      {!buscado && !loading && !error && (
        <EmptyState
          icon={<PackageSearch className="size-8" strokeWidth={1.5} />}
          title="Buscá un lote para rastrear"
          description="Ingresá el número de lote de una orden, bobina o remito para ver toda su cadena de trazabilidad"
        />
      )}

      {/* ── Buscando: la cadena, con sus tres tramos ── */}
      {loading && (
        <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.875rem] sm:pb-[1.875rem] sm:pt-[1.625rem]">
          <AvisoCargando>Buscando el lote…</AvisoCargando>
          <Skeleton className="h-6 w-3/5 rounded-full" />
          <div className="mt-6 space-y-8">
            {[0, 1, 2].map((i) => (
              <div key={i} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[3rem_minmax(0,1fr)] sm:gap-x-5">
                <Skeleton className="size-10 rounded-full sm:size-12" />
                <div className="space-y-3.5">
                  <div className="flex min-h-10 items-center sm:min-h-12"><Skeleton className="h-5 w-44 rounded-full" /></div>
                  <div className="space-y-2.5 rounded-[1.375rem] bg-subtle px-[1.125rem] py-4">
                    <Skeleton className="h-4 w-2/5 rounded-full" />
                    <Skeleton className="h-4 w-3/5 rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Sin resultados ── */}
      {resultado && sinResultados && (
        <EmptyState
          icon={<PackageSearch className="size-8" strokeWidth={1.5} />}
          title="Sin resultados para este lote"
          description={`No se encontraron órdenes, movimientos de stock ni remitos con el lote "${resultado.lote}".`}
        />
      )}

      {/* ── Cadena de trazabilidad ── */}
      {resultado && !sinResultados && (
        <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.875rem] sm:pb-[1.875rem] sm:pt-[1.625rem]">
          <h2 className="font-display text-[1.3125rem] font-bold text-foreground">
            Cadena de trazabilidad del lote{" "}
            <span className="ot-code ml-1.5 break-all text-xl tracking-[0.02em]">{resultado.lote}</span>
          </h2>

          <div className="mt-6">
            {/* ── Órdenes de trabajo ── */}
            <TimelineSection
              icon={<ClipboardList className="size-[1.375rem]" />}
              title="Órdenes de trabajo"
              count={resultado.ordenes.length}
            >
              {resultado.ordenes.length === 0 ? (
                <Vacio>Sin órdenes asociadas a este lote</Vacio>
              ) : resultado.ordenes.map((ot) => (
                <Tile key={ot.id}>
                  <div className="flex flex-wrap items-center gap-x-[1.125rem] gap-y-3">
                    <Link
                      href={`/print/ordenes/${ot.id}`}
                      target="_blank"
                      className="ot-code text-xl underline underline-offset-4"
                    >
                      {ot.numero}
                    </Link>
                    <ClienteChip nombre={ot.cliente_nombre ?? `Cliente #${ot.cliente_id}`} />
                    <Fecha>{fmtFecha(ot.fecha)}</Fecha>
                    <Badge variant={BADGE_OT[ot.estado] ?? "neutral"}>
                      {ESTADO_OT[ot.estado] ?? ot.estado}
                    </Badge>
                  </div>

                  {/* Bobinas: la del lote buscado va en azul */}
                  {ot.bobinas?.length > 0 && (
                    <div className="mt-3.5 flex flex-col gap-2 border-t border-border pt-3.5">
                      <span className="text-sm font-semibold text-muted-foreground">Bobinas</span>
                      {ot.bobinas.map((b, i) => {
                        const esLote = !!b.numero_lote && b.numero_lote === resultado.lote
                        return (
                          <div
                            key={b.id ?? i}
                            className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-3.5 py-2.5 text-base sm:grid sm:grid-cols-[2.75rem_5.625rem_6.25rem_minmax(0,1fr)] sm:gap-x-2.5 ${
                              esLote ? "bg-hero text-white" : "bg-card text-foreground-2"
                            }`}
                          >
                            <span className={`font-bold ${esLote ? "" : "text-muted-foreground"}`}>#{i + 1}</span>
                            <b className={`font-bold ${esLote ? "" : "text-foreground"}`}>
                              {b.metros != null ? `${b.metros} m` : "— m"}
                            </b>
                            <span>{b.kg_bob != null ? `${b.kg_bob} kg` : "— kg"}</span>
                            {b.numero_lote && <span className="min-w-0 break-all font-mono">{b.numero_lote}</span>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Tile>
              ))}
            </TimelineSection>

            {/* ── Movimientos de stock ── */}
            <TimelineSection
              icon={<ListChecks className="size-[1.375rem]" />}
              title="Movimientos de stock"
              count={resultado.movimientos_stock.length}
            >
              {resultado.movimientos_stock.length === 0 ? (
                <Vacio>Sin movimientos de stock con este lote</Vacio>
              ) : resultado.movimientos_stock.map((m) => (
                <Tile key={m.id}>
                  <div className="grid gap-x-3.5 gap-y-2 sm:grid-cols-[6.25rem_minmax(0,1fr)_8.125rem_11.875rem] sm:items-center">
                    <span>
                      <Badge variant={m.tipo === "ingreso" ? "ok" : m.tipo === "egreso" ? "bad" : "neutral"} className="capitalize">
                        {m.tipo}
                      </Badge>
                    </span>
                    <div className="min-w-0">
                      <Link href="/stock" className="block text-[1.0625rem] font-semibold text-foreground hover:underline">
                        {m.stock_item_nombre ?? `Ítem #${m.stock_item_id}`}
                      </Link>
                      {m.motivo && <small className="text-[0.9375rem] text-muted-foreground">({m.motivo})</small>}
                    </div>
                    <b className="text-lg font-bold tabular-nums text-foreground sm:text-right">
                      {m.cantidad != null
                        ? `${m.tipo === "ingreso" ? "+" : m.tipo === "egreso" ? "−" : ""}${Math.abs(m.cantidad).toLocaleString("es-AR")}`
                        : "—"}
                    </b>
                    <span className="text-[0.9375rem] text-foreground-2 sm:text-right">{fmtFecha(m.created_at, true)}</span>
                  </div>
                </Tile>
              ))}
            </TimelineSection>

            {/* ── Remitos ── */}
            <TimelineSection
              icon={<Truck className="size-[1.375rem]" />}
              title="Remitos"
              count={resultado.remitos.length}
              ultimo
            >
              {resultado.remitos.length === 0 ? (
                <Vacio>Sin remitos con ítems de este lote</Vacio>
              ) : resultado.remitos.map((r) => (
                <Tile key={r.id}>
                  <div className="flex flex-wrap items-center gap-x-[1.125rem] gap-y-3">
                    <Link
                      href={`/print/remitos/${r.id}`}
                      target="_blank"
                      className="ot-code text-xl underline underline-offset-4"
                    >
                      {r.numero}
                    </Link>
                    <ClienteChip nombre={r.cliente_nombre ?? `Cliente #${r.cliente_id}`} />
                    <Fecha>{fmtFecha(r.fecha)}</Fecha>
                    <Badge variant={BADGE_REMITO[r.estado] ?? "neutral"}>
                      {ESTADO_REMITO[r.estado] ?? r.estado}
                    </Badge>
                  </div>
                  {r.items?.length > 0 && (
                    <ul className="mt-3 space-y-1 border-t border-border pt-3 text-[1.0625rem] text-foreground-2">
                      {r.items.filter((i) => i.lote === resultado.lote).map((i) => (
                        <li key={i.id} className="before:text-lila before:content-['•_']">
                          {i.descripcion ?? "Ítem"} —{" "}
                          <b className="font-bold text-foreground">
                            {i.cantidad != null ? `${i.cantidad.toLocaleString("es-AR")} ${i.unidad ?? ""}`.trim() : "—"}
                          </b>
                        </li>
                      ))}
                    </ul>
                  )}
                </Tile>
              ))}
            </TimelineSection>
          </div>
        </section>
      )}
    </PageContainer>
  )
}
