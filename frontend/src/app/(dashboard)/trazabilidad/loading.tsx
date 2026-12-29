import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

export default function TrazabilidadLoading() {
  return (
    <PageContainer className="max-w-[70rem]">
      <AvisoCargando>Cargando Trazabilidad…</AvisoCargando>
      <PageHeader title="Trazabilidad" subtitle="Seguimiento por lote: órdenes, bobinas, stock y remitos" />
      <div className="flex items-center justify-between gap-4 rounded-[2rem] bg-card p-3 shadow-card sm:rounded-full sm:py-2.5 sm:pl-[1.625rem] sm:pr-2.5">
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-3.5 w-3/5 max-w-64 rounded-full" />
          <Skeleton className="h-6 w-4/5 max-w-72 rounded-full" />
        </div>
        <Skeleton className="h-[3.875rem] w-32 rounded-full" />
      </div>
    </PageContainer>
  )
}
