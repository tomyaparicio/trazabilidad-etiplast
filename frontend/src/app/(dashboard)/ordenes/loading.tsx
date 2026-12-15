import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function OrdenesLoading() {
  return (
    <PageContainer>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <Skeleton className="h-10 w-72 bg-muted" />
          <Skeleton className="mt-3 h-4 w-40 bg-muted" />
        </div>
        <Skeleton className="h-12 w-40 rounded-full bg-muted" />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-12 min-w-[15rem] flex-1 rounded-full bg-muted" />
        <Skeleton className="h-[3.625rem] w-full max-w-[560px] rounded-full bg-muted" />
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-3xl bg-card shadow-card">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-5 border-b border-border px-6 py-5 last:border-0">
            <Skeleton className="h-4 w-24 rounded-full bg-muted" />
            <Skeleton className="h-4 flex-1 rounded-full bg-muted" />
            <Skeleton className="hidden h-4 w-20 rounded-full bg-muted sm:block" />
            <Skeleton className="h-[1.875rem] w-24 rounded-full bg-muted" />
            <Skeleton className="hidden h-4 w-16 rounded-full bg-muted md:block" />
          </div>
        ))}
      </div>

    </PageContainer>
  )
}
