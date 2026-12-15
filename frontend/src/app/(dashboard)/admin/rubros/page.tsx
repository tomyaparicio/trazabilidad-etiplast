"use client"

import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { CatalogosVista } from "../_components/catalogos-vista"

export default function AdminCatalogosPage() {
  return (
    <PageContainer>
      <PageHeader title="Catálogos" />
      <CatalogosVista />
    </PageContainer>
  )
}
