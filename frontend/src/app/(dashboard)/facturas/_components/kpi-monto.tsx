import { SkeletonTexto } from "@/components/ui/skeleton"

/**
 * Cifra grande de una tarjeta KPI (maqueta `.kpi .k-n b`): Century Gothic en
 * peso 400 (nunca negrita) y el «$» más chico, apoyado en la línea de arriba.
 * Recibe el texto ya formateado («$ 48.350.000») para no tocar cómo se calcula.
 */
export function KpiMonto({ texto, className = "", cargando = false }: {
  texto: string
  className?: string
  /** Todavía no llegó: va el molde, no un «$ 0» que después salta. */
  cargando?: boolean
}) {
  const m = /^(\S{1,3})\s+(.*)$/.exec(texto)
  return (
    <p className={`stat-num stat-num--sm mt-1 !text-[2.5rem] !font-normal ${className || "text-foreground"}`}>
      {cargando ? <SkeletonTexto className="w-[4em] rounded-xl" /> : m ? (
        <>
          <span className="mr-1.5 align-[0.3em] text-[0.6em]">{m[1]}</span>
          {m[2]}
        </>
      ) : (
        texto
      )}
    </p>
  )
}

/** Círculo de ícono de la esquina de la tarjeta KPI (maqueta `.fc-i`). */
export function KpiIcono({ children, alerta = false }: { children: React.ReactNode; alerta?: boolean }) {
  return (
    <span
      className={`grid size-10 shrink-0 place-items-center rounded-full ${alerta ? "bg-bad-soft text-bad" : "bg-subtle text-lila"}`}
    >
      {children}
    </span>
  )
}
