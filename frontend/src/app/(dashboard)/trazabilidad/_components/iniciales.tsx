import { cn } from "@/lib/utils"

const TONOS = [
  "bg-lila-soft text-lila",
  "bg-warn-soft text-warn",
  "bg-bad-soft text-bad",
  "bg-ok-soft text-ok",
  "bg-info-soft text-info",
  "bg-neutral-soft text-neutral",
]

/** «Lácteos del Sur» → «LS»: las dos primeras palabras de más de dos letras. */
function iniciales(nombre: string) {
  const p = nombre.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter((w) => w.length > 2 || w === nombre.trim())
  const base = p.length ? p : nombre.trim().split(/\s+/)
  return ((base[0]?.[0] ?? "?") + (base[1]?.[0] ?? "")).toUpperCase()
}

/** Círculo con las iniciales del cliente; el tono sale del nombre (siempre el mismo). */
export function Iniciales({ nombre, className }: { nombre: string; className?: string }) {
  let h = 0
  for (const ch of nombre) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-[2.375rem] shrink-0 place-items-center rounded-full text-[0.8125rem] font-bold",
        TONOS[h % TONOS.length],
        className,
      )}
    >
      {iniciales(nombre)}
    </span>
  )
}
