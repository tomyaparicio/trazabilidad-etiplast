import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { PerfilSkeleton } from "./_components/perfil-skeleton"

export default function PerfilLoading() {
  return (
    <PageContainer>
      <div className="mx-auto w-full max-w-[47.5rem] space-y-5">
        <PageHeader title="Mi perfil" subtitle="Información de tu cuenta" />
        <PerfilSkeleton />
      </div>
    </PageContainer>
  )
}
