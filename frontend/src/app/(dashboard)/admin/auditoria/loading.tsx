import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function AuditoriaLoading() {
  return (
    <PageContainer>
      {/* Header */}
      <div>
        <Skeleton className="h-9 w-48" />
        <Skeleton className="mt-2 h-5 w-56" />
      </div>
      <Skeleton className="h-[3.25rem] w-full rounded-full" />
      <Skeleton className="h-96 w-full rounded-3xl" />
    </PageContainer>
  )
}
