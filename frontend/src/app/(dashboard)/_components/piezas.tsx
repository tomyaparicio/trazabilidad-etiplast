"use client"

/**
 * Piezas del Panel de control (maquetas «Inicio», «InicioAdmin» e
 * «InicioComercial» del rediseño 2027). Son las mismas en las tres pestañas:
 * tarjeta, hero azul, botón redondo ↗, pastilla, barras por mes con la barra
 * actual en lila y su globo, dona y medidor.
 *
 * Todo va en rem: en escritorio la raíz cambia con el alto de la ventana, así
 * que el panel achica parejo y entra en una pantalla (1366×657 incluida).
 *
 * «Modo pantalla» (`xl:[@media(min-height:600px)]:` en las clases): desde
 * 1280px de ancho y 600px de alto el panel ocupa el alto de la ventana y las
 * listas largas scrollean dentro de su tarjeta. Las clases van escritas
 * enteras a propósito: Tailwind sólo genera lo que encuentra literal.
 */
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

export const nf = new Intl.NumberFormat("es-AR")
export const money = (v?: number | null) => "$ " + nf.format(Math.round(v ?? 0))
export const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
export const MESES_LARGOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]

/** «2026-12» → índice 0-11 del mes. */
export const mesDe = (clave: string) => Number(clave.split("-")[1]) - 1

/** Tarjeta del bento (maqueta `.card`): 28px de radio, sombra de token, sin borde. */
export const CARD = "rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card"
/** Título de tarjeta (maqueta `.ch h2`). */
export const TIT = "font-display text-[1.3125rem] font-bold leading-tight tracking-[-0.015em] text-foreground"
/** Bajada chica del título (maqueta `.ch h2 sup`). */
export const SUP = "mt-1 block font-sans text-sm font-semibold tracking-normal text-muted-foreground"
/** Número grande (maqueta `.gr`): Century Gothic, peso 400, NO negrita. */
export const NUM = "font-display font-normal leading-none tracking-[-0.02em] tabular-nums"

/** Número animado: cuenta desde lo que se está mostrando hasta el valor nuevo
 *  (ease-out). Respeta prefers-reduced-motion (muestra el valor directo). */
export function NumAnim({ value, format, duration = 900 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(0)
  const actual = useRef(0) // último valor pintado (para animar desde ahí)

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      actual.current = value
      const raf = requestAnimationFrame(() => setShown(value))
      return () => cancelAnimationFrame(raf)
    }
    const desde = actual.current
    if (desde === value) return
    let raf = 0
    const t0 = performance.now()
    const paso = (t: number) => {
      const p = Math.min((t - t0) / duration, 1)
      const eased = 1 - Math.pow(1 - p, 3)
      const v = desde + (value - desde) * eased
      actual.current = v
      setShown(v)
      if (p < 1) raf = requestAnimationFrame(paso)
      else actual.current = value
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])

  return <>{format(shown)}</>
}

/**
 * Tarjeta hero (maqueta `.hero.azulada`): degradé azul de Etiplast, igual en
 * claro y oscuro, con el brillo redondo abajo a la derecha. `isolate` + el
 * brillo en `-z-10` lo dejan entre el fondo y el contenido sin tener que
 * ponerle `relative` a cada hijo.
 */
export function Hero({ className, style, children }: { className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  return (
    <section className={cn("eti-in relative isolate flex flex-col overflow-hidden rounded-3xl bg-hero p-[1.25rem_1.375rem] text-white", className)} style={style}>
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-[5.625rem] -right-[3.75rem] -z-10 size-[18.75rem] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.28),transparent_65%)]"
      />
      {children}
    </section>
  )
}

/** Botón redondo ↗ (maqueta `.circ`). Sobre el hero va translúcido. */
export function Circ({ href, label, sobreHero = false }: { href: string; label: string; sobreHero?: boolean }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 xl:size-9",
        sobreHero
          ? "bg-white/15 text-white hover:bg-white/25 focus-visible:ring-white"
          : "bg-subtle text-foreground hover:bg-lila-soft focus-visible:ring-ring",
      )}
    >
      <ArrowUpRight className="size-5" strokeWidth={2.4} aria-hidden />
    </Link>
  )
}

