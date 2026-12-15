"use client"

/**
 * Qué hay en la planta ahora, en la columna de la derecha (maqueta «Inicio»):
 *
 *  - «Impresoras»: cada impresora con la orden que tiene cargada, quién la
 *    escaneó y hace cuánto; las libres, con «Libre».
 *  - «Esperan …»: las órdenes trabadas — pasaron por una etapa y nadie las
 *    escaneó en la siguiente, así que están en la planta pero en ninguna
 *    máquina. Es lo único accionable de la pantalla, por eso va primero.
 *  - «En máquina ahora»: las que tienen el pase abierto en extrusión,
 *    impresión o troquelado (las de impresión que ya se ven en la grilla de
 *    impresoras no se repiten).
 *
 * Todo sale de `useTablero()` (`GET /api/produccion/tablero`): `maquinas` para
 * las impresoras y `pasos` para el resto, que reparte cada orden en exactamente
 * un paso y no se come las trabadas. Cada paso trae como mucho las 20 órdenes
 * más recientes; si alguno vino recortado se avisa abajo.
 */
import {
  PASOS_DE_PLANTA, SIGUIENTE_DE, TITULO_PASO, estaTrabada,
  type ClavePaso, type MaquinaTablero, type OrdenEnPaso, type TableroProduccion,
} from "@/lib/api/types"
import { desdeHaceCorto } from "@/lib/fechas"
import { nombreMaquina } from "@/lib/recorrido-ordenes"
import { Badge } from "@/components/ui/badge"
import { AlertTriangle, ArrowUpRight } from "lucide-react"
import Link from "next/link"
import { BotonFant, SUP, TIT, iniciales, nf, nombreCorto } from "./piezas"
import { ICONO_PASO } from "./ordenes-por-etapa"

/** «hace 3 h», «hace 1 día», «recién». */
export function hace(iso: string | null): string {
  const c = desdeHaceCorto(iso)
  if (!c) return ""
  return c === "recién" ? c : `hace ${c}`
}

/** «Impresión lista», «Troquelado listo»: el paso que la orden ya terminó. */
const LISTA: Partial<Record<ClavePaso, string>> = {
  extrusion: "Extrusión lista",
  impresion: "Impresión lista",
  troquelado: "Troquelado listo",
}

type Fila = { orden: OrdenEnPaso; clave: ClavePaso }

const msDe = (iso: string | null) => {
  const t = iso ? new Date(iso).getTime() : NaN
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}

// ── Impresoras ──────────────────────────────────────────────────────────────

export function Impresoras({ datos }: { datos: TableroProduccion | null }) {
  // Las ocupadas primero, como en la maqueta; dentro de cada grupo, el orden del backend.
  const maquinas = [...(datos?.maquinas ?? [])].sort((a, b) => Number(b.orden !== null) - Number(a.orden !== null))
  const ocupadas = maquinas.filter((m) => m.orden).length
  const libres = maquinas.length - ocupadas

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <h2 className={TIT}>
          Impresoras
          <span className={SUP}>
            {datos
              ? maquinas.length === 0
                ? "Sin impresoras cargadas"
                : `${nf.format(ocupadas)} imprimiendo, ${nf.format(libres)} ${libres === 1 ? "libre" : "libres"}`
              : "Leyendo el tablero…"}
          </span>
        </h2>
        <BotonFant href="/planificacion">
          Tablero <ArrowUpRight aria-hidden className="size-[1.125rem]" strokeWidth={2.4} />
        </BotonFant>
      </div>

      {datos && maquinas.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5">
          {maquinas.map((m) => <Impresora key={m.id} maquina={m} />)}
        </div>
      )}
    </div>
  )
}

function Impresora({ maquina }: { maquina: MaquinaTablero }) {
  const o = maquina.orden
  if (!o) {
    return (
      <div className="flex min-h-[5.25rem] min-w-0 flex-col justify-between gap-1.5 rounded-[1.25rem] p-3 ring-[1.5px] ring-inset ring-border">
        <div className="flex items-center justify-between gap-1.5">
          <b className="truncate text-base font-bold">{maquina.nombre}</b>
          <Badge variant="ok" className="h-[1.625rem] px-2.5 text-[0.8125rem]">Libre</Badge>
        </div>
        <span className="text-sm text-muted-foreground">Sin orden cargada</span>
      </div>
    )
  }
  const quien = nombreCorto(o.operario)
  return (
    <Link
      href={`/ordenes?buscar=${o.numero}`}
      className="flex min-w-0 flex-col gap-1 rounded-[1.25rem] bg-subtle p-3 transition-colors hover:bg-lila-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center justify-between gap-1.5">
        <b className="truncate text-base font-bold">{maquina.nombre}</b>
        {/* Punto «imprimiendo»: azul de marca en claro, amarillo en oscuro. */}
        <span
          role="img"
          aria-label="Imprimiendo"
          className="size-2.5 shrink-0 rounded-full bg-primary ring-4 ring-info-soft dark:bg-gold dark:ring-gold/25"
        />
      </div>
      <span className="mt-0.5 font-mono text-xl font-medium leading-tight text-lila">{o.numero}</span>
      <span className="truncate text-[0.9375rem] font-semibold">{o.producto ?? "Sin producto cargado"}</span>
      <span className="mt-0.5 flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground-2">
        {quien && (
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-lila-soft text-xs font-bold text-lila">
            {iniciales(o.operario)}
          </span>
        )}
        <span className="truncate">{quien ?? "Sin operario"}</span>
        <small className="ml-auto shrink-0 text-[0.8125rem] font-medium text-muted-foreground">{hace(o.desde)}</small>
      </span>
    </Link>
  )
}

