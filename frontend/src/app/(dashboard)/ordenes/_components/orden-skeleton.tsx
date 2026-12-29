import { PageContainer } from "@/components/ui/page-container"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

const HUECO = "rounded-full bg-white/20"
const TARJETA = "rounded-3xl bg-card p-5 shadow-card sm:px-7 sm:py-[1.625rem] dark:border dark:border-border"

/** Una tarjeta de datos: el ícono con su título y los campos de a dos. */
function DatosSkeleton({ campos, uno = false }: { campos: number; uno?: boolean }) {
  return (
    <div className={TARJETA}>
      <div className="mb-5 flex items-center gap-2.5">
        <Skeleton className="size-10 shrink-0 rounded-full" />
        <Skeleton className="h-6 w-2/5 rounded-full" />
      </div>
      <div className={`grid gap-x-5 gap-y-5 ${uno ? "" : "grid-cols-2"}`}>
        {Array.from({ length: campos }, (_, i) => (
          <div key={i} className="space-y-2.5">
            <Skeleton className="h-3.5 w-2/5 rounded-full" />
            <Skeleton className="h-5 w-3/5 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Molde de la ficha de una orden, con las mismas medidas que OrdenDetalle. */
export function OrdenSkeleton() {
  return (
    <PageContainer>
      <AvisoCargando>Cargando la orden…</AvisoCargando>
      <div className="flex flex-col gap-3">
        <div className="flex h-11 items-center"><Skeleton className="h-4 w-36 rounded-full" /></div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex items-center gap-4">
            <Skeleton className="h-8 w-40 rounded-xl md:h-10 md:w-56" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </div>
          <div className="flex gap-2.5">
            <Skeleton className="h-11 w-28 rounded-full" />
            <Skeleton className="h-11 w-28 rounded-full" />
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-4 rounded-3xl bg-hero px-5 py-6 sm:px-7 sm:py-[1.625rem]">
            <Skeleton className={`h-5 w-3/5 max-w-80 ${HUECO}`} />
            <Skeleton className="h-14 w-60 max-w-full bg-white/20 sm:h-20 sm:w-80" />
            <Skeleton className={`h-4 w-2/5 max-w-64 ${HUECO}`} />
            <div className="-mx-2.5 mt-8 grid gap-1.5 md:grid-cols-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="relative flex items-center gap-3.5 p-2.5 md:flex-col md:items-start md:gap-3">
                  <Skeleton className="size-11 shrink-0 rounded-full bg-white/20" />
                  <div className="w-full space-y-2 py-1">
                    <Skeleton className={`h-4 w-32 max-w-full ${HUECO}`} />
                    <Skeleton className={`h-3.5 w-24 max-w-full ${HUECO}`} />
                  </div>
                  {i < 4 && (
                    <span className="absolute -bottom-4 left-[1.875rem] top-[3.375rem] w-1 bg-white/20 md:-right-4 md:bottom-auto md:left-[3.375rem] md:top-[1.875rem] md:h-1 md:w-auto" />
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <DatosSkeleton campos={6} />
            <DatosSkeleton campos={6} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <DatosSkeleton campos={3} uno />
          <DatosSkeleton campos={2} uno />
        </div>
      </div>
    </PageContainer>
  )
}

/** Molde del formulario de la orden: el título, los pasos y dos tarjetas de campos. */
export function OrdenFormSkeleton() {
  return (
    <div className="min-h-full w-full overflow-y-auto bg-background">
      <AvisoCargando>Cargando el formulario…</AvisoCargando>
      <div className="mx-auto flex w-full max-w-[68.75rem] flex-col gap-5 px-4 pb-4 pt-5 sm:px-8 lg:px-12">
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex h-11 items-center"><Skeleton className="h-4 w-36 rounded-full" /></div>
          <Skeleton className="h-8 w-72 max-w-full rounded-xl md:h-10 md:w-[26rem]" />
        </div>
        <Skeleton className="h-[3.625rem] w-full max-w-[36rem] rounded-full" />
        {[0, 1].map((i) => (
          <div key={i} className={TARJETA}>
            <Skeleton className="h-6 w-36 rounded-full" />
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              {[0, 1].map((j) => (
                <div key={j} className="space-y-2.5">
                  <Skeleton className="h-3.5 w-28 rounded-full" />
                  <Skeleton className="h-12 w-full rounded-2xl" />
                </div>
              ))}
            </div>
            {i === 1 && <Skeleton className="mt-5 h-20 w-full rounded-[1.25rem]" />}
          </div>
        ))}
      </div>
    </div>
  )
}
