"use client"

import { useEffect, useState } from "react"
import { AlertCircle, Check, Info, ListChecks, Loader2, TriangleAlert } from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api/client"
import type {
  DestinoVolver, EtapaEscaneable, EtapaProduccion, OrdenTrabajo,
} from "@/lib/api/types"
import type { Maquina } from "@/types/database"
import { fechaCorta } from "@/lib/fechas"
import { refrescarTablero } from "@/lib/use-tablero"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

/** Cualquiera de los cinco lugares donde puede estar una orden. */
export type PasoElegible = DestinoVolver | "finalizado"

/** El orden de la planta. «Dejarla en X» borra lo que está DESPUÉS de X acá. */
const ORDEN: PasoElegible[] = ["sin_arrancar", "extrusion", "impresion", "troquelado", "finalizado"]
const PLANTA: EtapaProduccion[] = ["extrusion", "impresion", "troquelado"]

const NOMBRE: Record<PasoElegible, string> = {
  sin_arrancar: "Sin arrancar",
  extrusion: "Extrusión",
  impresion: "Impresión",
  troquelado: "Troquelado",
  finalizado: "Finalizado",
}

const fechaDe = (o: OrdenTrabajo, e: EtapaProduccion) =>
  e === "extrusion" ? o.fecha_extrusion : e === "impresion" ? o.fecha_impresion : o.fecha_troquelado
const operadorDe = (o: OrdenTrabajo, e: EtapaProduccion) =>
  e === "extrusion" ? o.operador_extrusion : e === "impresion" ? o.operador_impresion : o.operador_troquelado

/** «Extrusión, Impresión y Troquelado». */
const enLista = (pasos: PasoElegible[]) =>
  pasos.map((p) => NOMBRE[p]).join(", ").replace(/, ([^,]*)$/, " y $1")

/**
 * Los pasos que la orden YA hizo, en orden de planta.
 *
 * Mismo criterio que el backend: una etapa está hecha si tiene su fecha (el
 * escaneo siempre la escribe, y las órdenes viejas cargadas a mano también la
 * tienen); el cierre, si la orden está completada.
 */
export function pasosHechos(orden: OrdenTrabajo): EtapaEscaneable[] {
  const hechos: EtapaEscaneable[] = PLANTA.filter((e) => !!fechaDe(orden, e))
  if (orden.estado === "completada" || orden.fecha_cierre) hechos.push("finalizado")
  return hechos
}

/** Dónde está la orden ahora: el último paso hecho, o «sin arrancar». */
export function pasoActual(orden: OrdenTrabajo): PasoElegible {
  const hechos = pasosHechos(orden)
  return hechos[hechos.length - 1] ?? "sin_arrancar"
}

/**
 * A qué pasos se puede llevar para ATRÁS, del más cercano al más viejo: todos
 * los que están antes del actual, también los que quedaron sin cargar porque
 * la orden se salteó (escanearon Troquelado sin pasar por Extrusión, por
 * ejemplo). Vacío si la orden está cancelada o todavía no arrancó.
 */
export function destinosVolver(orden: OrdenTrabajo): DestinoVolver[] {
  if (orden.estado === "cancelada") return []
  return (ORDEN.slice(0, ORDEN.indexOf(pasoActual(orden))) as DestinoVolver[]).reverse()
}

/**
 * A qué pasos se puede llevar para ADELANTE: los que vienen después del
 * actual. Es lo mismo que escanearlos (mismo endpoint, mismas reglas). Vacío
 * si la orden ya está cerrada o cancelada. «Finalizado» sólo si `puedeCerrar`:
 * cerrar un pedido es de los administradores.
 */
export function destinosAdelante(orden: OrdenTrabajo, puedeCerrar: boolean): EtapaEscaneable[] {
  if (orden.estado === "cancelada" || orden.estado === "completada" || orden.fecha_cierre) return []
  return (ORDEN.slice(ORDEN.indexOf(pasoActual(orden)) + 1) as EtapaEscaneable[])
    .filter((p) => puedeCerrar || p !== "finalizado")
}

