import { TarjetaSkeleton } from "@/components/ui/pagina-skeleton"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

/** Molde del tablero de planta: los tres números y las órdenes con sus cinco pasos. */
export function TableroSkeleton() {
  return (
    <>
      <AvisoCargando>Leyendo la planta…</AvisoCargando>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <TarjetaSkeleton key={i} />)}
      </div>

      <div className="hidden rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:block">
        <div className="flex h-10 items-center border-b border-border">
          <Skeleton className="h-3.5 w-full rounded-full" />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_minmax(0,0.8fr)] items-center gap-4 border-b border-border py-4 last:border-0">
            <div className="space-y-2.5">
              <Skeleton className="h-3.5 w-20 rounded-full" />
              <Skeleton className="h-4 w-4/5 rounded-full" />
            </div>
            {[0, 1, 2, 3, 4].map((j) => (
              <div key={j}>{j <= i % 3 && <Skeleton className="h-11 w-full" />}</div>
            ))}
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 lg:hidden">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 rounded-3xl bg-card px-5 py-5 shadow-card">
            <div className="flex justify-between gap-3">
              <Skeleton className="h-4 w-20 rounded-full" />
              <Skeleton className="h-7 w-24 rounded-full" />
            </div>
            <Skeleton className="h-5 w-3/4 rounded-full" />
            <Skeleton className="h-3 w-full rounded-full" />
          </div>
        ))}
      </div>
    </>
  )
}
