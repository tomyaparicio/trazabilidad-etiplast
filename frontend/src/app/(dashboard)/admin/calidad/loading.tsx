import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function CalidadLoading() {
  return (
    <PageContainer>
      {/* Header */}
      <div>
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-2 h-5 w-48" />
      </div>
      <Skeleton className="h-64 w-full rounded-3xl" />
    </PageContainer>
  )
}
