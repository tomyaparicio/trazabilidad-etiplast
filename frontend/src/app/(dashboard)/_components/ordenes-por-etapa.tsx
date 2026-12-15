"use client"

/**
 * «Por etapa» de la columna de la derecha (maqueta «Inicio»): los cinco pasos
 * que recorre una orden, como cinco mosaicos con ícono, número y nombre.
 *
 *   1  Orden de trabajo   emitida o en producción sin ningún escaneo
 *   2  Extrusión                                  ← último pase escaneado
 *   3  Impresión                                  ← último pase escaneado
 *   4  Troquelado                                 ← último pase escaneado
 *   5  Finalizado         fuera de planta
 *
 * Los contadores salen de `paso.total` (`GET /api/produccion/tablero`, vía
 * `useTablero()`), no se calculan acá: el backend reparte cada orden no
 * cancelada en exactamente un paso.
 *
 * Cada mosaico se abre y muestra qué tiene adentro, igual que antes la tira
 * azul: «4 en impresión» no dice cuáles, en qué máquina ni desde cuándo. En la
 * columna angosta una lista no entra, así que el detalle va en un diálogo.
 * Las trabadas (pasaron por la etapa y nadie las escaneó en la siguiente) van
 * primero y marcadas con tres señales —barra, ícono y texto—, no sólo color.
 */
import {
  SIGUIENTE_DE, estaTrabada,
  type ClavePaso, type OrdenEnPaso, type PasoTablero, type TableroProduccion,
} from "@/lib/api/types"
import { desdeHace, fechaCorta } from "@/lib/fechas"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertTriangle, Check, ClipboardList, Droplet, Layers, Scissors } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { TIT, nf } from "./piezas"

/** Ícono de cada paso: los mismos que usa la pastilla de ubicación de Órdenes. */
export const ICONO_PASO: Record<ClavePaso, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  orden_trabajo: ClipboardList,
  extrusion: Layers,
  impresion: Droplet,
  troquelado: Scissors,
  finalizado: Check,
}

/** Rótulo corto del mosaico (maqueta): entra en una columna angosta. */
const ROTULO: Record<ClavePaso, string> = {
  orden_trabajo: "Orden",
  extrusion: "Extrusión",
  impresion: "Impresión",
  troquelado: "Troquelado",
  finalizado: "Finalizadas",
}

/** Qué decir cuando el paso está vacío, que es casi siempre al estrenarlo. */
const VACIO: Record<ClavePaso, string> = {
  orden_trabajo:
    "No hay ninguna orden esperando para arrancar. Acá caen las órdenes recién cargadas en Órdenes de Trabajo y también las que ya están en producción pero que todavía nadie escaneó en ninguna máquina.",
  extrusion:
    "Ninguna orden quedó en extrusión. Una orden aparece acá cuando el operario escanea el QR en la máquina, y se va cuando alguien la escanea en impresión.",
  impresion:
    "Ninguna orden quedó en impresión. Una orden aparece acá cuando el operario escanea el QR en la impresora, y se va cuando alguien la escanea en troquelado.",
  troquelado:
    "Ninguna orden quedó en troquelado. Una orden aparece acá cuando el operario escanea el QR en la máquina, y se va cuando le ponen estado «Completada».",
  finalizado:
    "Todavía no se cerró ninguna orden. Una orden cae acá cuando le ponen estado «Completada» en Órdenes de Trabajo.",
}

/** «3 trabajos», con el singular bien, que es lo que se lee en voz alta. */
const trabajos = (n: number) => (n === 1 ? "1 trabajo" : `${nf.format(n)} trabajos`)

/** Las trabadas primero: son lo único accionable del paso. El resto, como lo manda el backend. */
function trabadasPrimero(paso: PasoTablero): OrdenEnPaso[] {
  const trabadas = paso.ordenes.filter((o) => estaTrabada(paso.clave, o.en_maquina))
  if (trabadas.length === 0 || trabadas.length === paso.ordenes.length) return paso.ordenes
  return [...trabadas, ...paso.ordenes.filter((o) => !estaTrabada(paso.clave, o.en_maquina))]
}

