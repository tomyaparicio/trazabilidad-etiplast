import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

const HUECO = "rounded-full bg-white/20"

/**
 * Molde de la ficha del cliente: la columna azul con sus datos y, al lado, las
 * presentaciones. Mismas medidas que ClienteDetalle, para que nada salte.
 */
export function FichaSkeleton() {
  return (
    <div className="min-h-full w-full overflow-y-auto bg-background pb-12 pt-4">
      <AvisoCargando>Cargando el cliente…</AvisoCargando>
      <div className="mx-auto box-content flex max-w-[1840px] flex-col gap-5 px-4 sm:px-8 lg:px-12 min-[87.5rem]:px-[4.375rem]">
        <div className="flex h-11 items-center"><Skeleton className="h-4 w-36 rounded-full" /></div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[21rem_minmax(0,1fr)] lg:items-start xl:grid-cols-[25rem_minmax(0,1fr)]">
          {/* El cliente */}
          <div className="rounded-3xl bg-hero p-5 sm:p-7 lg:p-6">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-5 sm:gap-x-7 lg:flex lg:flex-col lg:gap-y-4">
              <Skeleton className="size-24 rounded-full bg-white/20 sm:size-32" />
              <div className="flex w-full min-w-0 flex-col gap-3 lg:items-center">
                <Skeleton className={`h-8 w-4/5 ${HUECO}`} />
                <Skeleton className={`h-5 w-3/5 ${HUECO}`} />
                <Skeleton className={`h-5 w-1/2 ${HUECO}`} />
              </div>
              <div className="col-span-2 flex justify-around sm:justify-start sm:gap-6 lg:w-full lg:justify-center lg:gap-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex min-w-20 flex-col items-center gap-2.5">
                    <Skeleton className="size-14 rounded-full bg-white/20" />
                    <Skeleton className={`h-3.5 w-14 ${HUECO}`} />
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-5 grid gap-5 rounded-[1.25rem] bg-black/25 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-1">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-2.5">
                  <Skeleton className={`h-3.5 w-24 ${HUECO}`} />
                  <Skeleton className={`h-5 ${i % 2 ? "w-3/5" : "w-4/5"} ${HUECO}`} />
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-3 sm:max-lg:max-w-[26rem]">
              <Skeleton className={`h-12 flex-1 ${HUECO}`} />
              <Skeleton className={`h-12 flex-1 ${HUECO}`} />
            </div>
          </div>

          {/* Sus presentaciones */}
          <div className="min-w-0">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <Skeleton className="h-8 w-52 rounded-full" />
              <Skeleton className="h-12 w-full rounded-full sm:w-56" />
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-3">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-4 rounded-3xl bg-card p-4 shadow-card">
                  <Skeleton className="h-16 w-24 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <Skeleton className="h-5 w-4/5 rounded-full" />
                    <Skeleton className="h-4 w-2/5 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-3xl bg-card p-5 shadow-card max-lg:hidden sm:p-7">
              <Skeleton className="h-4 w-36 rounded-full" />
              <Skeleton className="mt-3 h-8 w-3/5 rounded-full" />
              <Skeleton className="mt-6 h-40 w-full rounded-[1.25rem]" />
              <div className="mt-5 grid gap-4 xl:grid-cols-2">
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-[1.25rem]" />)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
