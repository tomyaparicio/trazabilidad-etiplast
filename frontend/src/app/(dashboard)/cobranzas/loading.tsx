import { PageContainer } from "@/components/ui/page-container"
import { Skeleton } from "@/components/ui/skeleton"

export default function CobranzasLoading() {
  return (
    <PageContainer>
      <div>
        <Skeleton className="h-10 w-56 rounded-full bg-subtle" />
        <Skeleton className="mt-3 h-5 w-80 max-w-full rounded-full bg-subtle" />
      </div>
      <Skeleton className="h-32 w-full rounded-3xl bg-subtle" />
      <Skeleton className="h-64 w-full rounded-3xl bg-subtle" />
    </PageContainer>
  )
}
