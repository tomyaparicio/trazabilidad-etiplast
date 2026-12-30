"use client"

/**
 * Fecha estimada de finalización y atraso proyectado (RF-13 · RF-14).
 *
 * Lo que se muestra es una ESTIMACIÓN y la pantalla lo dice: sobre este número
 * la oficina le contesta al cliente, así que tiene que quedar claro de dónde
 * sale (promedios de las órdenes ya cerradas, o el plazo de referencia de la
 * empresa donde todavía no hay historial: ahí se marca «provisoria»).
 *
 * Índice de riesgo (OE-3) = días estimados que faltan ÷ días hasta la fecha
 * comprometida. 100 % o más: demorada. Desde el umbral del admin: en riesgo.
 *
 * Las órdenes vienen ya ordenadas por atraso del backend: lo que hay que mirar
 * primero queda arriba.
 *
 * Maqueta: UNA tarjeta con los tres promedios por etapa arriba y la lista de
 * órdenes abajo. Desde `lg` la lista es una grilla de columnas; en celular
 * cada orden pasa a una tarjetita con sus datos rotulados.
 */

import { AlertTriangle, CalendarClock, Clock, Layers, Printer, Scissors, type LucideIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { fechaCorta } from "@/lib/fechas"
import type { EstadoPlazo, ReporteEstimaciones } from "@/lib/api/types"
import { Avatar, TARJETA, TarjetaCabecera } from "./estados"

type OrdenEstimada = ReporteEstimaciones["ordenes"][number]

const ETIQUETA_ETAPA: Record<string, string> = {
  extrusion: "Extrusión",
  impresion: "Impresión",
  troquelado: "Troquelado",
}

/** Ícono de cada etapa (lucide); compartido con la tabla de esperas. */
export const ICONO_ETAPA: Record<string, LucideIcon> = {
  extrusion: Layers,
  impresion: Printer,
  troquelado: Scissors,
}

function etiquetaEtapa(clave: string): string {
  return ETIQUETA_ETAPA[clave] ?? clave
}

/** Etapa con su ícono, en la píldora de la maqueta (`.donde`). */
function EtapaPildora({ clave }: { clave: string }) {
  const Icono = ICONO_ETAPA[clave]
  return (
    <span className="inline-flex h-[2.125rem] items-center gap-2 rounded-full bg-subtle px-3 text-[0.9375rem] font-semibold whitespace-nowrap text-foreground">
      {Icono && <Icono className="size-4 text-lila" strokeWidth={1.75} />}
      {etiquetaEtapa(clave)}
    </span>
  )
}

const PLAZO: Record<EstadoPlazo, { texto: string; color: "ok" | "warn" | "bad" | "neutral" }> = {
  en_termino: { texto: "En término", color: "ok" },
  en_riesgo: { texto: "En riesgo", color: "warn" },
  demorada: { texto: "Demorada", color: "bad" },
  sin_plazo: { texto: "Sin plazo pactado", color: "neutral" },
}

/** Cómo viene con el plazo: texto y color, nunca sólo color. */
function Plazo({ o }: { o: OrdenEstimada }) {
  const { texto, color } = PLAZO[o.estado_plazo]
  const tarde = o.atraso_proyectado_dias
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 lg:block">
      <Badge variant={color}>
        {(color === "bad" || color === "warn") && <AlertTriangle strokeWidth={2.5} />}
        {texto}
      </Badge>
      {!!tarde && (
        <span className="text-sm font-semibold text-foreground-2 lg:mt-1 lg:block">
          {tarde} {tarde === 1 ? "día tarde" : "días tarde"}
        </span>
      )}
    </div>
  )
}

/** El índice como porcentaje: 0,8 → «80 %». */
const porcentaje = (indice: number | null) => (indice == null ? "—" : `${Math.round(indice * 100)} %`)

const COLS =
  "lg:grid-cols-[5.5rem_minmax(0,1.3fr)_9.375rem_minmax(0,1fr)_7.25rem_6.5rem_4.25rem_9.5rem]"

/** Celda: en celular lleva su rótulo arriba; desde `lg` el rótulo vive en el encabezado. */
function Celda({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-sm font-semibold text-muted-foreground lg:hidden">{rotulo}</span>
      {children}
    </div>
  )
}

