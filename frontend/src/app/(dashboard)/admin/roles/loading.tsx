import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { RolesSkeleton } from "./_components/roles-skeleton"

export default function RolesLoading() {
  return (
    <PageContainer>
      <PageHeader eyebrow="Administración" title="Roles y permisos" subtitle="Definí qué secciones ve y qué acciones puede hacer cada rol." />
      <RolesSkeleton />
    </PageContainer>
  )
}
