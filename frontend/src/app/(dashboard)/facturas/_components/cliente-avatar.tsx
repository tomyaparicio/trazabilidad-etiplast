import { cn } from "@/lib/utils"

const TONOS = [
  "bg-lila-soft text-lila",
  "bg-warn-soft text-warn",
  "bg-bad-soft text-bad",
  "bg-ok-soft text-ok",
  "bg-info-soft text-info",
  "bg-neutral-soft text-neutral",
]

/** Iniciales de una razón social: «Bodega Cerro Azul» → «BC». */
function iniciales(nombre: string) {
  const p = nombre.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter((w) => w.length > 2 || w === nombre.trim())
  const base = p.length ? p : nombre.trim().split(/\s+/)
  return ((base[0]?.[0] ?? "?") + (base[1]?.[0] ?? "")).toUpperCase()
}

/** Círculo con las iniciales del cliente; el tono sale del nombre (siempre el mismo). */
export function ClienteAvatar({ nombre, className }: { nombre?: string | null; className?: string }) {
  const n = (nombre ?? "").trim()
  let h = 0
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold",
        TONOS[h % TONOS.length],
        className,
      )}
    >
      {n ? iniciales(n) : "—"}
    </span>
  )
}