// ── Esperan la etapa siguiente ──────────────────────────────────────────────

export function EsperanEtapa({ datos }: { datos: TableroProduccion | null }) {
  if (!datos) return null
  const filas: Fila[] = datos.pasos
    .filter((p) => PASOS_DE_PLANTA.includes(p.clave))
    .flatMap((p) => p.ordenes.filter((o) => estaTrabada(p.clave, o.en_maquina)).map((orden) => ({ orden, clave: p.clave })))
    // La que hace más que espera, arriba: es la que hay que ir a buscar.
    .sort((a, b) => msDe(a.orden.desde) - msDe(b.orden.desde))

  // «Esperan troquelado» si todas esperan lo mismo; si no, genérico.
  const siguientes = new Set(filas.map((f) => SIGUIENTE_DE[f.clave]))
  const titulo = siguientes.size === 1 ? `Esperan ${[...siguientes][0]}` : "Esperan la etapa siguiente"

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className={`${TIT} text-lg`}>{titulo}</h2>
        {filas.length > 0 && <Badge variant="warn">{nf.format(filas.length)} esperando</Badge>}
      </div>
      {filas.length === 0 ? (
        <p className="rounded-[1.125rem] bg-subtle px-3.5 py-3 text-[0.9375rem] font-semibold text-muted-foreground">
          Ninguna orden quedó esperando entre dos máquinas.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filas.map(({ orden, clave }) => (
            <li key={`${clave}-${orden.id}`}>
              <Link
                href={`/ordenes?buscar=${orden.numero}`}
                className="flex items-center gap-3 rounded-[1.125rem] bg-subtle p-[0.625rem_0.75rem] transition-colors hover:brightness-95"
              >
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-warn-soft text-warn xl:size-9">
                  <AlertTriangle className="size-5" strokeWidth={2.2} />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-base font-bold">{orden.producto ?? "Sin producto cargado"}</b>
                  <small className="block truncate text-sm text-muted-foreground">
                    <span className="font-mono font-medium">{orden.numero}</span> · {orden.cliente ?? "Sin cliente"}
                  </small>
                </span>
                <span className="shrink-0 text-right text-[0.9375rem] font-semibold">
                  {LISTA[clave]}
                  <small className="block text-[0.8125rem] font-medium text-muted-foreground">{hace(orden.desde)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── En máquina ahora ────────────────────────────────────────────────────────

export function EnMaquinaAhora({ datos }: { datos: TableroProduccion | null }) {
  if (!datos) return null
  const enImpresoras = new Set(datos.maquinas.map((m) => m.orden?.id).filter((id): id is number => id != null))
  const pasosPlanta = datos.pasos.filter((p) => PASOS_DE_PLANTA.includes(p.clave))
  const filas: Fila[] = pasosPlanta.flatMap((p) =>
    p.ordenes
      .filter((o) => o.en_maquina && !(p.clave === "impresion" && enImpresoras.has(o.id)))
      .map((orden) => ({ orden, clave: p.clave })),
  )
  const recortado = pasosPlanta.some((p) => p.ordenes.length < p.total)

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className={`${TIT} text-lg`}>En máquina ahora</h2>
        <Link href="/planificacion" className="inline-flex min-h-11 items-center text-[0.9375rem] font-semibold text-lila hover:underline xl:min-h-0">
          Ver tablero
        </Link>
      </div>
      {filas.length === 0 ? (
        <p className="rounded-[1.125rem] bg-subtle px-3.5 py-3 text-[0.9375rem] font-semibold text-muted-foreground">
          {enImpresoras.size > 0
            ? "Fuera de las impresoras, no hay ninguna orden en una máquina."
            : "No hay ninguna orden en una máquina ahora."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filas.map(({ orden, clave }) => {
            const Icono = ICONO_PASO[clave]
            return (
              <li key={`${clave}-${orden.id}`}>
                <Link
                  href={`/ordenes?buscar=${orden.numero}`}
                  className="flex items-center gap-3 rounded-[1.125rem] bg-subtle p-[0.625rem_0.75rem] transition-colors hover:brightness-95"
                >
                  <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-lila xl:size-9">
                    <Icono className="size-5" strokeWidth={2.2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    {/* En extrusión y troquelado las máquinas son intercambiables
                        y el escaneo no guarda cuál: ahí va el nombre de la etapa. */}
                    <b className="block truncate text-base font-bold">{nombreMaquina(orden.maquina) ?? TITULO_PASO[clave]}</b>
                    <small className="block truncate text-sm text-muted-foreground">
                      <span className="font-mono font-medium">{orden.numero}</span> · {orden.producto ?? "Sin producto cargado"}
                    </small>
                  </span>
                  <span className="shrink-0 text-right text-[0.9375rem] font-semibold">
                    {nombreCorto(orden.operario) ?? "Sin operario"}
                    <small className="block text-[0.8125rem] font-medium text-muted-foreground">{hace(orden.desde)}</small>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {recortado && (
        <p className="text-sm font-semibold text-muted-foreground">
          De cada etapa llegan como mucho las 20 órdenes más recientes: puede faltar alguna más vieja.
        </p>
      )}
    </div>
  )
}
