import { Skeleton } from "@/components/ui/skeleton"

/** Molde de la tarjeta del perfil. */
export function PerfilSkeleton() {
  return (
    <div className="overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border">
      <div className="flex items-center gap-5 p-5 sm:p-[2rem_2.25rem]">
        <Skeleton className="size-20 shrink-0 rounded-full sm:size-24" />
        <div className="space-y-2.5">
          <Skeleton className="h-6 w-44 rounded-full" />
          <Skeleton className="h-4 w-56 rounded-full" />
        </div>
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex min-h-[4.5rem] items-center justify-between gap-4 border-t border-border px-5 py-4 sm:px-9">
          <div className="flex items-center gap-4">
            <Skeleton className="size-12 rounded-full" />
            <Skeleton className="h-4 w-28 rounded-full" />
          </div>
          <Skeleton className="h-4 w-24 rounded-full" />
        </div>
      ))}
    </div>
  )
}
