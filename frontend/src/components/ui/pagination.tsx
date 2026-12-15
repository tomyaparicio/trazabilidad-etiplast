"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"

const nf = new Intl.NumberFormat("es-AR")

const base =
  "inline-flex h-10 min-w-10 items-center justify-center rounded-full px-2.5 text-[0.9375rem] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"

/**
 * Paginación (mockup `.paginas`): botones redondos, la página activa va con el
 * estilo de la navegación (`bg-nav-on`). Se auto-oculta si hay una sola página.
 * Pensada para ir dentro del `DataTable` (como `children`) o debajo de una lista.
 */
export function Pagination({
  page,
  perPage,
  total,
  onPageChange,
}: {
  page: number
  perPage: number
  total: number
  onPageChange: (page: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  if (totalPages <= 1) return null

  const from = (page - 1) * perPage + 1
  const to = Math.min(page * perPage, total)
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, i) =>
    page <= 3 ? i + 1 : page + i - 2,
  ).filter((p) => p >= 1 && p <= totalPages)

  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4"
      aria-label="Paginación"
    >
      <p className="text-[0.9375rem] text-foreground-2">
        Mostrando{" "}
        <span className="font-semibold tabular-nums text-foreground">
          {nf.format(from)}–{nf.format(to)}
        </span>{" "}
        de <span className="font-semibold tabular-nums text-foreground">{nf.format(total)}</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className={`${base} bg-subtle text-foreground-2 hover:text-foreground`}
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          aria-label="Página anterior"
        >
          <ChevronLeft className="size-4" />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className={`${base} ${p === page ? "bg-nav-on text-nav-on-foreground" : "bg-subtle text-foreground-2 hover:text-foreground"}`}
            onClick={() => onPageChange(p)}
            aria-current={p === page ? "page" : undefined}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          className={`${base} bg-subtle text-foreground-2 hover:text-foreground`}
          onClick={() => onPageChange(page + 1)}
          disabled={page === totalPages}
          aria-label="Página siguiente"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </nav>
  )
}
