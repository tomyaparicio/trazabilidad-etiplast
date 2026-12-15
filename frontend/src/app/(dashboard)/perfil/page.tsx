"use client"

import { useState, useEffect, useCallback } from "react"
import { api } from "@/lib/api"
import type { UserAdmin } from "@/lib/api/types"
import { User, Mail, Shield, CheckCircle, XCircle, Hash, TriangleAlert, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"

const ROLE_LABELS: Record<string, { label: string; variant: "info" | "warn" | "neutral" }> = {
  admin: { label: "Administrador", variant: "info" },
  user:  { label: "Usuario",       variant: "neutral" },
}

function RoleBadge({ role }: { role: string }) {
  const s = ROLE_LABELS[role] ?? { label: role, variant: "neutral" as const }
  return (
    <Badge variant={s.variant}>
      <Shield />
      {s.label}
    </Badge>
  )
}

function AvatarBlock({ user }: { user: UserAdmin }) {
  const initials = [user.nombre?.[0], user.apellido?.[0]]
    .filter(Boolean)
    .join("")
    .toUpperCase() || user.email[0].toUpperCase()

  return (
    <div className="flex items-center gap-4 p-5 sm:gap-[1.375rem] sm:p-[2rem_2.25rem]">
      <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-hero text-3xl font-bold text-white sm:size-24 sm:text-[2.125rem]">
        {initials}
      </div>
      <div className="min-w-0">
        <p className="font-display text-2xl font-bold tracking-tight break-words text-foreground sm:text-[1.875rem]">{user.nombre_completo}</p>
        <p className="mt-1 text-base break-all text-foreground-2 sm:text-lg">{user.email}</p>
      </div>
    </div>
  )
}

function InfoRow({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-h-[4.5rem] items-center justify-between gap-4 border-t border-border px-5 py-4 sm:gap-[1.125rem] sm:px-9 sm:py-5">
      <div className="flex shrink-0 items-center gap-3.5 text-base font-semibold text-foreground-2 sm:gap-[1.125rem]">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-subtle text-lila">
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
        <span>{label}</span>
      </div>
      <div className="min-w-0 text-right text-[1.0625rem] font-semibold break-words text-foreground sm:text-[1.1875rem]">{value}</div>
    </div>
  )
}

export default function PerfilPage() {
  const [user, setUser] = useState<UserAdmin | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const loadProfile = useCallback(() => {
    setLoading(true)
    setError("")
    api.auth.me()
      .then(setUser)
      .catch(() => setError("No se pudo cargar la información del perfil."))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { loadProfile() }, [loadProfile])

  return (
    <PageContainer>

      <div className="mx-auto w-full max-w-[47.5rem] space-y-5">
        {/* ── Header ── */}
        <PageHeader title="Mi perfil" subtitle="Información de tu cuenta" />

        {loading && (
          <div className="overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border">
            <div className="flex items-center gap-5 p-5 sm:p-[2rem_2.25rem]">
              <Skeleton className="size-20 shrink-0 rounded-full sm:size-24" />
              <div className="space-y-2.5">
                <Skeleton className="h-6 w-44 rounded-full" />
                <Skeleton className="h-4 w-56 rounded-full" />
              </div>
            </div>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex min-h-[4.5rem] items-center justify-between gap-4 border-t border-border px-5 py-4 sm:px-9">
                <div className="flex items-center gap-4">
                  <Skeleton className="size-12 rounded-full" />
                  <Skeleton className="h-4 w-28 rounded-full" />
                </div>
                <Skeleton className="h-4 w-24 rounded-full" />
              </div>
            ))}
          </div>
        )}

        {error && !loading && (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-12 text-center shadow-card dark:border dark:border-border">
            <div className="flex size-16 items-center justify-center rounded-full bg-bad-soft text-bad">
              <TriangleAlert className="size-7" strokeWidth={1.75} />
            </div>
            <p className="text-lg font-semibold text-foreground">{error}</p>
            <Button onClick={loadProfile} variant="outline" className="mt-1">
              <RefreshCw className="size-4" />
              Reintentar
            </Button>
          </div>
        )}

        {user && !loading && (
          /* ── Tarjeta principal ── */
          <div className="overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border">
            <AvatarBlock user={user} />

            <InfoRow
              icon={Hash}
              label="ID de usuario"
              value={<span className="font-mono">#{user.id}</span>}
            />
            <InfoRow
              icon={Mail}
              label="Email"
              value={user.email}
            />
            <InfoRow
              icon={User}
              label="Nombre"
              value={user.nombre_completo}
            />
            <InfoRow
              icon={Shield}
              label="Rol"
              value={<RoleBadge role={user.role} />}
            />
            <InfoRow
              icon={user.is_active ? CheckCircle : XCircle}
              label="Estado de la cuenta"
              value={
                user.is_active
                  ? <Badge variant="ok"><CheckCircle /> Activa</Badge>
                  : <Badge variant="bad"><XCircle /> Inactiva</Badge>
              }
            />
          </div>
        )}
      </div>
    </PageContainer>
  )
}
