import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

/** Molde de Roles: la lista a la izquierda y los permisos del elegido a la derecha. */
export function RolesSkeleton() {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[22.5rem_1fr]">
      <AvisoCargando>Cargando los roles…</AvisoCargando>
      <div className="space-y-3 rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card">
        <Skeleton className="mb-4 h-5 w-20 rounded-full" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-3/5 rounded-full" />
              <Skeleton className="h-3 w-2/5 rounded-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-5 rounded-3xl bg-card p-6 shadow-card">
        <Skeleton className="h-7 w-2/5 rounded-full" />
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
        </div>
      </div>
    </div>
  )
}
