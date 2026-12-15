"use client"

import {
  ChevronRight, Droplet, Droplets, CupSoda, Milk, SprayCan, Sprout, Tag, Utensils, type LucideIcon,
} from "lucide-react"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Pagination } from "@/components/ui/pagination"
import type { Cliente } from "@/types/database"
import type { SortDir } from "../_hooks/use-clientes"

// ── Rubro: un solo chip suave (como el mockup); sólo el ícono distingue la categoría ──
// Se busca por nombre normalizado (sin tildes, minúsculas) y por contenido.
const RUBRO_ICONS: [RegExp, LucideIcon][] = [
  [/agua|soda|mineral/, Droplets],
  [/jugo|gaseosa|bebida|cerveza|vino|gasific/, CupSoda],
  [/limpieza|lavandina|detergente|higiene/, SprayCan],
  [/agro|fitosanit|fertiliz|herbicid/, Sprout],
  [/aceite|oliva|lubric/, Droplet],
  [/lacteo|leche|yogur|queso/, Milk],
  [/aliment|dulce|conserva|salsa/, Utensils],
]
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
const iconoRubro = (rubro: string): LucideIcon =>
  RUBRO_ICONS.find(([re]) => re.test(norm(rubro)))?.[1] ?? Tag

// ── Avatar de marca: color estable hasheado del NOMBRE COMPLETO (no solo la
//    inicial), para que marcas parecidas ("Acqua Ba", "Acqua Bella") se distingan.
//    Sólo tokens suaves: nada de degradés ni colores sueltos.
const AVATAR_CLASSES = [
  "bg-lila-soft text-lila",
  "bg-info-soft text-info",
  "bg-bad-soft text-bad",
  "bg-warn-soft text-warn",
  "bg-ok-soft text-ok",
  "bg-neutral-soft text-neutral",
]
const hashStr = (s: string) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0
  return Math.abs(h)
}
const avatarFor = (name: string) => AVATAR_CLASSES[hashStr(name || "?") % AVATAR_CLASSES.length]
const iniciales = (name?: string | null) => {
  const w = (name ?? "").trim().split(/\s+/).filter(Boolean)
  if (!w.length) return "?"
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase()
}

// Tamaño compacto de una presentación: primero el volumen cargado; si no, el
// token de medida del nombre ("Etiqueta Aurora 1 lts" → "1 lt"). Unidades: cc, ml, lt.
const UNIDAD: Record<string, string> = { cc: "cc", ml: "ml", l: "lt", lt: "lt", lts: "lt", litro: "lt", litros: "lt" }
const tamanio = (p: { nombre?: string | null; volumen_cantidad?: number | null; volumen_unidad?: string | null }): string | null => {
  const u = p.volumen_unidad ? UNIDAD[p.volumen_unidad.trim().toLowerCase()] : undefined
  if (p.volumen_cantidad != null && u) return `${String(p.volumen_cantidad).replace(".", ",")} ${u}`
  const m = (p.nombre ?? "").match(/(\d+(?:[.,]\d+)?)\s*(cc|ml|lts?|litros?|l)\b/i)
  return m ? `${m[1].replace(".", ",")} ${UNIDAD[m[2].toLowerCase()]}` : null
}
// Tamaños distintos del cliente, sin repetir.
const presentacionesDe = (c: Cliente): string[] => {
  const out: string[] = []
  for (const p of c.productos ?? []) {
    const t = tamanio(p)
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

const skel = (w: string) => <div className={`h-3 ${w} animate-pulse rounded-full bg-subtle`} />
const dash = <span className="text-muted-foreground">—</span>

const COLUMNS: ColumnDef<Cliente>[] = [
  { key: "id", header: "N.", sortable: true, skeleton: skel("w-8"),
    cell: (c) => <span className="ot-code">{c.id_cliente}</span> },
  { key: "marca", header: "Marca", sortable: true,
    skeleton: <div className="flex items-center gap-3"><div className="size-10 animate-pulse rounded-full bg-subtle" /><div className="h-3.5 w-28 animate-pulse rounded-full bg-subtle" /></div>,
    cell: (c) => (
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-full text-[0.9375rem] font-bold ${avatarFor(c.marca || "")}`}>
          {iniciales(c.marca)}
        </span>
        <span className="truncate text-base font-semibold text-foreground">{c.marca}</span>
      </div>
    ) },
  { key: "rubro", header: "Rubro", skeleton: <div className="h-[2.125rem] w-24 animate-pulse rounded-full bg-subtle" />,
    cell: (c) => {
      if (!c.rubro) return dash
      const Icon = iconoRubro(c.rubro)
      return (
        <span className="inline-flex h-[2.125rem] max-w-full items-center gap-2 rounded-full bg-subtle px-3 text-sm font-semibold text-foreground whitespace-nowrap">
          <Icon className="size-[1.125rem] shrink-0 text-lila" strokeWidth={2.2} />
          {c.rubro}
        </span>
      )
    } },
  { key: "razon_social", header: "Razón Social", sortable: true, cellClassName: "max-w-[200px]", skeleton: skel("w-36"),
    cell: (c) => c.razon_social ? <span className="block truncate text-[0.9375rem] text-foreground">{c.razon_social}</span> : dash },
  { key: "localidad", header: "Localidad", sortable: true, skeleton: skel("w-24"),
    cell: (c) => c.localidad ? <span className="block truncate text-[0.9375rem] text-foreground">{c.localidad}</span> : dash },
  { key: "provincia", header: "Provincia", skeleton: skel("w-24"),
    cell: (c) => c.provincia ? <span className="block truncate text-[0.9375rem] text-foreground">{c.provincia}</span> : dash },
  { key: "producto", header: "Presentaciones", cellClassName: "max-w-[220px]", skeleton: skel("w-32"),
    cell: (c) => {
      const pres = presentacionesDe(c)
      if (!pres.length) return dash
      const label = pres.slice(0, 2).join(" · ") + (pres.length > 2 ? ` +${pres.length - 2}` : "")
      const full = (c.productos ?? []).map((p) => p.nombre).filter(Boolean).join(" · ") || pres.join(" · ")
      return <span title={full} className="block truncate text-[0.9375rem] text-foreground">{label}</span>
    } },
  { key: "arrow", header: "", skeleton: <div className="size-4 animate-pulse rounded bg-subtle" />,
    cell: () => <ChevronRight className="size-5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" /> },
]

export function ClientesTable({
  clientes, loading, sortBy, sortDir, onSort, onRowClick,
  page, perPage, total, onPageChange,
}: {
  clientes: Cliente[]
  loading: boolean
  sortBy: string
  sortDir: SortDir
  onSort: (key: string) => void
  onRowClick: (c: Cliente) => void
  page: number
  perPage: number
  total: number
  onPageChange: (page: number) => void
}) {
  return (
    <DataTable
      columns={COLUMNS}
      data={clientes}
      loading={loading}
      keyExtractor={(c) => c.id}
      onRowClick={onRowClick}
      sortBy={sortBy}
      sortDir={sortDir}
      onSort={onSort}
      emptyTitle="Sin resultados"
      emptyDescription="No se encontraron clientes con los filtros aplicados"
    >
      <Pagination page={page} perPage={perPage} total={total} onPageChange={onPageChange} />
    </DataTable>
  )
}