interface Props {
  orden: OrdenTrabajo
  /** El paso que se tocó para abrir el diálogo: arranca marcado ése. */
  inicial?: PasoElegible
  /**
   * Ofrecer también los pasos que vienen (marcarlos como si se escanearan).
   * La ficha sí; el escaneo no, porque ahí avanzar ya es la pantalla misma.
   */
  conAdelante?: boolean
  /** Si quien mira puede cerrar la orden: sin eso no se ofrece «Finalizado». */
  puedeCerrar?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * La orden cambió en el servidor: recargala. `paso` es dónde quedó;
   * `advertencia`, lo que avisó el backend al cerrarla (si avisó algo).
   */
  onHecho: (paso: PasoElegible, advertencia?: string | null) => void
}

/**
 * «Elegir el paso de la orden»: se elige en qué paso tiene que quedar.
 *
 * - Para ATRÁS: se borra lo cargado después. Si el paso elegido había quedado
 *   sin cargar (la orden se lo salteó), además se marca hoy, igual que un
 *   escaneo: primero se vuelve al último paso hecho antes de él y después se
 *   escanea.
 * - Para ADELANTE (sólo con `conAdelante`): se marca ese paso hoy, a nombre de
 *   quien lo hace, igual que si lo escaneara. Los pasos del medio no se
 *   inventan: quedan sin cargar.
 *
 * El error se muestra ADENTRO del diálogo y no con un toast: la pantalla del
 * escaneo vive fuera del panel y no tiene dónde mostrar toasts.
 */
