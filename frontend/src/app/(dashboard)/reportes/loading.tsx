import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import { ChartSkeleton } from "./_components/estados"
import { KpiCardsSkeleton } from "./_components/kpi-cards"

export default function ReportesLoading() {
  return (
    <PageContainer>
      <AvisoCargando>Cargando los reportes…</AvisoCargando>
      <PageHeader title="Reportes" subtitle="KPIs de producción, tiempos y stock" />
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-11 w-52 rounded-full" />
        <Skeleton className="h-11 w-52 rounded-full" />
      </div>
      <KpiCardsSkeleton />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <ChartSkeleton />
        <ChartSkeleton />
      </div>
    </PageContainer>
  )
}
