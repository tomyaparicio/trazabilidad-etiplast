import { cn } from "@/lib/utils"

/**
 * Moldes de lo que está cargando: dibujan la FORMA de lo que viene, así nada
 * salta cuando llegan los datos. Para algo que se está haciendo (guardar, subir,
 * borrar) va la ruedita adentro del botón, no un molde.
 *
 * El gris sale de `--skeleton` (globals.css). Sobre un bloque azul de marca va
 * `bg-white/20`.
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("animate-pulse rounded-2xl bg-skeleton", className)}
      {...props}
    />
  )
}

/** Un número o una frase por venir. Es <span> para poder ir adentro de un <p>. */
function SkeletonTexto({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block h-[0.8em] w-40 max-w-full animate-pulse rounded-full bg-skeleton align-middle", className)}
    />
  )
}

/** Lo que escucha quien usa lector de pantalla: los moldes son sólo dibujo. */
function AvisoCargando({ children }: { children: React.ReactNode }) {
  return <span role="status" className="sr-only">{children}</span>
}

const ANCHOS = ["w-3/5", "w-2/5", "w-1/2", "w-1/3"]

/** Renglones de una lista corta (desplegables, avisos): el nombre y su detalle. */
function SkeletonLista({
  filas = 3, circulo = false, aviso, className,
}: {
  filas?: number
  /** Con el redondel del ícono o la inicial adelante. */
  circulo?: boolean
  aviso: string
  /** Para que cada renglón mida lo mismo que el de verdad. */
  className?: string
}) {
  return (
    <>
      <AvisoCargando>{aviso}</AvisoCargando>
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className={cn("flex min-h-12 items-center gap-3 px-4 py-2.5", className)}>
          {circulo && <Skeleton className="size-10 shrink-0 rounded-full" />}
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={cn("h-4 rounded-full", ANCHOS[i % ANCHOS.length])} />
            <Skeleton className="h-3 w-1/4 rounded-full" />
          </div>
        </div>
      ))}
    </>
  )
}

export { AvisoCargando, Skeleton, SkeletonLista, SkeletonTexto }
