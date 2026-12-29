"use client"

/**
 * Piezas chicas compartidas por las tarjetas del reporte: el marco de carga,
 * el bloque de error con reintento, el avatar de iniciales y el selector en
 * píldora (`.tabs` de la maqueta).
 */

import { AlertCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"

/** Placeholder de carga para una tarjeta del reporte: mismo marco que las reales. */
export function ChartSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card dark:border dark:border-border ${className}`}>
      <div className="mb-6 space-y-2">
        <Skeleton className="h-6 w-40 rounded-full" />
        <Skeleton className="h-4 w-56 rounded-full" />
      </div>
      <Skeleton className="h-[12rem] w-full rounded-2xl" />
    </div>
  )
}

/** Panel de error con reintento: reemplaza una sección cuando su fetch falla. */
export function ErrorBlock({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <EmptyState
      icon={<AlertCircle className="size-8" strokeWidth={1.5} />}
      title="No se pudieron cargar los datos"
      description={message}
      action={
        <Button variant="outline" size="sm" onClick={onRetry} className="gap-2">
          <RefreshCw className="size-3.5" />
          Reintentar
        </Button>
      }
    />
  )
}

/** Iniciales de una marca para el círculo (ej. «Lácteos del Sur» → «LS»). */
export function iniciales(nombre: string): string {
  const palabras = nombre.split(/\s+/).filter((w) => /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/.test(w[0] ?? ""))
  const letras = (palabras.length > 1 ? [palabras[0], palabras[1]] : [palabras[0] ?? nombre])
    .map((w) => w[0] ?? "")
    .join("")
  return (letras || "?").slice(0, 2).toUpperCase()
}

const TONOS_AVATAR = [
  "bg-lila-soft text-lila",
  "bg-ok-soft text-ok",
  "bg-warn-soft text-warn",
  "bg-info-soft text-info",
  "bg-neutral-soft text-neutral",
]

/** Círculo con las iniciales; el tono sale del nombre, así un cliente siempre se ve igual. */
export function Avatar({ nombre, className = "size-10" }: { nombre: string; className?: string }) {
  let h = 0
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full text-sm font-bold ${TONOS_AVATAR[h % TONOS_AVATAR.length]} ${className}`}
    >
      {iniciales(nombre)}
    </span>
  )
}

/** Selector en píldora de la maqueta (`.tabs`): el activo lleva el punto y el color de la navegación. */
export function Pestanas<T extends string>({
  items,
  value,
  onChange,
  label,
  fondo = "subtle",
}: {
  items: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
  fondo?: "subtle" | "card"
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`sin-barra flex max-w-full self-start overflow-x-auto rounded-full p-[0.3125rem] ${
        fondo === "subtle" ? "bg-subtle" : "bg-card shadow-card dark:border dark:border-border"
      }`}
    >
      {items.map((it) => {
        const activa = value === it.value
        return (
          <button
            key={it.value}
            type="button"
            onClick={() => onChange(it.value)}
            aria-pressed={activa}
            className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activa ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:text-foreground"
            }`}
          >
            {activa && <span className="size-2 rounded-full bg-nav-dot" />}
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

/** Cabecera de tarjeta de la maqueta (`.ch`): título, subtítulo gris y, opcional, algo a la derecha. */
export function TarjetaCabecera({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string
  subtitulo?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3">
      <div className="min-w-0">
        <h2 className="font-display text-[1.3125rem] font-bold leading-tight text-foreground">{titulo}</h2>
        {subtitulo && <p className="mt-1 text-[0.875rem] font-semibold text-muted-foreground">{subtitulo}</p>}
      </div>
      {children}
    </div>
  )
}

/** Marco de tarjeta de la maqueta (`.card`): 28px, sombra, padding 22/24. */
export const TARJETA = "rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card dark:border dark:border-border"