/** Círculo con ícono (maqueta `.et-i`). */
export function IconoCirculo({ icon: Icon, className }: { icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-lila xl:size-9", className)}>
      <Icon className="size-5" strokeWidth={2.2} />
    </span>
  )
}

/** Pastilla gris (maqueta `.pildora`): un rótulo, no un control. */
export function Pildora({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-subtle px-3.5 text-[0.9375rem] font-semibold text-foreground-2">
      {children}
    </span>
  )
}

/** Botón «fantasma» chico (maqueta `.b.b-fant.b-sm`): sólo el contorno. */
export function BotonFant({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold text-foreground ring-[1.5px] ring-inset ring-border transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:h-10"
    >
      {children}
    </Link>
  )
}

// ── Barras por mes ──────────────────────────────────────────────────────────

export type Barra = {
  /** «2026-12» */
  clave: string
  /** Lo que va abajo de la barra («Dic»). */
  mes: string
  valor: number
  /** Lo que va en la pastilla («8,45»). */
  etiqueta: string
  /** Texto completo para el `title` y los lectores de pantalla. */
  titulo: string
}

/**
 * Barras con la pastilla del valor y el mes abajo (maqueta `.brs`). La barra
 * destacada va en lila sólido y lleva el globo blanco arriba. En «modo
 * pantalla» las barras se estiran al alto que les deja la tarjeta.
 */
