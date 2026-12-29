import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { TablaSkeleton } from "@/components/ui/pagina-skeleton"
import { AvisoCargando } from "@/components/ui/skeleton"

export default function RubrosLoading() {
  return (
    <PageContainer>
      <AvisoCargando>Cargando los catálogos…</AvisoCargando>
      <PageHeader title="Catálogos" />
      <div className="grid gap-5 lg:grid-cols-2">
        <TablaSkeleton filas={5} />
        <TablaSkeleton filas={5} />
      </div>
    </PageContainer>
  )
}