export function VolverPasoDialog({ orden, inicial, conAdelante = false, puedeCerrar = false, open, onOpenChange, onHecho }: Props) {
  const atras = destinosVolver(orden)
  const adelante = conAdelante ? destinosAdelante(orden, puedeCerrar) : []
  const elegibles: PasoElegible[] = [...atras, ...adelante]
  const hechos = pasosHechos(orden)
  const ahora = pasoActual(orden)

  const [destino, setDestino] = useState<PasoElegible | null>(null)
  const [motivo, setMotivo] = useState("")
  const [maquinaId, setMaquinaId] = useState<number | null>(null)
  const [maquinas, setMaquinas] = useState<Maquina[] | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Arranca marcado el paso que se tocó. Sin eso, en la ficha (que ofrece todo)
  // no se marca ninguno: hay que elegir. En el escaneo, el inmediatamente
  // anterior, que es lo que se busca casi siempre («toqué uno de más»).
  // Se eligió tocando el paso en la ficha: el diálogo sólo confirma, no vuelve
  // a mostrar la lista de pasos.
  const fijo = conAdelante && !!inicial && elegibles.includes(inicial)
  const elegido = destino && elegibles.includes(destino) ? destino
    : inicial && elegibles.includes(inicial) ? inicial
    : conAdelante ? null : atras[0] ?? null
  const avanza = elegido !== null && (adelante as PasoElegible[]).includes(elegido)
  // Para atrás a un paso que nunca se cargó: hay que marcarlo después de volver.
  const sinCargar = (p: PasoElegible) =>
    p !== "sin_arrancar" && p !== "finalizado" && !hechos.includes(p)
  const marca = elegido !== null && (avanza || sinCargar(elegido))
  const seBorran = elegido && !avanza ? hechos.filter((h) => ORDEN.indexOf(h) > ORDEN.indexOf(elegido)) : []
  // Lo que queda en el medio sin cargar cuando se adelanta salteando pasos.
  const salteados = avanza && elegido
    ? ORDEN.slice(ORDEN.indexOf(ahora) + 1, ORDEN.indexOf(elegido)).filter((p) => p !== "finalizado")
    : []
  const pideMaquina = marca && elegido === "impresion"

  // Las impresoras se piden sólo cuando hacen falta: el escaneo exige elegir
  // en cuál se imprime.
  useEffect(() => {
    if (!open || !pideMaquina || maquinas !== null) return
    api.maquinas.list()
      .then((ms) => setMaquinas(ms.filter((m) => m.activa && (m.tipo ?? "").toLowerCase() === "impresion")))
      .catch(() => setMaquinas([]))
  }, [open, pideMaquina, maquinas])

  const limpiar = () => {
    setDestino(null)
    setMotivo("")
    setMaquinaId(null)
    setError(null)
  }

  const cerrar = (abierto: boolean) => {
    if (guardando) return
    if (!abierto) limpiar()
    onOpenChange(abierto)
  }

  const escanear = (paso: EtapaEscaneable) =>
    api.ordenes.escanearEtapa(orden.id, {
      etapa: paso,
      ...(paso === "impresion" && maquinaId !== null ? { maquina_id: maquinaId } : {}),
    })

  const confirmar = async () => {
    if (!elegido || guardando || (pideMaquina && maquinaId === null)) return
    setGuardando(true)
    setError(null)
    // Si se vuelve y después falla el escaneo, la orden ya cambió: hay que
    // decir dónde quedó de verdad.
    let quedoEn: PasoElegible | null = null
    try {
      let advertencia: string | null = null
      if (avanza) {
        advertencia = (await escanear(elegido as EtapaEscaneable)).advertencia ?? null
      } else if (sinCargar(elegido)) {
        // El último paso hecho antes del elegido (o «sin arrancar»), y desde ahí se marca.
        const antes = ORDEN.slice(0, ORDEN.indexOf(elegido))
        const base = [...antes].reverse().find((p) => p === "sin_arrancar" || hechos.includes(p)) as DestinoVolver
        await api.ordenes.volverEtapa(orden.id, { etapa: base, motivo: motivo.trim() || null })
        quedoEn = base
        await escanear(elegido as EtapaEscaneable)
      } else {
        await api.ordenes.volverEtapa(orden.id, { etapa: elegido as DestinoVolver, motivo: motivo.trim() || null })
      }
      // Este navegador también tiene que ver la orden en su lugar nuevo.
      refrescarTablero()
      setGuardando(false)
      limpiar()
      onOpenChange(false)
      onHecho(elegido, advertencia)
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : "No se pudo cambiar el paso de la orden"
      if (quedoEn) {
        refrescarTablero()
        onHecho(quedoEn)
        setError(`La orden quedó en ${NOMBRE[quedoEn]}, pero no se pudo marcar ${NOMBRE[elegido]}: ${msg}`)
      } else {
        setError(msg)
      }
      setGuardando(false)
    }
  }

  // Lo que se ve debajo de cada paso: cuándo y quién lo hizo, o qué pasa si se elige.
  const detalle = (p: PasoElegible): string => {
    if (p === ahora) return "Ahora está acá"
    if (p === "sin_arrancar") return "Como si todavía no hubiera entrado a la planta"
    if (p === "finalizado") return hechos.includes("finalizado") ? fechaCorta(orden.fecha_cierre) : "Se cierra la orden"
    const fecha = fechaDe(orden, p)
    if (fecha) return [fechaCorta(fecha), operadorDe(orden, p)].filter(Boolean).join(" · ")
    return ORDEN.indexOf(p) < ORDEN.indexOf(ahora) ? "Quedó sin cargar" : "Todavía no"
  }

  const textoBoton = elegido === "sin_arrancar" ? "Dejarla sin arrancar"
    : elegido === "finalizado" ? "Dejarla finalizada"
    : elegido ? `Dejarla en ${NOMBRE[elegido]}`
    : "Elegí un paso"

  return (
    <Dialog open={open} onOpenChange={cerrar}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-1.5rem)] max-w-md flex-col rounded-3xl"
        onEscapeKeyDown={(e) => { if (guardando) e.preventDefault() }}
      >
        <DialogHeader className="shrink-0 pr-0">
          <div className="flex items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <ListChecks className="size-[1.375rem]" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <DialogTitle>{fijo ? "Cambiar proceso" : "Elegir el paso de la orden"}</DialogTitle>
              <DialogDescription className="mt-1.5 text-base">
                {fijo && elegido ? (
                  <>
                    La orden <b className="font-mono">{orden.numero}</b> pasa de{" "}
                    <b className="text-foreground">{NOMBRE[ahora]}</b> a <b className="text-foreground">{NOMBRE[elegido]}</b>.
                  </>
                ) : (
                  <>¿En qué paso tiene que quedar la orden <b className="font-mono">{orden.numero}</b>?</>
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
          {/* Los cinco pasos en el orden de la planta: el actual marcado y
              quieto, los demás se eligen. */}
          {!fijo && (
          <div role="radiogroup" aria-label="Paso donde queda la orden" className="flex flex-col gap-2">
            {ORDEN.filter((p) => p === ahora || elegibles.includes(p)).map((p) => {
              const actual = p === ahora
              const activo = p === elegido
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  disabled={guardando || actual}
                  onClick={() => { setDestino(p); setError(null) }}
                  className={`flex min-h-[3.75rem] items-center gap-3.5 rounded-2xl px-4 py-2.5 text-left transition ${
                    activo ? "bg-primary/10 ring-2 ring-inset ring-primary"
                    : actual ? "cursor-default outline-2 -outline-offset-2 outline-dashed outline-border"
                    : "bg-subtle ring-1 ring-inset ring-border hover:bg-muted"
                  }`}
                >
                  <span className={`grid size-7 shrink-0 place-items-center rounded-full ${
                    activo ? "bg-primary text-primary-foreground"
                    : actual ? "bg-gold/90" : "bg-card ring-1 ring-inset ring-border"
                  }`}>
                    {activo && <Check className="size-4" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <b className="block text-lg font-bold leading-tight text-foreground">{NOMBRE[p]}</b>
                    <small className={`block text-[0.9375rem] font-medium ${actual ? "text-foreground" : "text-foreground-2"}`}>
                      {detalle(p)}
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
          )}

          {pideMaquina && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-base font-semibold text-foreground">¿En qué impresora?</legend>
              {maquinas === null ? (
                <div className="flex flex-wrap gap-2">
                  <AvisoCargando>Buscando las impresoras…</AvisoCargando>
                  {["w-28", "w-28", "w-24"].map((ancho, i) => <Skeleton key={i} className={`h-11 ${ancho} rounded-full`} />)}
                </div>
              ) : maquinas.length === 0 ? (
                <p className="text-base text-foreground-2">No hay impresoras activas cargadas.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {maquinas.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={maquinaId === m.id}
                      disabled={guardando}
                      onClick={() => { setMaquinaId(m.id); setError(null) }}
                      className={`inline-flex min-h-11 items-center rounded-full px-4 text-base font-semibold transition ${
                        maquinaId === m.id
                          ? "bg-primary text-primary-foreground"
                          : "bg-subtle text-foreground ring-1 ring-inset ring-border hover:bg-muted"
                      }`}
                    >
                      {m.nombre}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
          )}

          {seBorran.length > 0 && (
            <div className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3.5 text-base text-foreground">
              <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2.2} />
              <p>
                Se borra lo cargado en <b>{enLista(seBorran)}</b>
                {seBorran.includes("finalizado") && <> y la orden vuelve a quedar abierta</>}.
                {orden.verificado_en && <> También se borra la verificación del responsable.</>}
              </p>
            </div>
          )}

          {marca && elegido && (
            <div className="flex gap-3 rounded-2xl bg-subtle px-4 py-3.5 text-base text-foreground">
              <Info className="mt-0.5 size-5 shrink-0 text-primary" strokeWidth={2.2} />
              <p>
                {elegido === "finalizado"
                  ? <>La orden se cierra y sale de la planta.</>
                  : <>Queda marcado <b>{NOMBRE[elegido]}</b> hoy, a tu nombre, igual que si se escaneara.</>}
                {salteados.length > 0 && <> <b>{enLista(salteados)}</b> {salteados.length > 1 ? "quedan" : "queda"} sin cargar.</>}
              </p>
            </div>
          )}

          {elegido && !avanza && (
            <label className="flex flex-col gap-1.5">
              <span className="text-base font-semibold text-foreground">¿Qué pasó? (opcional)</span>
              <Input
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                maxLength={300}
                disabled={guardando}
                placeholder="Ej.: toqué Troquelado sin querer"
              />
            </label>
          )}

          {error && (
            <p role="alert" className="flex gap-2.5 rounded-2xl bg-bad-soft px-4 py-3 text-base font-semibold text-bad">
              <AlertCircle className="mt-0.5 size-5 shrink-0" strokeWidth={2.2} />
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="mt-2 shrink-0">
          <Button variant="secondary" className="w-full sm:w-auto" onClick={() => cerrar(false)} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            variant={seBorran.length > 0 ? "destructive" : "default"}
            className="w-full sm:w-auto"
            onClick={confirmar}
            disabled={!elegido || guardando || (pideMaquina && maquinaId === null)}
          >
            {guardando && <Loader2 className="size-5 animate-spin" />}
            {textoBoton}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