export function Barras({
  datos, hot, globo, anchoMinimo,
}: {
  datos: Barra[]
  hot: number
  globo?: { titulo: string; detalle?: string | null }
  /** Ancho mínimo de la grilla (rem) para que doce pastillas no se pisen en el celular. */
  anchoMinimo?: string
}) {
  const max = Math.max(...datos.map((d) => d.valor), 1)
  // El globo se apoya del lado de adentro de la tarjeta: a la izquierda de la
  // barra si está en la mitad derecha, a la derecha si está en la izquierda.
  const globoDerecha = hot >= datos.length / 2
  return (
    <div className="sin-barra -mx-1 overflow-x-auto px-1 pt-[3.75rem] xl:overflow-visible xl:[@media(min-height:600px)]:flex xl:[@media(min-height:600px)]:min-h-0 xl:[@media(min-height:600px)]:flex-1 xl:[@media(min-height:600px)]:flex-col">
      <div
        className="grid gap-2.5 xl:[@media(min-height:600px)]:min-h-0 xl:[@media(min-height:600px)]:flex-1"
        style={{ gridTemplateColumns: `repeat(${datos.length}, minmax(0, 1fr))`, minWidth: anchoMinimo }}
      >
        {datos.map((d, i) => {
          const on = i === hot
          const alto = d.valor > 0 ? Math.max((d.valor / max) * 92, 6) : 3
          return (
            <div key={d.clave} className="flex min-h-0 flex-col items-center gap-1.5" title={d.titulo}>
              <div className="relative flex h-[8.5rem] w-full items-end xl:[@media(min-height:600px)]:h-auto xl:[@media(min-height:600px)]:min-h-[1.5rem] xl:[@media(min-height:600px)]:flex-1">
                <i
                  className={cn("bar-grow relative block w-full rounded-[1rem]", on ? "bg-lila" : "bg-lila-soft")}
                  style={{ height: `${alto}%`, animationDelay: `${i * 50}ms` }}
                >
                  {on && globo && (
                    <em
                      className={cn(
                        "absolute bottom-[calc(100%+0.5rem)] z-[2] flex flex-col gap-0.5 whitespace-nowrap rounded-[0.875rem] bg-foreground px-3 py-2 not-italic text-background shadow-card",
                        globoDerecha ? "right-0" : "left-0",
                      )}
                    >
                      <b className="text-[0.9375rem] font-bold leading-tight">{globo.titulo}</b>
                      {globo.detalle && <small className="text-[0.8125rem] leading-tight opacity-80">{globo.detalle}</small>}
                    </em>
                  )}
                </i>
              </div>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums",
                  on ? "bg-lila text-card" : "bg-subtle text-foreground-2",
                )}
              >
                {d.etiqueta}
              </span>
              <span className="text-sm font-semibold text-muted-foreground">{d.mes}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Dona y medidor ──────────────────────────────────────────────────────────

const R = 74
const C = 2 * Math.PI * R

/**
 * Dona en SVG (maqueta `.dn-g`): segmentos con 4 unidades de aire entre uno y
 * otro, o un solo arco de progreso con punta redonda (`progreso`, 0-100).
 * El tamaño lo pone `className` (ancho y alto), así en «modo pantalla» puede
 * achicarse con la tarjeta.
 */
export function Dona({
  segmentos, progreso, className, children,
}: {
  segmentos?: { valor: number; color: string }[]
  progreso?: number
  className?: string
  children?: React.ReactNode
}) {
  const total = (segmentos ?? []).reduce((s, x) => s + x.valor, 0)
  let acc = 0
  return (
    <div className={cn("relative aspect-square shrink-0", className)}>
      <svg viewBox="0 0 200 200" className="block size-full" aria-hidden>
        <circle cx="100" cy="100" r={R} fill="none" stroke="var(--subtle)" strokeWidth="20" />
        {progreso !== undefined && progreso > 0 && (
          <circle
            cx="100" cy="100" r={R} fill="none" stroke="var(--lila)" strokeWidth="20" strokeLinecap="round"
            pathLength={100} strokeDasharray={`${Math.min(progreso, 100)} 100`} transform="rotate(-90 100 100)"
          />
        )}
        {total > 0 && segmentos?.map((s, i) => {
          if (s.valor <= 0) return null
          const largo = Math.max((s.valor / total) * C - (total === s.valor ? 0 : 4), 1)
          const desde = acc + (total === s.valor ? 0 : 2)
          acc += (s.valor / total) * C
          return (
            <circle
              key={i} cx="100" cy="100" r={R} fill="none" stroke={s.color} strokeWidth="20"
              strokeDasharray={`${largo} ${C}`} strokeDashoffset={-desde} transform="rotate(-90 100 100)"
            />
          )
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}

/**
 * Medidor de medio arco (maqueta `.gg`), lila sobre gris, con 0% y 100% abajo
 * de cada punta. En «modo pantalla» el arco toma el alto que le deja la
 * tarjeta (con tope) y el ancho sale de la proporción del dibujo.
 */
export function Medidor({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)))
  return (
    <div className="flex w-full flex-col items-center justify-center pb-7 xl:[@media(min-height:600px)]:min-h-0 xl:[@media(min-height:600px)]:flex-1">
      <div className="relative aspect-[240/132] w-full max-w-[20rem] xl:[@media(min-height:600px)]:h-full xl:[@media(min-height:600px)]:max-h-[11rem] xl:[@media(min-height:600px)]:w-auto">
        <svg viewBox="0 0 240 132" className="block size-full" aria-hidden>
          <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="var(--subtle)" strokeWidth="24" strokeLinecap="round" pathLength={100} />
          {p > 0 && (
            <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="var(--lila)" strokeWidth="24" strokeLinecap="round"
              pathLength={100} strokeDasharray={`${p} 100`} />
          )}
        </svg>
        <div className="absolute inset-x-0 bottom-0 text-center">
          <b className={cn(NUM, "text-[3rem]")}><NumAnim value={pct} format={(n) => String(Math.round(n))} />%</b>
        </div>
        {/* Las puntas del arco están en x=20 y x=220 de 240: 8,3% y 91,7%. */}
        <span className="absolute left-[8.3%] top-full mt-1.5 -translate-x-1/2 text-sm font-semibold text-muted-foreground">0%</span>
        <span className="absolute left-[91.7%] top-full mt-1.5 -translate-x-1/2 text-sm font-semibold text-muted-foreground">100%</span>
      </div>
    </div>
  )
}

// ── Nombres de personas ─────────────────────────────────────────────────────

/** «Sofía González» → «Sofía G.» (como lo dice la maqueta). */
export function nombreCorto(nombre: string | null | undefined): string | null {
  const p = (nombre ?? "").trim().split(/\s+/).filter(Boolean)
  if (p.length === 0) return null
  if (p.length === 1) return p[0]
  return `${p[0]} ${p[p.length - 1][0].toUpperCase()}.`
}

/** «Sofía González» → «SG». */
export function iniciales(nombre: string | null | undefined): string {
  const p = (nombre ?? "").trim().split(/\s+/).filter(Boolean)
  if (p.length === 0) return "?"
  return ((p[0][0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase()
}
