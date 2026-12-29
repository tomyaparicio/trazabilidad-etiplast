"use client"

/**
 * Los cuatro números de la cobranza, y el calendario de lo que se va a acreditar.
 *
 * ── TRES ESTADOS, TRES DIBUJOS DISTINTOS ────────────────────────────────────
 *
 * Esta pantalla es de PLATA, y en una pantalla de plata un cero inventado es
 * peor que un error: el error se nota, el cero falso no. Antes, si
 * `GET /cobranzas/resumen` fallaba, las cuatro fichas se dibujaban igual con
 * «$ 0 · Plata disponible» y la tira del calendario desaparecía entera, sin
 * aviso. El que entraba a ver cuánta plata tenía leía cero y se lo creía —con
 * el listado de abajo mostrando $ 16.361.001 en la misma pantalla—.
 *
 * Así que el estado del pedido se dibuja de tres maneras que no se pueden
 * confundir:
 *
 *   cargando  → esqueleto. No hay número que leer todavía.
 *   falló     → NINGÚN número. Un cartel que dice que el servidor no contestó.
 *   dato      → los números. Un «$ 0» acá es un cero de verdad.
 *
 * Y un cuarto caso, el que vale la pena: falló PERO hay un dato bueno de antes.
 * Ahí se conserva lo último que se pudo leer —igual que `lib/use-tablero.ts`
 * con el tablero de planta— y se dice arriba, en una banda, que eso es viejo.
 * Un número viejo marcado como viejo sirve; un número viejo disfrazado de
 * actual es la misma mentira de antes.
 *
 * ── POR QUÉ CUATRO COLORES DISTINTOS ────────────────────────────────────────
 *
 * Los cuatro son pesos, pero no son lo mismo. «Entró» es plata disponible,
 * «en cartera» es una promesa con fecha, «por acreditar» es una fecha y
 * «rechazado» es una pérdida. Si se pintaran todos igual, el día que el banco
 * rechace un cheque la pantalla mentiría. Se usan los mismos colores que el
 * resto del ERP ya tiene:
 *   verde  = plata que ya está (Facturas: «Cobrado · ya ingresado»)
 *   ámbar  = todavía falta     (Facturas: «Pendiente de cobro»)
 *   rojo   = el problema
 * «Por acreditar» queda NEUTRO a propósito: no es un estado, es una fecha, y
 * en dorado quedaría a un pelo del ámbar de «en cartera» en tema oscuro
 * (#f5eb4a contra #fcd34d) — dos fichas que se leen igual de un vistazo es
 * exactamente lo que hay que evitar acá.
 */

import { CalendarClock, ArrowUpRight, CircleX, RefreshCw, TriangleAlert, Wallet } from "lucide-react"
import type { CobranzasResumen as Resumen } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { cantidad, fmtMes, money } from "./cobranza-presentacion"
import { KpiIcono, KpiMonto } from "../../facturas/_components/kpi-monto"

/**
 * El pedido del panel, con su estado a la vista.
 *
 * `datos` y `falló` son independientes a propósito: se puede tener las dos
 * cosas a la vez (dato bueno de antes + el último intento caído), y ése es
 * justo el caso que hay que poder dibujar.
 */
export type EstadoResumen = {
  /** `null` mientras no contestó nunca bien */
  datos: Resumen | null
  /** Hay un pedido en vuelo */
  cargando: boolean
  /** El último pedido falló. Puede ser `true` con `datos` cargados: dato viejo. */
  falló: boolean
  /** Lo que dijo la API, para no mostrar un genérico */
  mensaje: string | null
}

