import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function ReportesLoading() {
  return (
    <PageContainer>
      <div className="space-y-3 pt-2">
        <Skeleton className="h-10 w-56 rounded-full" />
        <Skeleton className="h-5 w-72 rounded-full" />
      </div>
      <Skeleton className="h-64 w-full rounded-3xl" />
    </PageContainer>
  )
}
