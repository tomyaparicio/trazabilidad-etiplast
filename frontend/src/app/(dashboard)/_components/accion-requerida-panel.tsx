"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle, ArrowRight, ClipboardList, FileText, PackageX, CheckCircle2,
} from "lucide-react"
import { api } from "@/lib/api"
import { Badge } from "@/components/ui/badge"
import type { OrdenTrabajo, Presupuesto, StockItem } from "@/lib/api/types"

type TabKey = "pendientes" | "aprobar" | "stock"

const money = (v: number | null) =>
  v == null ? "—" : "$ " + new Intl.NumberFormat("es-AR").format(Math.round(v))

/**
 * Panel "Requiere acción": segmented control con lo que necesita atención hoy —
 * órdenes pendientes, presupuestos por aprobar y stock bajo mínimo. Cada tab
 * trae datos reales y linkea a la sección correspondiente.
 */
export function AccionRequeridaPanel() {
  const [tab, setTab] = useState<TabKey>("pendientes")
  const [loading, setLoading] = useState(true)
  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>([])
  const [ordenesTotal, setOrdenesTotal] = useState(0)
  const [presus, setPresus] = useState<Presupuesto[]>([])
  const [presusTotal, setPresusTotal] = useState(0)
  const [stock, setStock] = useState<StockItem[]>([])

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.allSettled([
      api.ordenes.list({ estado: "pendiente", per_page: 6 }),
      api.presupuestos.list({ estado: "enviado", per_page: 6 }),
      api.stock.alertas(),
    ]).then(([o, p, s]) => {
      if (!alive) return
      if (o.status === "fulfilled") { setOrdenes(o.value.data ?? []); setOrdenesTotal(o.value.total ?? 0) }
      if (p.status === "fulfilled") { setPresus(p.value.data ?? []); setPresusTotal(p.value.total ?? 0) }
      if (s.status === "fulfilled") setStock(s.value ?? [])
      setLoading(false)
    })
    return () => { alive = false }
  }, [])

  const tabs = [
    { key: "pendientes" as const, label: "Pendientes", count: ordenesTotal, Icon: ClipboardList },
    { key: "aprobar" as const, label: "Por aprobar", count: presusTotal, Icon: FileText },
    { key: "stock" as const, label: "Stock bajo", count: stock.length, Icon: PackageX },
  ]

  return (
    <section className="relative overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border">
      <div className="flex flex-col gap-4 px-6 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-full bg-warn-soft text-warn">
            <AlertTriangle className="size-5" />
          </span>
          <div>
            <h2 className="font-display text-[1.3125rem] font-bold leading-tight">Requiere acción</h2>
            <p className="mt-1 text-[0.9375rem] text-foreground-2">Centro de acción</p>
          </div>
        </div>

        {/* Segmented control */}
        <div className="flex gap-0.5 rounded-full bg-subtle p-[0.3125rem]">
          {tabs.map(({ key, label, count, Icon }) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-pressed={active}
                className={`flex h-[2.625rem] items-center gap-2 rounded-full px-4 text-[0.9375rem] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                  active ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:text-foreground"
                }`}
              >
                <Icon className="size-4 shrink-0" />
                <span className="hidden sm:inline">{label}</span>
                <span className={`min-w-[1.5rem] rounded-full px-1.5 py-0.5 text-center text-sm font-bold tabular-nums ${
                  active ? "bg-warn-soft text-warn" : "bg-card text-muted-foreground"
                }`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="p-4 pt-5">
        {loading ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-[4.5rem] animate-pulse rounded-2xl bg-skeleton" />
            ))}
          </div>
        ) : tab === "pendientes" ? (
          <OrdenesList items={ordenes} />
        ) : tab === "aprobar" ? (
          <PresusList items={presus} />
        ) : (
          <StockList items={stock} />
        )}
      </div>
    </section>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-14 text-center">
      <CheckCircle2 className="size-8 text-ok" strokeWidth={1.6} />
      <p className="text-base text-foreground-2">{text}</p>
    </div>
  )
}

function Row({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group flex min-h-[4rem] items-center gap-3 rounded-2xl bg-subtle px-4 py-3 transition-colors hover:brightness-95"
    >
      {children}
    </Link>
  )
}

function OrdenesList({ items }: { items: OrdenTrabajo[] }) {
  if (!items.length) return <EmptyState text="No hay órdenes pendientes. ¡Todo en marcha!" />
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {items.map((o) => (
        <Row key={o.id} href="/ordenes">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-warn-soft text-warn">
            <ClipboardList className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate ot-code">{o.numero}</span>
            <span className="block truncate text-[0.9375rem] text-muted-foreground">{o.cliente_nombre || "Sin cliente"}</span>
          </span>
          <Badge variant="warn" className="shrink-0">Pendiente</Badge>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Row>
      ))}
    </div>
  )
}

function PresusList({ items }: { items: Presupuesto[] }) {
  if (!items.length) return <EmptyState text="No hay presupuestos esperando aprobación." />
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {items.map((p) => (
        <Row key={p.id} href="/presupuestos">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-lila-soft text-lila">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate ot-code">{p.numero}</span>
            <span className="block truncate text-[0.9375rem] text-muted-foreground">{p.cliente_marca || p.prospecto_nombre || "Sin cliente"}</span>
          </span>
          <span className="shrink-0 text-base font-bold tabular-nums">{money(p.total)}</span>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Row>
      ))}
    </div>
  )
}

function StockList({ items }: { items: StockItem[] }) {
  if (!items.length) return <EmptyState text="Todo el stock está por encima del mínimo." />
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {items.map((s) => (
        <Row key={s.id} href="/stock">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-bad-soft text-bad">
            <PackageX className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-semibold text-foreground">{s.nombre}</span>
            <span className="block truncate text-[0.9375rem] text-muted-foreground">{s.codigo}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-base font-bold tabular-nums text-bad">{s.stock_actual ?? 0} {s.unidad || ""}</span>
            <span className="block text-sm tabular-nums text-muted-foreground">mín {s.stock_minimo ?? 0}</span>
          </span>
        </Row>
      ))}
    </div>
  )
}