function Ficha({
  icono: Icono,
  titulo,
  figura,
  claseFigura,
  pie,
  destacado = false,
}: {
  icono: React.ComponentType<{ className?: string; strokeWidth?: number }>
  titulo: string
  figura: string
  claseFigura: string
  pie: string
  /** Tiñe la ficha entera: para que un rechazo no se pueda pasar por alto. */
  destacado?: boolean
}) {
  return (
    // La ficha destacada se marca con un BORDE rojo pleno (outline: `.stat-card` pisa el box-shadow de los ring-*), no tiñendo el
    // fondo: un tinte le baja el contraste al rótulo y al pie.
    <div className={`stat-card flex flex-col gap-1.5 p-[1.25rem_1.375rem] ${destacado ? "outline outline-2 -outline-offset-2 outline-bad" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="stat-label">{titulo}</p>
        <KpiIcono alerta={destacado}>
          <Icono className="size-5" strokeWidth={1.9} />
        </KpiIcono>
      </div>
      <KpiMonto texto={figura} className={claseFigura} />
      <p className="text-sm text-muted-foreground">{pie}</p>
    </div>
  )
}

/** Cargando: cuatro huecos con la forma de las fichas, ningún número. */
function Esqueleto() {
  return (
    <section
      className="kpis kpis-plata grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4"
      aria-busy="true"
      aria-label="Cargando los números de la cobranza"
    >
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="stat-card p-[1.125rem_1.25rem]">
          <div className="h-4 w-28 animate-pulse rounded-full bg-skeleton" />
          <div className="mt-4 h-9 w-40 animate-pulse rounded-lg bg-skeleton" />
          <div className="mt-3 h-4 w-28 animate-pulse rounded-full bg-skeleton" />
        </div>
      ))}
    </section>
  )
}

/**
 * Falló y no hay NADA que mostrar.
 *
 * Acá no va ninguna cifra, ni siquiera un guión en el lugar de la cifra: el
 * hueco con forma de número invita a leerlo como «no hay plata». Lo que se
 * dibuja es un cartel que dice qué pasó y un botón para volver a pedirlo.
 */
function PanelCaido({
  mensaje,
  cargando,
  onReintentar,
}: {
  mensaje: string | null
  cargando: boolean
  onReintentar: () => void
}) {
  return (
    <section
      // Borde rojo pleno: el texto de abajo no puede ir sobre un fondo teñido
      // sin perder contraste, y un total que falta tiene que verse.
      className="flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-10 text-center shadow-card ring-2 ring-bad"
      role="alert"
    >
      <div className="grid size-16 place-items-center rounded-full bg-bad-soft text-bad">
        <TriangleAlert className="size-7" strokeWidth={1.75} />
      </div>
      <p className="font-display text-[1.3125rem] font-bold text-foreground">
        No se pudieron leer los números de la cobranza
      </p>
      <p className="max-w-lg text-base leading-snug text-foreground-2">
        Esto <span className="font-bold text-foreground">no quiere decir que no haya plata</span>:
        quiere decir que el servidor no contestó. Hasta que conteste, esta pantalla no muestra
        ningún total, para no hacerte creer que hay cero.
      </p>
      {mensaje && (
        <p className="max-w-lg text-sm text-foreground-2">
          El servidor dijo: «{mensaje}».
        </p>
      )}
      <Button onClick={onReintentar} disabled={cargando} variant="outline" className="mt-1">
        <RefreshCw className={`size-4 ${cargando ? "animate-spin" : ""}`} />
        {cargando ? "Pidiendo…" : "Reintentar"}
      </Button>
    </section>
  )
}

/** Hay dato, pero es el de antes: el último intento se cayó. */
function BandaDatoViejo({
  mensaje,
  cargando,
  onReintentar,
}: {
  mensaje: string | null
  cargando: boolean
  onReintentar: () => void
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-3xl bg-warn-soft px-6 py-4"
      role="status"
    >
      <p className="flex items-start gap-2 text-[0.9375rem] font-semibold leading-snug text-warn">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" strokeWidth={2} />
        <span>
          Estos números son los últimos que se pudieron leer. El intento de ahora falló
          {mensaje ? `: ${mensaje}` : ""}.
        </span>
      </p>
      <Button onClick={onReintentar} disabled={cargando} variant="outline" size="sm">
        <RefreshCw className={`size-4 ${cargando ? "animate-spin" : ""}`} />
        {cargando ? "Pidiendo…" : "Reintentar"}
      </Button>
    </div>
  )
}

export function CobranzasResumen({
  estado,
  onReintentar,
}: {
  estado: EstadoResumen
  onReintentar: () => void
}) {
  const { datos, cargando, falló, mensaje } = estado

  // Sin dato bueno todavía: o se está pidiendo, o se cayó. Nunca un cero.
  if (!datos) {
    return falló ? (
      <PanelCaido mensaje={mensaje} cargando={cargando} onReintentar={onReintentar} />
    ) : (
      <Esqueleto />
    )
  }

  const entrado = datos.entrado ?? { mes: 0, anio: 0 }
  const enCartera = datos.en_cartera ?? { total: 0, cantidad: 0 }
  const rechazados = datos.rechazados ?? { total: 0, cantidad: 0 }
  const meses = datos.por_acreditar ?? []

  // El próximo mes del calendario: ése es el número útil acá. El TOTAL por
  // acreditar sería el mismo que «en cartera» (es la misma plata, agrupada por
  // mes), y repetirlo en dos fichas las haría leerse como dos cosas.
  const proximo = meses[0] ?? null
  const maxMes = meses.reduce((m, x) => Math.max(m, x.total ?? 0), 0)

  return (
    <>
      {falló && (
        <BandaDatoViejo mensaje={mensaje} cargando={cargando} onReintentar={onReintentar} />
      )}
      <section>
        <div className="kpis kpis-plata grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <Ficha
            icono={ArrowUpRight}
            titulo="Entró este mes"
            figura={money(entrado.mes)}
            claseFigura="text-foreground"
            pie={`Plata disponible · ${money(entrado.anio)} en el año`}
          />
          <Ficha
            icono={Wallet}
            titulo="En cartera"
            figura={money(enCartera.total)}
            claseFigura="text-foreground"
            pie={
              enCartera.cantidad === 1
                ? "1 cheque sin acreditar"
                : `${cantidad(enCartera.cantidad)} cheques sin acreditar`
            }
          />
          <Ficha
            icono={CalendarClock}
            titulo="Próxima acreditación"
            figura={proximo ? money(proximo.total) : "—"}
            claseFigura="text-foreground"
            pie={
              proximo
                ? `${fmtMes(proximo.mes)} · ${cantidad(proximo.cantidad)} ${proximo.cantidad === 1 ? "cheque" : "cheques"}`
                : "No hay cheques agendados"
            }
          />
          <Ficha
            icono={CircleX}
            titulo="Rechazados"
            figura={money(rechazados.total)}
            claseFigura="text-bad"
            pie={
              rechazados.cantidad === 0
                ? "Ningún cheque rechazado"
                : `${cantidad(rechazados.cantidad)} ${rechazados.cantidad === 1 ? "cheque" : "cheques"} a reclamar`
            }
            destacado={rechazados.cantidad > 0}
          />
        </div>
      </section>

      {/* Se dibuja SIEMPRE que haya dato, aunque venga vacía: la ausencia de
          cheques se dice con palabras, no desapareciendo el bloque (si no, «no
          hay cheques» y «el pedido se cayó» se verían igual). */}
      <section className="grid grid-cols-1 gap-x-10 gap-y-5 rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card dark:border dark:border-border lg:grid-cols-[17.5rem_1fr]">
        <div>
          <h2 className="font-display text-[1.3125rem] font-bold text-foreground">Cuándo se hace efectivo</h2>
          <p className="mt-2 text-base text-foreground-2">Fecha de pago de cada cheque, mes por mes</p>
        </div>
        {meses.length === 0 ? (
          <p className="self-center text-base font-semibold text-foreground-2">
            No hay ningún cheque con fecha de pago agendada.
          </p>
        ) : (
          <ul className="flex flex-col gap-3.5">
            {meses.map((m, i) => (
              <li
                key={m.mes}
                className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[6.875rem_1fr_8.75rem_5.625rem]"
              >
                <span className="text-base font-bold text-foreground">{fmtMes(m.mes)}</span>
                <span className="text-lg font-bold tabular-nums text-foreground sm:order-3 sm:text-right">{money(m.total)}</span>
                {/* La barra repite el número de al lado: es sólo para ver de un
                    golpe qué mes pesa más. */}
                <div className="col-span-2 h-3 overflow-hidden rounded-full bg-subtle sm:order-2 sm:col-span-1" aria-hidden>
                  <div
                    className={`h-full rounded-full ${i === 0 ? "bg-primary" : "bg-lila/35"}`}
                    style={{ width: `${maxMes > 0 ? Math.max(6, Math.round(((m.total ?? 0) / maxMes) * 100)) : 0}%` }}
                  />
                </div>
                <span className="col-span-2 text-[0.9375rem] text-foreground-2 sm:order-4 sm:col-span-1 sm:text-right">
                  {cantidad(m.cantidad)} {m.cantidad === 1 ? "cheque" : "cheques"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
