import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function DashboardLoading() {
  return (
    <PageContainer>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-1 h-6 rounded-full bg-gold/20" />
          <div>
            <Skeleton className="h-5 w-44 bg-muted" />
            <Skeleton className="h-3.5 w-60 bg-muted mt-1.5" />
          </div>
        </div>
        <Skeleton className="h-8 w-28 rounded-lg bg-muted" />
      </div>

      {/* Hero + side stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-card/80 border border-border rounded-2xl p-8 min-h-[13.75rem] flex flex-col justify-between">
          <div>
            <Skeleton className="h-4 w-32 bg-muted mb-5" />
            <Skeleton className="h-16 w-48 bg-muted mb-3" />
            <Skeleton className="h-3.5 w-56 bg-muted" />
          </div>
          <div className="flex gap-2.5 mt-6">
            <Skeleton className="h-8 w-44 rounded-xl bg-muted" />
            <Skeleton className="h-8 w-36 rounded-xl bg-muted" />
          </div>
        </div>
        <div className="flex flex-col gap-5">
          {[0, 1].map((i) => (
            <div key={i} className="bg-card/80 border border-border rounded-2xl p-6 flex-1">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Skeleton className="h-3 w-24 bg-muted mb-3" />
                  <Skeleton className="h-10 w-16 bg-muted" />
                  <Skeleton className="h-3 w-32 bg-muted mt-2.5" />
                </div>
                <Skeleton className="w-11 h-11 rounded-xl bg-muted" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        <div className="xl:col-span-2 bg-card/80 border border-border rounded-2xl p-6">
          <Skeleton className="h-5 w-44 mb-6 bg-muted" />
          <Skeleton className="h-[18.75rem] w-full rounded-xl bg-muted/50" />
        </div>
        <div className="xl:col-span-3 bg-card/80 border border-border rounded-2xl p-6">
          <Skeleton className="h-5 w-36 mb-6 bg-muted" />
          <Skeleton className="h-[18.75rem] w-full rounded-xl bg-muted/50" />
        </div>
      </div>

      {/* Rubros breakdown */}
      <div className="bg-card/80 border border-border rounded-2xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <Skeleton className="h-5 w-48 bg-muted" />
            <Skeleton className="h-3 w-56 bg-muted mt-1.5" />
          </div>
          <Skeleton className="h-10 w-16 bg-muted rounded-lg" />
        </div>
        <div className="space-y-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2.5">
                  <Skeleton className="w-2.5 h-2.5 rounded-full bg-muted" />
                  <Skeleton className="h-4 w-24 bg-muted" />
                </div>
                <div className="flex items-center gap-4">
                  <Skeleton className="h-3 w-20 bg-muted hidden sm:block" />
                  <Skeleton className="h-4 w-10 bg-muted" />
                </div>
              </div>
              <Skeleton className="h-2 w-full rounded-full bg-muted" style={{ width: `${85 - i * 12}%` }} />
            </div>
          ))}
        </div>
      </div>

    </PageContainer>
  )
}
