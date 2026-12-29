"use client"

import { CalendarDays, Download } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ReportesToolbarProps {
  desde: string
  hasta: string
  onDesde: (v: string) => void
  onHasta: (v: string) => void
  onExport: () => void
  exportDisabled?: boolean
  /** true mientras se refetchean los datos del rango — bloquea edición para evitar carreras. */
  loading?: boolean
}

/**
 * Barra de filtros: dos píldoras de fecha (rango) + botón de exportar CSV.
 */
export function ReportesToolbar({
  desde, hasta, onDesde, onHasta, onExport, exportDisabled, loading,
}: ReportesToolbarProps) {
  const pildora =
    "flex h-[3.375rem] w-full items-center gap-3 sm:w-auto rounded-full bg-card px-5 shadow-card dark:border dark:border-border " +
    "focus-within:ring-2 focus-within:ring-ring"
  const inputCls =
    "min-w-0 bg-transparent max-sm:flex-1 max-sm:text-right text-base font-semibold text-foreground outline-none " +
    "disabled:cursor-not-allowed disabled:opacity-50 [color-scheme:light] dark:[color-scheme:dark]"

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className={pildora}>
        <CalendarDays className="size-5 shrink-0 text-lila" />
        <span className="text-base text-foreground-2">Desde</span>
        <input
          type="date"
          value={desde}
          max={hasta || undefined}
          onChange={(e) => onDesde(e.target.value)}
          disabled={loading}
          className={inputCls}
        />
      </label>
      <label className={pildora}>
        <CalendarDays className="size-5 shrink-0 text-lila" />
        <span className="text-base text-foreground-2">Hasta</span>
        <input
          type="date"
          value={hasta}
          min={desde || undefined}
          onChange={(e) => onHasta(e.target.value)}
          disabled={loading}
          className={inputCls}
        />
      </label>

      <Button
        variant="outline"
        onClick={onExport}
        disabled={exportDisabled || loading}
        className="w-full sm:ml-auto sm:w-auto"
      >
        <Download className="size-5" />
        Exportar CSV
      </Button>
    </div>
  )
}
