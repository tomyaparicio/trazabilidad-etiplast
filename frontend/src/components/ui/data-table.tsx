"use client"

import { type ReactNode } from "react"
import { SearchX, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"

export type ColumnDef<T> = {
  key: string
  header: string
  headerClassName?: string
  cellClassName?: string
  /** Skeleton placeholder mientras carga */
  skeleton?: ReactNode
  cell: (row: T) => ReactNode
  /** Si true, se puede hacer click en el header para ordenar */
  sortable?: boolean
  /**
   * Lugar de la columna en la tarjeta de celular (debajo de `md`):
   *  - `titulo`: arriba a la izquierda, lo que identifica la fila.
   *  - `sub`: renglón chico debajo del título (varias se separan con «·»).
   *  - `aparte`: arriba a la derecha (el estado, el importe).
   *  - `ancho`: dato con rótulo que ocupa toda la fila.
   *  - `acciones`: botones al pie, sin rótulo.
   *  - `oculta`: no se dibuja (la flecha de «entrar», un ID interno).
   * Sin valor: dato con su rótulo, de a dos por fila; sin `header`, `acciones`.
   */
  movil?: "titulo" | "sub" | "aparte" | "ancho" | "acciones" | "oculta"
}

type DataTableProps<T> = {
  columns: ColumnDef<T>[]
  data: T[]
  loading?: boolean
  keyExtractor: (row: T) => string | number
  onRowClick?: (row: T) => void
  emptyIcon?: ReactNode
  emptyTitle?: string
  emptyDescription?: string
  skeletonRows?: number
  className?: string
  /** Columna activa de ordenamiento */
  sortBy?: string
  /** Dirección del ordenamiento */
  sortDir?: "asc" | "desc"
  /** Callback cuando se hace click en un header sortable */
  onSort?: (key: string) => void
  /** Contenido extra renderizado dentro del card, debajo de la tabla (ej: paginación) */
  children?: ReactNode
}

/**
 * Tabla del rediseño 2027: tarjeta bento (28px, sombra), encabezado 14px
 * semibold en gris, filas de 60px+ con 17px y separadores finos.
 *
 * RESPONSIVE: desde `md` es una tabla; por debajo, cada fila es una tarjeta
 * con el título y el estado arriba y el resto de los datos de a dos por fila.
 * Qué va en cada lugar lo dice `movil` en cada columna (ver ColumnDef).
 */
export function DataTable<T,>({
  columns,
  data,
  loading,
  keyExtractor,
  onRowClick,
  emptyIcon,
  emptyTitle = "Sin resultados",
  emptyDescription = "No se encontraron registros",
  skeletonRows = 8,
  className,
  sortBy,
  sortDir,
  onSort,
  children,
}: DataTableProps<T>) {
  const lugar = (c: ColumnDef<T>) => c.movil ?? (c.header ? "dato" : "acciones")
  const enLugar = (l: string) => columns.filter((c) => lugar(c) === l)
  const titulos = enLugar("titulo")
  const subs = enLugar("sub")
  const aparte = enLugar("aparte")
  const datos = columns.filter((c) => ["dato", "ancho"].includes(lugar(c)))
  const acciones = enLugar("acciones")

  const sortables = onSort ? columns.filter((c) => c.sortable) : []

  const onKeyActivate = (e: React.KeyboardEvent, fn: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      fn()
    }
  }

  const vacio = (
    <div className="flex flex-col items-center gap-3 px-5 py-16 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-subtle text-muted-foreground">
        {emptyIcon ?? <SearchX className="size-7" strokeWidth={1.75} />}
      </div>
      <p className="text-lg font-semibold text-foreground">{emptyTitle}</p>
      <p className="text-base text-foreground-2">{emptyDescription}</p>
    </div>
  )

  return (
    <div className={`overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border ${className ?? ""}`}>
      {/* ── Móvil: orden + filas como tarjetas apiladas ── */}
      <div className="md:hidden">
        {sortables.length > 0 && (
          <div className="sin-barra flex items-center gap-2 overflow-x-auto border-b border-border px-4 py-2.5">
            <span className="shrink-0 text-sm font-semibold text-muted-foreground">Ordenar</span>
            {sortables.map((col) => {
              const activa = sortBy === col.key
              return (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => onSort!(col.key)}
                  aria-pressed={activa}
                  className={`inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    activa ? "bg-nav-on text-nav-on-foreground" : "bg-subtle text-foreground-2"
                  }`}
                >
                  {col.header}
                  {activa && (sortDir === "asc" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />)}
                </button>
              )
            })}
          </div>
        )}

        {loading ? (
          Array.from({ length: Math.min(skeletonRows, 5) }).map((_, i) => (
            <div key={i} className="space-y-3 border-b border-border px-4 py-4 last:border-0">
              <div className="h-4 w-1/2 animate-pulse rounded-full bg-skeleton" />
              <div className="h-4 w-3/4 animate-pulse rounded-full bg-skeleton" />
              <div className="h-4 w-1/3 animate-pulse rounded-full bg-skeleton" />
            </div>
          ))
        ) : data.length === 0 ? (
          vacio
        ) : (
          data.map((row) => (
            <div
              key={keyExtractor(row)}
              className={`border-b border-border px-4 py-4 transition-colors last:border-0 ${
                onRowClick ? "cursor-pointer active:bg-subtle" : ""
              }`}
              onClick={() => onRowClick?.(row)}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={onRowClick ? (e) => onKeyActivate(e, () => onRowClick(row)) : undefined}
            >
              {(titulos.length > 0 || aparte.length > 0) && (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-[1.0625rem]">
                    {titulos.map((col) => (
                      <div key={col.key} className="min-w-0">{col.cell(row)}</div>
                    ))}
                  </div>
                  {aparte.length > 0 && (
                    <div className="flex shrink-0 flex-col items-end gap-1.5 text-base">
                      {aparte.map((col) => <div key={col.key}>{col.cell(row)}</div>)}
                    </div>
                  )}
                </div>
              )}
              {subs.length > 0 && (
                // Cada dato lleva su punto a la izquierda; el del comienzo de
                // cada renglón queda recortado por el overflow.
                <div className="mt-1 overflow-hidden text-[0.9375rem]">
                  <div className="-ml-5 flex flex-wrap items-center gap-y-0.5">
                    {subs.map((col) => (
                      <span key={col.key} className="flex min-w-0 max-w-full items-center">
                        <span aria-hidden className="w-5 shrink-0 text-center text-muted-foreground">·</span>
                        <span className="min-w-0 break-words">{col.cell(row)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {datos.length === 1 && (
                <dl className="mt-3 flex items-center justify-between gap-4">
                  <dt className="text-sm font-semibold text-muted-foreground">{datos[0].header}</dt>
                  <dd className="min-w-0 break-words text-right text-base text-foreground">{datos[0].cell(row)}</dd>
                </dl>
              )}
              {datos.length > 1 && (
                <dl className={`grid grid-cols-2 gap-x-4 gap-y-3 ${titulos.length > 0 ? "mt-3" : ""}`}>
                  {datos.map((col, i) => (
                    <div
                      key={col.key}
                      // El último, si queda solo en su fila, usa todo el ancho.
                      className={`min-w-0 ${col.movil === "ancho" || (i === datos.length - 1 && datos.length % 2 === 1) ? "col-span-2" : ""}`}
                    >
                      <dt className="text-sm font-semibold text-muted-foreground">{col.header}</dt>
                      <dd className="mt-0.5 min-w-0 break-words text-base text-foreground">{col.cell(row)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {acciones.map((col) => (
                <div key={col.key} className="mt-3 empty:hidden">{col.cell(row)}</div>
              ))}
            </div>
          ))
        )}
      </div>

      {/* ── Escritorio: tabla ── */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-[1.0625rem]">
          <thead>
            <tr className="border-b border-border">
              {columns.map((col) => {
                const isSorted = col.sortable && sortBy === col.key
                const clickable = col.sortable && !!onSort
                return (
                  <th
                    key={col.key}
                    scope="col"
                    onClick={clickable ? () => onSort!(col.key) : undefined}
                    onKeyDown={clickable ? (e) => onKeyActivate(e, () => onSort!(col.key)) : undefined}
                    tabIndex={clickable ? 0 : undefined}
                    role={clickable ? "button" : undefined}
                    aria-sort={isSorted ? (sortDir === "asc" ? "ascending" : "descending") : (clickable ? "none" : undefined)}
                    className={`h-12 whitespace-nowrap px-5 text-left text-sm font-semibold text-muted-foreground transition-colors ${clickable ? "group/th cursor-pointer select-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" : ""} ${col.headerClassName ?? ""}`}
                  >
                    {clickable ? (
                      <span className="inline-flex items-center gap-1.5">
                        {col.header}
                        {isSorted ? (
                          sortDir === "asc"
                            ? <ArrowUp className="size-3.5 shrink-0 text-foreground" />
                            : <ArrowDown className="size-3.5 shrink-0 text-foreground" />
                        ) : (
                          <ArrowUpDown className="size-3.5 shrink-0 opacity-40 transition-opacity group-hover/th:opacity-80" />
                        )}
                      </span>
                    ) : col.header}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: skeletonRows }).map((_, i) => (
                <tr key={i} className="h-[3.75rem] border-b border-border last:border-0">
                  {columns.map((col) => (
                    <td key={col.key} className="px-5 py-3">
                      {col.skeleton ?? <div className="h-4 w-24 animate-pulse rounded-full bg-skeleton" />}
                    </td>
                  ))}
                </tr>
              ))
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={columns.length}>{vacio}</td>
              </tr>
            ) : (
              data.map((row) => (
                <tr
                  key={keyExtractor(row)}
                  className={`group h-[3.75rem] border-b border-border text-foreground transition-colors duration-150 last:border-0 hover:bg-subtle ${onRowClick ? "cursor-pointer" : ""}`}
                  onClick={() => onRowClick?.(row)}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick ? (e) => onKeyActivate(e, () => onRowClick(row)) : undefined}
                >
                  {columns.map((col) => (
                    <td key={col.key} className={`px-5 py-3 ${col.cellClassName ?? ""}`}>
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {children}
    </div>
  )
}
