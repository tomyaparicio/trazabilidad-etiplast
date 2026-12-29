"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { api } from "@/lib/api"
import type { StockItem, TipoStockItem } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Pagination } from "@/components/ui/pagination"
import {
  Search, AlertTriangle, Boxes, Plus, History, Pencil, X, RefreshCw,
} from "lucide-react"
import { StockItemDialog } from "./stock-item-dialog"
import { MovimientoDialog } from "./movimiento-dialog"
import { KardexCard } from "./kardex-card"

interface StockTableProps {
  tipo: TipoStockItem
  refreshKey: number
  onChanged: () => void
  /** Pestañas por tipo: van en la misma fila que el buscador y el filtro. */
  tabs?: ReactNode
}

function bajoMinimoItem(item: StockItem): boolean {
  return (item.stock_actual ?? 0) < (item.stock_minimo ?? 0)
}

export function StockTable({ tipo, refreshKey, onChanged, tabs }: StockTableProps) {
  const [items, setItems] = useState<StockItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [searchDebounced, setSearchDebounced] = useState("")
  const [soloBajoMinimo, setSoloBajoMinimo] = useState(false)
  const [movItem, setMovItem] = useState<StockItem | null>(null)
  const [selected, setSelected] = useState<StockItem | null>(null)
  const [editItem, setEditItem] = useState<StockItem | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    debounceRef.current = setTimeout(() => setSearchDebounced(search), 300)
    return () => clearTimeout(debounceRef.current)
  }, [search])

  // Reset de página al cambiar tab o filtros
  useEffect(() => {
    setPage(1)
  }, [tipo, searchDebounced, soloBajoMinimo])

  // Al cambiar de pestaña el kardex elegido deja de aplicar.
  useEffect(() => {
    setSelected(null)
  }, [tipo])

  const perPage = 20
  const nf = new Intl.NumberFormat("es-AR")

  const fetchItems = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await api.stock.list({
        tipo,
        page,
        per_page: perPage,
        search: searchDebounced.trim() || undefined,
        bajo_minimo: soloBajoMinimo || undefined,
      })
      setItems(res.data || [])
      setTotal(res.total || 0)
    } catch (err) {
      console.error(err)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [tipo, page, searchDebounced, soloBajoMinimo])

  useEffect(() => {
    fetchItems()
  }, [fetchItems, refreshKey])

  // Como en la maqueta, el kardex arranca mostrando el primer ítem de la lista.
  useEffect(() => {
    if (!selected && !loading && items.length > 0 && items[0].tipo === tipo) setSelected(items[0])
  }, [selected, loading, items, tipo])

  // El ítem elegido se toma de la lista vigente: así el stock actual se refresca solo.
  const kardexItem = (selected && items.find((i) => i.id === selected.id)) || selected

  /** Elegir un ítem a propósito (clic en la fila o en el botón de kardex): baja hasta el kardex. */
  const elegir = (i: StockItem) => {
    setSelected(i)
    requestAnimationFrame(() => {
      document.getElementById("kardex")?.scrollIntoView({ behavior: "smooth", block: "start" })
    })
  }

  const columns: ColumnDef<StockItem>[] = [
    {
      key: "codigo", movil: "sub",
      header: "Código",
      skeleton: <div className="h-4 w-16 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => (
        // El ítem con el kardex abierto se marca con una píldora (la fila «sel» de la maqueta).
        <span className={`ot-code ${kardexItem?.id === i.id ? "rounded-full bg-lila-soft px-2.5 py-1" : ""}`}>
          {i.codigo || "—"}
        </span>
      ),
    },
    {
      key: "nombre", movil: "titulo",
      header: "Nombre",
      skeleton: <div className="h-4 w-32 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => <span className="text-[1.0625rem] font-bold text-foreground">{i.nombre}</span>,
    },
    {
      key: "categoria", movil: "sub",
      header: "Categoría",
      skeleton: <div className="h-4 w-20 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => <span className="text-base text-foreground-2">{i.categoria || "—"}</span>,
    },
    {
      key: "stock_actual",
      header: "Stock actual",
      headerClassName: "text-right",
      cellClassName: "text-right",
      skeleton: <div className="ml-auto h-4 w-14 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => {
        const bajo = bajoMinimoItem(i)
        return (
          <span
            className={`inline-flex items-center gap-1.5 text-[1.125rem] font-bold tabular-nums ${
              bajo ? "text-bad" : "text-foreground"
            }`}
          >
            {bajo && <AlertTriangle className="size-[1.125rem] shrink-0" strokeWidth={2} aria-label="Bajo el mínimo" />}
            {nf.format(i.stock_actual ?? 0)}
            {/* En el celular la unidad va pegada al número, no en su propia fila. */}
            {i.unidad && <span className="text-base font-semibold text-foreground-2 md:hidden">{i.unidad}</span>}
          </span>
        )
      },
    },
    {
      key: "stock_minimo",
      header: "Mínimo",
      headerClassName: "text-right",
      cellClassName: "text-right",
      skeleton: <div className="ml-auto h-4 w-12 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => (
        <span className="text-base tabular-nums text-foreground-2">{nf.format(i.stock_minimo ?? 0)}</span>
      ),
    },
    {
      key: "unidad", movil: "oculta",
      header: "Unidad",
      skeleton: <div className="h-4 w-10 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => <span className="text-base font-semibold text-foreground-2">{i.unidad || "—"}</span>,
    },
    {
      key: "acciones",
      header: "",
      headerClassName: "text-right",
      cellClassName: "text-right",
      skeleton: <div className="ml-auto h-11 w-32 rounded-full bg-skeleton animate-pulse" />,
      cell: (i) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={(e) => { e.stopPropagation(); setMovItem(i) }}
            title="Registrar movimiento"
            aria-label="Registrar movimiento"
          >
            <Plus className="size-5" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={(e) => { e.stopPropagation(); elegir(i) }}
            title="Ver kardex"
            aria-label="Ver kardex"
          >
            <History className="size-5" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={(e) => { e.stopPropagation(); setEditItem(i) }}
            title="Editar ítem"
            aria-label="Editar ítem"
          >
            <Pencil className="size-5" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-5">

      {/* ── Pestañas + búsqueda + filtro ── */}
      <div className="flex flex-wrap items-center gap-3">
        {tabs}
        <div className="relative min-w-[15rem] max-w-[26.25rem] flex-1">
          <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Código o nombre…"
            aria-label="Buscar por código o nombre"
            className="h-[3.375rem] rounded-full bg-card pl-12 shadow-card dark:border-border"
          />
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={soloBajoMinimo}
          onClick={() => setSoloBajoMinimo((v) => !v)}
          className="inline-flex h-[3.375rem] items-center gap-3 rounded-full bg-card px-5 text-base sm:ml-auto font-semibold text-foreground shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border dark:border-border"
        >
          <span
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              soloBajoMinimo ? "bg-nav-on" : "bg-neutral-soft"
            }`}
          >
            <span
              className={`absolute top-1 size-5 rounded-full bg-card shadow-card transition-all ${
                soloBajoMinimo ? "left-6" : "left-1"
              }`}
            />
          </span>
          Bajo mínimo
        </button>
        {(search || soloBajoMinimo) && (
          <Button
            variant="ghost"
            onClick={() => { setSearch(""); setSoloBajoMinimo(false) }}
          >
            <X className="size-4" />
            Limpiar todo
          </Button>
        )}
      </div>

      {/* ── Tabla ── */}
      {error ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-16 text-center shadow-card dark:border dark:border-border">
          <div className="flex size-16 items-center justify-center rounded-full bg-bad-soft text-bad">
            <AlertTriangle className="size-7" strokeWidth={1.75} />
          </div>
          <p className="text-lg font-semibold text-foreground">No se pudieron cargar los ítems de stock</p>
          <p className="max-w-sm text-base text-foreground-2">Puede ser un problema de conexión o que el servidor esté iniciando. Intentá de nuevo.</p>
          <Button onClick={fetchItems} variant="outline" className="mt-1">
            <RefreshCw className="size-4" />
            Reintentar
          </Button>
        </div>
      ) : (
      <DataTable
        columns={columns}
        data={items}
        loading={loading}
        keyExtractor={(i) => i.id}
        onRowClick={elegir}
        emptyIcon={<Boxes className="size-7" strokeWidth={1.75} />}
        emptyTitle="Sin ítems de stock"
        emptyDescription="No se encontraron ítems con los filtros aplicados"
      >
        <Pagination page={page} perPage={perPage} total={total} onPageChange={setPage} />
      </DataTable>
      )}

      {/* ── Kardex del ítem elegido ── */}
      <KardexCard item={kardexItem} refreshKey={refreshKey} />

      {/* ── Dialogs ── */}
      <MovimientoDialog
        item={movItem}
        onClose={() => setMovItem(null)}
        onSaved={() => {
          setMovItem(null)
          onChanged()
        }}
      />
      <StockItemDialog
        open={!!editItem}
        item={editItem}
        onClose={() => setEditItem(null)}
        onSaved={() => {
          setEditItem(null)
          onChanged()
        }}
      />
    </div>
  )
}
