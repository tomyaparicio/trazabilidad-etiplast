"use client"

import { useState } from "react"
import { AlertCircle, Check, Loader2, TriangleAlert, Undo2 } from "lucide-react"
import { api } from "@/lib/api/client"
import type {
  DestinoVolver, EtapaEscaneable, EtapaProduccion, OrdenTrabajo, VolverEtapaResponse,
} from "@/lib/api/types"
import { fechaCorta } from "@/lib/fechas"
import { refrescarTablero } from "@/lib/use-tablero"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

/** El orden de la planta. «Volver a X» borra todo lo que está DESPUÉS de X acá. */
const ORDEN: (DestinoVolver | "finalizado")[] = ["sin_arrancar", "extrusion", "impresion", "troquelado", "finalizado"]
const PLANTA: EtapaProduccion[] = ["extrusion", "impresion", "troquelado"]

const NOMBRE: Record<DestinoVolver | "finalizado", string> = {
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

/**
 * A qué pasos se puede volver, del más reciente al más viejo: cada etapa hecha
 * ANTES de la última, y «sin arrancar» si hay algo hecho. Vacío si no hay nada
 * que deshacer o la orden está cancelada (el backend la rechaza).
 */
export function destinosVolver(orden: OrdenTrabajo): DestinoVolver[] {
  if (orden.estado === "cancelada") return []
  const hechos = pasosHechos(orden)
  if (hechos.length === 0) return []
  const anteriores = hechos.slice(0, -1).filter((e): e is EtapaProduccion => e !== "finalizado")
  return [...anteriores.reverse(), "sin_arrancar"]
}

interface Props {
  orden: OrdenTrabajo
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Ya se aplicó en el servidor: recargá la orden. */
  onHecho: (r: VolverEtapaResponse) => void
}

/**
 * «Volver a un paso anterior»: para cuando el operario tocó un paso de más y
 * hay que deshacerlo. Elige dónde tiene que quedar la orden y se borra lo
 * cargado después.
 *
 * El error se muestra ADENTRO del diálogo y no con un toast: la pantalla del
 * escaneo vive fuera del panel y no tiene dónde mostrar toasts.
 */
export function VolverPasoDialog({ orden, open, onOpenChange, onHecho }: Props) {
  const destinos = destinosVolver(orden)
  const hechos = pasosHechos(orden)

  const [destino, setDestino] = useState<DestinoVolver | null>(null)
  const [motivo, setMotivo] = useState("")
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Arranca marcado el paso inmediatamente anterior: es lo que se busca casi
  // siempre («toqué uno de más»). El botón dice igual a dónde vuelve.
  const elegido = destino && destinos.includes(destino) ? destino : destinos[0] ?? null
  const seBorran = elegido ? hechos.filter((h) => ORDEN.indexOf(h) > ORDEN.indexOf(elegido)) : []

  const cerrar = (abierto: boolean) => {
    if (guardando) return
    if (!abierto) {
      setDestino(null)
      setMotivo("")
      setError(null)
    }
    onOpenChange(abierto)
  }

  const confirmar = async () => {
    if (!elegido || guardando) return
    setGuardando(true)
    setError(null)
    try {
      const r = await api.ordenes.volverEtapa(orden.id, { etapa: elegido, motivo: motivo.trim() || null })
      // Este navegador también tiene que ver la orden en su lugar nuevo.
      refrescarTablero()
      setGuardando(false)
      setDestino(null)
      setMotivo("")
      onOpenChange(false)
      onHecho(r)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "No se pudo volver al paso anterior")
      setGuardando(false)
    }
  }

  // Lo que se ve debajo de cada opción: cuándo y quién hizo ese paso.
  const detalle = (d: DestinoVolver) =>
    d === "sin_arrancar"
      ? "Como si todavía no hubiera entrado a la planta"
      : [fechaCorta(fechaDe(orden, d)), operadorDe(orden, d)].filter(Boolean).join(" · ")

  return (
    <Dialog open={open} onOpenChange={cerrar}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-1.5rem)] max-w-md flex-col rounded-3xl"
        onEscapeKeyDown={(e) => { if (guardando) e.preventDefault() }}
      >
        <DialogHeader className="shrink-0 pr-0">
          <div className="flex items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
              <Undo2 className="size-[1.375rem]" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <DialogTitle>Volver a un paso anterior</DialogTitle>
              <DialogDescription className="mt-1.5 text-base">
                Elegí dónde tiene que quedar la orden <b className="font-mono">{orden.numero}</b>.
                Lo que se cargó después se borra.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
          <div role="radiogroup" aria-label="Paso al que vuelve" className="flex flex-col gap-2.5">
            {destinos.map((d) => {
              const activo = d === elegido
              return (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  disabled={guardando}
                  onClick={() => setDestino(d)}
                  className={`flex min-h-16 items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition ${
                    activo ? "bg-primary/10 ring-2 ring-inset ring-primary" : "bg-subtle ring-1 ring-inset ring-border hover:bg-muted"
                  }`}
                >
                  <span className={`grid size-7 shrink-0 place-items-center rounded-full ${
                    activo ? "bg-primary text-primary-foreground" : "bg-card ring-1 ring-inset ring-border"
                  }`}>
                    {activo && <Check className="size-4" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <b className="block text-lg font-bold leading-tight text-foreground">{NOMBRE[d]}</b>
                    <small className="block text-[0.9375rem] font-medium text-foreground-2">{detalle(d)}</small>
                  </span>
                </button>
              )
            })}
          </div>

          {seBorran.length > 0 && (
            <div className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3.5 text-base text-foreground">
              <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2.2} />
              <p>
                Se borra lo cargado en <b>{seBorran.map((h) => NOMBRE[h]).join(", ").replace(/, ([^,]*)$/, " y $1")}</b>
                {seBorran.includes("finalizado") && <> y la orden vuelve a quedar abierta</>}.
                {orden.verificado_en && <> También se borra la verificación del responsable.</>}
              </p>
            </div>
          )}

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
          <Button variant="destructive" className="w-full sm:w-auto" onClick={confirmar} disabled={!elegido || guardando}>
            {guardando && <Loader2 className="size-5 animate-spin" />}
            {elegido === "sin_arrancar" ? "Dejarla sin arrancar" : elegido ? `Volver a ${NOMBRE[elegido]}` : "Volver"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
