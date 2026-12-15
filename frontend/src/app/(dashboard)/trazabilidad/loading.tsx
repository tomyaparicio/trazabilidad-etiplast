import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"

export default function TrazabilidadLoading() {
  return (
    <PageContainer className="max-w-[70rem]">
      <div>
        <Skeleton className="h-10 w-56 rounded-xl bg-muted" />
        <Skeleton className="mt-3 h-5 w-80 max-w-full rounded-lg bg-muted" />
      </div>
      <Skeleton className="h-[5.125rem] w-full rounded-full bg-muted" />
      <Skeleton className="h-48 w-full rounded-3xl bg-muted" />
    </PageContainer>
  )
}
