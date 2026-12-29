import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { TableroSkeleton } from "./_components/tablero-skeleton"

export default function PlanificacionLoading() {
  return (
    <PageContainer>
      <PageHeader
        title="Tablero de planta"
        subtitle="Una fila por orden, una columna por paso: cuándo pasó cada etapa, quién la hizo y en qué máquina"
        actions={<Skeleton className="h-11 w-36 rounded-full" />}
      />
      <TableroSkeleton />
    </PageContainer>
  )
}
