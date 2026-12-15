import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function PresupuestosLoading() {
  return (
    <PageContainer>
      <div className="space-y-2.5 pt-2">
        <Skeleton className="h-10 w-64 rounded-full" />
        <Skeleton className="h-4 w-40 rounded-full" />
      </div>
      <Skeleton className="h-[3.125rem] w-full rounded-full" />
      <Skeleton className="h-80 w-full rounded-3xl" />
    </PageContainer>
  )
}
