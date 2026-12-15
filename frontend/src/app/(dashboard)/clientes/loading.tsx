import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function ClientesLoading() {
  return (
    <PageContainer>
      <div className="space-y-2.5 pt-2">
        <Skeleton className="h-10 w-48 rounded-full" />
        <Skeleton className="h-4 w-72 max-w-full rounded-full" />
      </div>
      <div className="flex flex-wrap gap-2.5">
        <Skeleton className="h-[3.125rem] min-w-[16.25rem] flex-1 rounded-full" />
        <Skeleton className="h-[3.125rem] w-48 rounded-full" />
        <Skeleton className="h-[3.125rem] w-48 rounded-full" />
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-3xl" />)}
      </div>
      <Skeleton className="h-96 w-full rounded-3xl" />
    </PageContainer>
  )
}
