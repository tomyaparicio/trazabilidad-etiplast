import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import "./panel-admin.css"

/** Una pastilla de filtro del encabezado (Año, Mes). */
export const HUECO_FILTRO = "h-[3.25rem] min-w-[10.75rem] flex-1 rounded-full bg-card shadow-card sm:min-w-0 sm:flex-none"

const ALTOS = ["35%", "20%", "55%", "75%", "60%", "85%", "40%", "50%"]

/** Molde de la pestaña «Administrativo»: usa su misma grilla (panel-admin.css). */
export function AdministrativoSkeleton() {
  return (
    <div className="pa-grid">
      <AvisoCargando>Cargando el panel…</AvisoCargando>
      <section className="pa-hero bg-hero">
        <div className="pa-h-top">
          <Skeleton className="h-5 w-48 rounded-full bg-white/20" />
          <Skeleton className="size-11 shrink-0 rounded-full bg-white/20" />
        </div>
        <Skeleton className="mt-5 h-16 w-3/4 bg-white/20 xl:h-20" />
        <Skeleton className="mt-auto h-5 w-32 rounded-full bg-white/20" />
      </section>

      <div className="pa-links">
        {[0, 1].map((i) => (
          <div key={i} className="pa-card flex flex-1 items-center gap-4 px-5 py-4">
            <Skeleton className="size-12 shrink-0 rounded-full xl:size-14" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <Skeleton className="h-5 w-4/5 rounded-full" />
              <Skeleton className="h-3.5 w-3/5 rounded-full" />
            </div>
            <Skeleton className="h-11 w-11 shrink-0 rounded-full sm:w-28" />
          </div>
        ))}
      </div>

      <section className="pa-card pa-chart">
        <Skeleton className="h-6 w-44 rounded-full" />
        <Skeleton className="mt-2.5 h-3.5 w-32 rounded-full" />
        <div className="flex min-h-56 flex-1 items-end gap-3 pt-8 xl:min-h-0">
          {ALTOS.map((height, i) => <Skeleton key={i} className="flex-1" style={{ height }} />)}
        </div>
      </section>

      <section className="pa-card pa-tasa">
        <Skeleton className="h-6 w-44 rounded-full" />
        <div className="flex flex-1 items-center justify-center py-6">
          <Skeleton className="aspect-[2/1] w-full max-w-[17rem] rounded-b-none rounded-t-[17rem]" />
        </div>
        <Skeleton className="mx-auto h-4 w-52 max-w-full rounded-full" />
      </section>

      <div className="pa-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="pa-card pa-kpi">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-1/2 rounded-full" />
              <Skeleton className="size-9 shrink-0 rounded-full" />
            </div>
            <div className="space-y-2.5">
              <Skeleton className="h-8 w-3/5 rounded-xl" />
              <Skeleton className="h-3.5 w-2/5 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
