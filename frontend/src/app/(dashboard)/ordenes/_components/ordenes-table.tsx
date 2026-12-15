"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { OrdenTrabajo, EstadoOrden, ClavePaso } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { usePermisos } from "@/components/permisos-provider"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Pagination } from "@/components/ui/pagination"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  ClipboardList, Plus, Search, Pencil, Trash2, FileText,
  AlertTriangle, RotateCcw, Droplet, Layers, Scissors, Check,
} from "lucide-react"
import { ClienteAvatar } from "../../facturas/_components/cliente-avatar"
import { OrdenDetailDialog } from "./orden-detail-dialog"
import { EscanearOrdenButton } from "./escanear-orden-button"
import type { OrderPrefill } from "@/lib/voice/types"

// ─── Helpers de estado ─────────────────────────────────────────────────────

const ESTADOS: { value: EstadoOrden | ""; label: string }[] = [
  { value: "", label: "Todos" },
  { value: "borrador", label: "Borrador" },
  { value: "pendiente", label: "Pendiente" },
  { value: "en_proceso", label: "En Proceso" },
  { value: "completada", label: "Completada" },
  { value: "cancelada", label: "Cancelada" },
]

const ESTADO_BADGE: Record<EstadoOrden, { label: string; variant: "neutral" | "warn" | "info" | "ok" | "bad" }> = {
  borrador:   { label: "Borrador",   variant: "neutral" },
  pendiente:  { label: "Pendiente",  variant: "warn" },
  en_proceso: { label: "En Proceso", variant: "info" },
  completada: { label: "Completada", variant: "ok" },
  cancelada:  { label: "Cancelada",  variant: "bad" },
}

type Lugar = { texto: string; clave: ClavePaso; enMaquina: boolean }

/** Ícono de «Dónde está»: en una máquina es una impresora; si no, el de la etapa. */
function iconoDeUbicacion({ clave, enMaquina }: Lugar) {
  if (enMaquina && clave === "impresion") return Droplet
  switch (clave) {
    case "extrusion": return Layers
    case "troquelado": return Scissors
    case "orden_trabajo": return ClipboardList
    case "finalizado": return Check
    default: return Droplet
  }
}

function estadoBadge(estado: EstadoOrden) {
  const s = ESTADO_BADGE[estado] ?? { label: estado, variant: "neutral" as const }
  return <Badge variant={s.variant}>{s.label}</Badge>
}

// ─── Componente principal ──────────────────────────────────────────────────

interface Props {
  initialOrdenes: OrdenTrabajo[]
  initialTotal: number
}

