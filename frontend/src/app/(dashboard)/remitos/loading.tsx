import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function RemitosLoading() {
  return (
    <PageContainer>
      <div>
        <Skeleton className="h-10 w-48 rounded-full bg-subtle" />
        <Skeleton className="mt-3 h-5 w-44 rounded-full bg-subtle" />
      </div>
      <Skeleton className="h-64 w-full rounded-3xl bg-subtle" />
    </PageContainer>
  )
}
