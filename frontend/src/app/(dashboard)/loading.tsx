import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { AdministrativoSkeleton, HUECO_FILTRO } from "./_components/administrativo-skeleton"

/** El Inicio mientras se abre: mismo encabezado y misma grilla que page.tsx. */
export default function DashboardLoading() {
  return (
    <PageContainer className="gap-[1.125rem] pb-[1.125rem] xl:[@media(min-height:600px)]:h-[calc(100dvh-4.75rem)]">
      <PageHeader
        className="pt-0 pb-0 xl:[@media(min-height:600px)]:shrink-0"
        title="Panel de control"
        grande
        cargando
        centro={<Skeleton className="h-[3.25rem] w-full rounded-full bg-card shadow-card sm:w-[24rem]" />}
        actions={
          <>
            <Skeleton className={`${HUECO_FILTRO} sm:w-[12rem]`} />
            <Skeleton className={`${HUECO_FILTRO} sm:w-[13.25rem]`} />
            <Skeleton className="size-[3.25rem] rounded-full bg-card shadow-card" />
          </>
        }
      />
      <div className="flex flex-col gap-[1.125rem] xl:[@media(min-height:600px)]:min-h-0 xl:[@media(min-height:600px)]:flex-1">
        <AdministrativoSkeleton />
      </div>
    </PageContainer>
  )
}