export function OrdenesTable({ initialOrdenes, initialTotal }: Props) {
  const { can } = usePermisos()
  const [ordenes, setOrdenes] = useState<OrdenTrabajo[]>(initialOrdenes)
  const [total, setTotal] = useState(initialTotal)
  const [page, setPage] = useState(1)
  // `/ordenes?buscar=OT-0005` (los links del panel y del tablero): arranca
  // buscando esa orden y, si aparece con ese número exacto, abre su ficha.
  const buscar = useSearchParams().get("buscar")?.trim() ?? ""
  const abrirRef = useRef(buscar)
  const [search, setSearch] = useState(buscar)
  // Lo que se busca de verdad: el texto del buscador 300 ms después de dejar
  // de escribir, así no se pide la lista con cada letra.
  const [busqueda, setBusqueda] = useState(buscar)
  const [estadoFilter, setEstadoFilter] = useState<EstadoOrden | "">("")
  const [loading, setLoading] = useState(true)

  const router = useRouter()
  const [detailOrden, setDetailOrden] = useState<OrdenTrabajo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OrdenTrabajo | null>(null)
  // Dónde está cada orden, del tablero de planta. Se pide una sola vez para
  // toda la tabla en vez de preguntar por orden: es una consulta, no N.
  const [ubicaciones, setUbicaciones] = useState<Map<number, Lugar>>(new Map())

  // ── Agente de voz: el prefill viaja por sessionStorage a /ordenes/nueva ──
  // El tablero se refresca solo: la columna «Dónde está» sigue a la planta sin
  // que haya que recargar la página.
  useEffect(() => {
    let vivo = true
    const traer = () =>
      api.produccion.tablero()
        .then((t) => {
          if (!vivo) return
          // Cada orden cae en un paso. Si está en una máquina se muestra la
          // máquina (ReinaFlex…); si no, el nombre del paso.
          const m = new Map<number, Lugar>()
          for (const paso of t.pasos ?? []) {
            for (const o of paso.ordenes) {
              const texto = o.en_maquina && o.maquina
                ? o.maquina
                : paso.clave === "orden_trabajo" ? "Sin arrancar"
                : paso.clave === "finalizado" ? "Finalizada"
                : paso.titulo
              m.set(o.id, { texto, clave: paso.clave, enMaquina: o.en_maquina })
            }
          }
          setUbicaciones(m)
        })
        .catch(() => { /* la columna queda en «—»: no vale romper el listado */ })
    traer()
    const t = setInterval(traer, 15_000)
    return () => { vivo = false; clearInterval(t) }
  }, [])

  useEffect(() => {
    const handler = (e: Event) => {
      const payload = (e as CustomEvent<OrderPrefill>).detail
      try { sessionStorage.setItem("eti:orden-prefill", JSON.stringify(payload)) } catch { /* sin prefill */ }
      router.push("/ordenes/nueva")
    }
    window.addEventListener("eti:open-order-form", handler)
    return () => window.removeEventListener("eti:open-order-form", handler)
  }, [router])

  const PER_PAGE = 20

  // Número del último pedido: si llega tarde la respuesta de uno anterior (se
  // cambió el filtro o la página mientras viajaba), no pisa la lista nueva.
  const ultimoPedido = useRef(0)

  const fetchOrdenes = useCallback(async (p: number, s: string, estado: string) => {
    const pedido = ++ultimoPedido.current
    setLoading(true)
    setError(null)
    try {
      const params: Record<string, string | number | undefined> = {
        page: p,
        per_page: PER_PAGE,
      }
      if (s) params.search = s
      if (estado) params.estado = estado
      const res = await api.ordenes.list(params)
      if (pedido !== ultimoPedido.current) return
      setOrdenes(res.data)
      setTotal(res.total)
      const pedida = abrirRef.current.toLowerCase()
      if (pedida && s.toLowerCase() === pedida) {
        abrirRef.current = ""
        const exacta = res.data.find((o) => o.numero.toLowerCase() === pedida)
        if (exacta) setDetailOrden(exacta)
      }
    } catch (err) {
      if (pedido !== ultimoPedido.current) return
      console.error(err)
      setError(err instanceof Error ? err.message : "No se pudieron cargar las órdenes")
    } finally {
      if (pedido === ultimoPedido.current) setLoading(false)
    }
  }, [])

  // Un solo pedido al abrir la página, y otro cada vez que cambia lo que se
  // busca o el estado elegido (antes se pedía dos veces al abrir: una al
  // montar y otra 300 ms después, desde el buscador sin tocar).
  useEffect(() => {
    fetchOrdenes(1, busqueda, estadoFilter)
  }, [busqueda, estadoFilter, fetchOrdenes])

  // Otro link con `?buscar=` estando ya en Órdenes: la página no se vuelve a
  // montar, así que se toma el número nuevo acá.
  useEffect(() => {
    if (!buscar) return
    abrirRef.current = buscar
    setSearch(buscar)
    setBusqueda(buscar)
    setPage(1)
  }, [buscar])

  // Al escribir: se espera a que deje de tipear y se vuelve a la página 1.
  // Al abrir no cambia nada (el texto ya es el mismo), así que no pide de nuevo.
  useEffect(() => {
    const t = setTimeout(() => { setBusqueda(search); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [search])

  const goToPage = (p: number) => {
    setPage(p)
    fetchOrdenes(p, busqueda, estadoFilter)
  }

  const handleDeleteClick = (orden: OrdenTrabajo) => setDeleteTarget(orden)

  const handleEdit = (orden: OrdenTrabajo) => router.push(`/ordenes/${orden.id}/editar`)

  const columns: ColumnDef<OrdenTrabajo>[] = [
    {
      key: "numero",
      header: "Número",
      headerClassName: "w-32",
      skeleton: <div className="h-3 w-16 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => (
        <span className="ot-code font-mono font-semibold text-lila">
          {orden.numero}
        </span>
      ),
    },
    {
      key: "cliente",
      header: "Cliente",
      
      skeleton: <div className="h-3 w-36 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => (
        <span className="flex min-w-0 items-center gap-3">
          <ClienteAvatar nombre={orden.cliente_nombre} className="size-[2.375rem] text-[0.8125rem]" />
          <span className="truncate font-semibold text-foreground">
            {orden.cliente_nombre ?? `Cliente #${orden.cliente_id}`}
          </span>
        </span>
      ),
    },
    {
      key: "fecha",
      header: "Fecha",
      headerClassName: "w-36",
      skeleton: <div className="h-3 w-20 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => (
        <span className="text-foreground-2">
          {orden.fecha ? new Date(orden.fecha + "T00:00:00").toLocaleDateString("es-AR") : "—"}
        </span>
      ),
    },
    {
      key: "estado",
      header: "Estado",
      headerClassName: "w-36",
      skeleton: <div className="h-5 w-20 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => estadoBadge(orden.estado),
    },
    {
      key: "donde",
      header: "Dónde está",
      headerClassName: "w-48",
      skeleton: <div className="h-3 w-20 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => {
        const lugar = ubicaciones.get(orden.id)
        if (!lugar) {
          return <span className="text-muted-foreground">—</span>
        }
        const Icono = iconoDeUbicacion(lugar)
        return (
          // Pastilla con el ícono del lugar (maqueta «Órdenes»): en qué máquina
          // o etapa está la orden.
          <span className="inline-flex h-[2.125rem] items-center gap-2 rounded-full bg-subtle px-3 text-[0.9375rem] font-semibold text-foreground">
            <Icono className="size-[1.125rem] text-lila" strokeWidth={2.2} />
            {lugar.texto}
          </span>
        )
      },
    },
    {
      key: "cantidad",
      header: "Cantidad",
      headerClassName: "w-28 text-right",
      skeleton: <div className="h-3 w-12 rounded-full bg-muted animate-pulse" />,
      cell: (orden) => (
        <span className="block text-right font-semibold tabular-nums text-foreground">
          {orden.cantidad != null ? orden.cantidad.toLocaleString("es-AR") : "—"}
        </span>
      ),
    },
    {
      key: "acciones",
      header: "",
      headerClassName: "w-32",
      cellClassName: "text-right",
      cell: (orden) => (
        <div
          className="flex items-center justify-end gap-1.5 transition-opacity [@media(hover:hover)]:md:opacity-0 [@media(hover:hover)]:md:group-focus-within:opacity-100 [@media(hover:hover)]:md:group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="secondary" size="icon-sm" className="size-11" title="Ver PDF" aria-label="Ver PDF de la orden"
            onClick={() => window.open(`/print/ordenes/${orden.id}`, "_blank")}
          >
            <FileText className="size-4" />
          </Button>
          <Button
            variant="secondary" size="icon-sm" className="size-11" title="Editar" aria-label="Editar orden"
            onClick={() => handleEdit(orden)}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="secondary" size="icon-sm" title="Eliminar" aria-label="Eliminar orden"
            onClick={() => handleDeleteClick(orden)}
            className="size-11 hover:text-bad"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <PageContainer>

      {/* ── Header ── */}
      <PageHeader
        title="Órdenes de trabajo"
        subtitle={`${total} orden${total !== 1 ? "es" : ""} registrada${total !== 1 ? "s" : ""}`}
        actions={
          <>
            <EscanearOrdenButton />
            {can("ordenes:crear") && (
              <Button onClick={() => router.push("/ordenes/nueva")} className="gap-2">
                <Plus className="size-5" />
                Nueva orden
              </Button>
            )}
          </>
        }
      />

      {/* ── Filtros ── */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[15rem] flex-1 basis-[18.75rem]">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por número o cliente…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-card pl-12 shadow-card"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filtrar por estado"
          className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-card p-[0.3125rem] shadow-card"
        >
          {ESTADOS.map(({ value, label }) => {
            const activo = estadoFilter === value
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={activo}
                onClick={() => { setEstadoFilter(value as EstadoOrden | ""); setPage(1) }}
                className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.9375rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activo
                    ? "bg-nav-on text-nav-on-foreground"
                    : "text-foreground-2 hover:text-foreground"
                }`}
              >
                {activo && <span className="size-2 rounded-full bg-nav-dot" />}
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Tabla ── */}
      {error ? (
        <EmptyState
          icon={<AlertTriangle className="size-8 text-bad" strokeWidth={1.5} />}
          title="No se pudieron cargar las órdenes"
          description={error}
          action={
            <Button
              variant="outline"
              onClick={() => fetchOrdenes(page, busqueda, estadoFilter)}
              className="gap-2"
            >
              <RotateCcw className="size-4" />
              Reintentar
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={ordenes}
          loading={loading}
          keyExtractor={(o) => o.id}
          onRowClick={setDetailOrden}
          emptyIcon={<ClipboardList className="size-8 text-muted-foreground" strokeWidth={1.5} />}
          emptyTitle="No hay órdenes"
          emptyDescription="Creá la primera orden de trabajo"
          skeletonRows={8}
        >
          {/* ── Paginación ── */}
          <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={goToPage} />
        </DataTable>
      )}

      {/* ── Dialogs ── */}
      {detailOrden && (
        <OrdenDetailDialog
          orden={detailOrden}
          open={!!detailOrden}
          onOpenChange={(o) => { if (!o) setDetailOrden(null) }}
          onEdit={() => { handleEdit(detailOrden); setDetailOrden(null) }}
          onCambio={() => {
            // Se recarga el listado Y se cierra el detalle: la orden que está
            // en `detailOrden` es una copia vieja, y dejarla abierta mostraría
            // el estado anterior al cambio.
            setDetailOrden(null)
            void fetchOrdenes(page, busqueda, estadoFilter)
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => { if (!o) setDeleteTarget(null) }}
        title={deleteTarget ? `¿Eliminar la orden ${deleteTarget.numero}?` : "¿Eliminar orden?"}
        description="Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
        variant="destructive"
        onConfirm={async () => {
          if (!deleteTarget) return
          const numero = deleteTarget.numero
          await api.ordenes.delete(deleteTarget.id)
          setOrdenes((prev) => prev.filter((o) => o.id !== deleteTarget.id))
          setTotal((t) => t - 1)
          toast.success(`Orden ${numero} eliminada`)
        }}
      />
    </PageContainer>
  )
}
