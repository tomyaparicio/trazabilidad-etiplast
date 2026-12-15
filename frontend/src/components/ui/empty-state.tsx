"use client"

import { type ReactNode } from "react"

interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

/**
 * Estado vacío reutilizable: ícono + título + descripción + acción opcional.
 * Rediseño 2027: tarjeta bento con ícono en círculo suave.
 */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 rounded-3xl bg-card px-6 py-16 shadow-card dark:border dark:border-border text-center ${className ?? ""}`}
    >
      {icon && (
        <div className="flex size-16 items-center justify-center rounded-full bg-subtle text-muted-foreground">
          {icon}
        </div>
      )}
      <p className="text-lg font-semibold text-foreground">{title}</p>
      {description && (
        <p className="max-w-md text-base text-foreground-2">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