export function EstimacionesTabla({ datos }: { datos: ReporteEstimaciones }) {
  const etapas = Object.keys(datos.promedios_etapa)
  const hayTabla = datos.disponible && datos.ordenes.length > 0

  return (
    <section className={TARJETA}>
      <TarjetaCabecera
        titulo="Cuándo termina cada orden"
        subtitulo="Fecha estimada, índice de riesgo y estado del plazo de cada orden abierta"
      />

      {!datos.disponible ? (
        <p className="mt-5 rounded-2xl bg-subtle px-5 py-4 text-base font-semibold text-foreground-2">
          No hay órdenes abiertas en el rango.
        </p>
      ) : (
        <>
          {/* Los promedios que alimentan la estimación, con su muestra. Van
              arriba y a la vista: una estimación cuyo origen no se puede ver
              es un número que nadie va a querer firmar frente al cliente. */}
          {!datos.hay_historial && (
            <div className="mt-[1.125rem] flex gap-2.5 rounded-[1.25rem] bg-warn-soft px-4 py-3.5">
              <Clock className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2} />
              <p className="text-base font-semibold leading-snug text-foreground">
                Todavía no hay órdenes cerradas con escaneos: las fechas son provisorias y usan el
                plazo de referencia de cada etapa. Se afinan solas a medida que la planta cierra órdenes.
              </p>
            </div>
          )}
          <div className="mb-2 mt-[1.125rem] grid grid-cols-1 gap-3 md:grid-cols-3">
            {etapas.map((e) => {
              const Icono = ICONO_ETAPA[e] ?? CalendarClock
              const n = datos.muestras_etapa[e] ?? 0
              return (
                <div key={e} className="flex items-center gap-3.5 rounded-[1.25rem] bg-subtle px-4 py-3.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-card text-lila">
                    <Icono className="size-5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <small className="block text-sm text-muted-foreground">{etiquetaEtapa(e)}</small>
                    <b className="block text-xl font-bold leading-tight tabular-nums text-foreground">
                      {datos.promedios_etapa[e]?.toLocaleString("es-AR")} {datos.promedios_etapa[e] === 1 ? "día" : "días"}
                    </b>
                    <small className="block text-sm tabular-nums text-muted-foreground">
                      {n} {n === 1 ? "medición" : "mediciones"}
                    </small>
                  </div>
                </div>
              )
            })}
          </div>

          {datos.ordenes.length === 0 && (
            <p className="mt-3 rounded-2xl bg-subtle px-5 py-4 text-base font-semibold text-foreground-2">
              No hay órdenes abiertas en el rango.
            </p>
          )}
        </>
      )}

      {hayTabla && (
        <div className="mt-2">
          <div className={`hidden h-10 items-center gap-3.5 border-b border-border px-1 text-sm font-semibold text-muted-foreground lg:grid ${COLS}`}>
            <span>Orden</span>
            <span>Cliente</span>
            <span>Dónde está</span>
            <span>Falta</span>
            <span>Comprometida</span>
            <span>Estimada</span>
            <span>Riesgo</span>
            <span>Plazo</span>
          </div>
          <ul>
            {datos.ordenes.map((o) => (
              <li
                key={o.id}
                className={`grid grid-cols-2 items-center gap-x-3.5 gap-y-3 border-b border-border px-1 py-4 last:border-0 lg:min-h-[4.375rem] lg:py-2.5 ${COLS}`}
              >
                <div className="col-span-2 flex items-center justify-between gap-3 lg:col-span-1 lg:block">
                  <span className="ot-code">{o.numero}</span>
                </div>
                <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                  <Avatar nombre={o.cliente_nombre ?? "—"} className="size-[2.375rem] text-[0.8125rem]" />
                  <b className="min-w-0 truncate text-base font-semibold text-foreground">{o.cliente_nombre ?? "—"}</b>
                </div>
                <Celda rotulo="Dónde está">
                  {o.etapa_actual ? (
                    <EtapaPildora clave={o.etapa_actual} />
                  ) : (
                    <span className="text-[0.9375rem] font-semibold text-foreground">
                      Sin empezar
                      {o.posicion_cola != null && (
                        <span className="block text-sm font-medium text-foreground-2">{o.posicion_cola}.ª en la fila</span>
                      )}
                    </span>
                  )}
                </Celda>
                <Celda rotulo="Falta">
                  <span className="text-[0.9375rem] text-foreground-2">
                    {o.etapas_faltantes.length === 0
                      ? "Nada: espera el cierre"
                      : o.etapas_faltantes.map(etiquetaEtapa).join(" · ")}
                  </span>
                </Celda>
                <Celda rotulo="Comprometida">
                  <span className="whitespace-nowrap text-[0.9375rem] text-foreground-2">
                    {o.fecha_comprometida ? fechaCorta(o.fecha_comprometida) : "—"}
                  </span>
                </Celda>
                <Celda rotulo="Estimada">
                  <span className="whitespace-nowrap text-[0.9375rem] font-semibold text-foreground">
                    {o.fecha_estimada ? fechaCorta(o.fecha_estimada) : "—"}
                  </span>
                  {o.estimacion_provisoria && (
                    <span
                      title={`Con el plazo de referencia de: ${o.etapas_provisorias.map(etiquetaEtapa).join(", ")}`}
                      className="block text-sm font-semibold text-warn"
                    >
                      Provisoria
                    </span>
                  )}
                </Celda>
                <Celda rotulo="Riesgo">
                  <span className="text-[1.0625rem] font-bold tabular-nums text-foreground">{porcentaje(o.indice_riesgo)}</span>
                </Celda>
                <Celda rotulo="Plazo">
                  <Plazo o={o} />
                </Celda>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