export function OrdenesPorEtapa({ datos }: { datos: TableroProduccion | null }) {
  const [abierta, setAbierta] = useState<ClavePaso | null>(null)
  const pasos = datos?.pasos ?? []
  const pasoAbierto = pasos.find((p) => p.clave === abierta) ?? null
  const canceladas = datos?.resumen?.canceladas ?? 0

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className={`${TIT} text-lg`}>Por etapa</h2>
        <Link href="/ordenes" className="inline-flex min-h-11 items-center text-[0.9375rem] font-semibold text-lila hover:underline xl:min-h-0">
          Ver órdenes
        </Link>
      </div>

      {/* Siempre los cinco, incluso vacíos: si uno desapareciera el recorrido
          dejaría de leerse de corrido. Mientras no hay dato, «—» y no cero. */}
      <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
        {(datos ? pasos : PASOS_VACIOS).map((p) => {
          const Icono = ICONO_PASO[p.clave]
          return (
            <li key={p.clave} className="min-w-0">
              <button
                type="button"
                disabled={!datos}
                onClick={() => setAbierta(p.clave)}
                aria-label={datos ? `Paso ${p.numero}, ${p.titulo}: ${trabajos(p.total)}. Ver cuáles.` : `Paso ${p.numero}, ${p.titulo}`}
                className="flex w-full min-w-0 flex-col items-center gap-1 rounded-[1.125rem] bg-subtle px-0.5 py-2.5 transition-colors hover:bg-lila-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-subtle"
              >
                <span aria-hidden className="grid size-9 place-items-center rounded-full bg-card text-lila xl:size-8">
                  <Icono className="size-5" strokeWidth={2.2} />
                </span>
                <b className="font-display text-2xl font-bold leading-[1.1] tabular-nums xl:text-[1.375rem]">
                  {datos ? nf.format(p.total) : "—"}
                </b>
                <small className="max-w-full truncate text-sm font-semibold text-muted-foreground xl:text-[0.8125rem]">
                  {ROTULO[p.clave]}
                </small>
              </button>
            </li>
          )
        })}
      </ul>

      {/* Las canceladas no caen en ningún paso; si no se dicen, la suma de los
          cinco no cierra contra el total de órdenes y parece que falta trabajo. */}
      {canceladas > 0 && (
        <p className="text-sm font-semibold text-muted-foreground">
          {canceladas === 1
            ? "Además hay 1 orden cancelada, que no entra en ningún paso."
            : `Además hay ${nf.format(canceladas)} órdenes canceladas, que no entran en ningún paso.`}
        </p>
      )}

      <Dialog open={pasoAbierto !== null} onOpenChange={(o) => { if (!o) setAbierta(null) }}>
        <DialogContent className="sm:max-w-2xl">
          {pasoAbierto && <DetallePaso paso={pasoAbierto} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Los cinco pasos sin datos, para el primer render: deja la altura puesta. */
const PASOS_VACIOS: PasoTablero[] = [
  { clave: "orden_trabajo", numero: 1, titulo: "Orden de trabajo", total: 0, ordenes: [] },
  { clave: "extrusion",     numero: 2, titulo: "Extrusión",        total: 0, ordenes: [] },
  { clave: "impresion",     numero: 3, titulo: "Impresión",        total: 0, ordenes: [] },
  { clave: "troquelado",    numero: 4, titulo: "Troquelado",       total: 0, ordenes: [] },
  { clave: "finalizado",    numero: 5, titulo: "Finalizado",       total: 0, ordenes: [] },
]

/** El contenido de un paso abierto. */
function DetallePaso({ paso }: { paso: PasoTablero }) {
  const items = trabadasPrimero(paso)
  const trabadas = items.filter((o) => estaTrabada(paso.clave, o.en_maquina)).length
  const Icono = ICONO_PASO[paso.clave]
  // Misma redacción que `/planificacion`: el backend manda las 20 más recientes.
  const nota = items.length < paso.total ? `Se ven las ${nf.format(items.length)} más recientes.` : null

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-3">
          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-lila">
            <Icono className="size-5" strokeWidth={2.2} />
          </span>
          Paso {paso.numero} · {paso.titulo}
        </DialogTitle>
        <DialogDescription>
          {trabajos(paso.total)}{nota && <> · {nota}</>}
        </DialogDescription>
      </DialogHeader>

      {trabadas > 0 && (
        <p className="flex items-start gap-2 rounded-2xl border-l-[6px] border-l-warn bg-warn-soft px-4 py-3 text-base font-bold text-warn">
          <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            {trabadas === 1
              ? "Hay 1 orden que terminó este paso y nadie la escaneó en el siguiente."
              : `Hay ${nf.format(trabadas)} órdenes que terminaron este paso y nadie las escaneó en el siguiente.`}{" "}
            Están en la planta, pero en ninguna máquina.
          </span>
        </p>
      )}

      {items.length === 0 ? (
        <p className="text-base font-semibold text-foreground-2">{VACIO[paso.clave]}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((o) => (
            <li key={o.id}>
              <Renglon clave={paso.clave} orden={o} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Una orden dentro de un paso abierto. La trabada: barra gruesa + ícono + texto. */
function Renglon({ clave, orden }: { clave: ClavePaso; orden: OrdenEnPaso }) {
  const trabada = estaTrabada(clave, orden.en_maquina)
  const siguiente = SIGUIENTE_DE[clave]
  return (
    <Link
      href={`/ordenes?buscar=${orden.numero}`}
      className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-2xl py-3 pr-4 transition-colors hover:brightness-95 ${
        trabada ? "border-l-[5px] border-l-warn bg-warn-soft pl-3" : "bg-subtle pl-4"
      }`}
    >
      <span className="ot-code min-w-[5.5rem]">{orden.numero}</span>
      <span className="min-w-0 flex-1 text-base font-bold text-foreground">{orden.producto ?? "Sin producto cargado"}</span>
      <span className="text-sm font-semibold text-foreground-2">{orden.cliente ?? "Sin cliente"}</span>
      {trabada && siguiente && (
        <span className="flex items-center gap-1.5 text-sm font-bold text-warn">
          <AlertTriangle aria-hidden className="size-4 shrink-0" />
          Esperando {siguiente}
        </span>
      )}
      <span className="flex flex-wrap gap-x-3 text-sm font-semibold text-muted-foreground">
        {orden.maquina && <span>{orden.maquina}</span>}
        {orden.operario && <span>{orden.operario}</span>}
        {/* En el paso 5 la fecha de cierre; en los otros, hace cuánto. */}
        {orden.desde && (
          <span>
            {clave === "finalizado" ? fechaCorta(orden.desde) : trabada ? `trabada ${desdeHace(orden.desde)}` : desdeHace(orden.desde)}
          </span>
        )}
      </span>
    </Link>
  )
}
