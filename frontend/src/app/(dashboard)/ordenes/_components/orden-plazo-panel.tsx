"use client"

/**
 * Plazo, verificación y retrabajo de una orden (RF-05 · RF-11 · RF-16).
 *
 * Los tres viven juntos porque son los tres hechos que el sistema registra
 * SOBRE la orden y no sobre su producción: qué se prometió, quién revisó lo
 * cargado, y si hubo que hacerla de nuevo. La ficha de abajo cuenta cómo se
 * fabricó; este panel cuenta cómo se cumplió.
 */

import { useState } from "react"
import { AlertTriangle, CalendarDays, CheckCircle2, Loader2, RotateCcw, ShieldCheck, Undo2 } from "lucide-react"
import { toast } from "sonner"

import { api } from "@/lib/api"
import { fechaCorta } from "@/lib/fechas"
import type { EtapaProduccion, OrdenTrabajo } from "@/lib/api/types"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/select"

const ETAPAS: { valor: EtapaProduccion; nombre: string }[] = [
  { valor: "extrusion", nombre: "Extrusión" },
  { valor: "impresion", nombre: "Impresión" },
  { valor: "troquelado", nombre: "Troquelado" },
]
const nombreDeEtapa = (e: string) => ETAPAS.find((x) => x.valor === e)?.nombre ?? e

function mensaje(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback
}

export function OrdenPlazoPanel({
  orden,
  onCambio,
}: {
  orden: OrdenTrabajo
  /** Se llama después de verificar, desverificar o rehacer: la orden cambió. */
  onCambio?: () => void
}) {
  const [trabajando, setTrabajando] = useState(false)
  const [pidiendoMotivo, setPidiendoMotivo] = useState(false)
  const [motivo, setMotivo] = useState("")
  // CU-04: devolver una etapa al operario que la cargó. `null` = no se está devolviendo.
  const [etapaDev, setEtapaDev] = useState<EtapaProduccion | null>(null)
  const [motivoDev, setMotivoDev] = useState("")

  const cancelada = orden.estado === "cancelada"
  const verificada = !!orden.verificado_en

  async function correr(accion: () => Promise<unknown>, ok: string) {
    setTrabajando(true)
    try {
      await accion()
      toast.success(ok)
      onCambio?.()
    } catch (e) {
      toast.error(mensaje(e, "No se pudo completar la acción"))
    } finally {
      setTrabajando(false)
    }
  }

  async function confirmarRehacer() {
    const texto = motivo.trim()
    if (!texto) {
      toast.error("Hace falta el motivo: un rechazo sin motivo no se puede analizar después")
      return
    }
    await correr(
      () => api.ordenes.rehacer(orden.id, texto),
      "Orden marcada para rehacer. Se abrió el retrabajo.",
    )
    setPidiendoMotivo(false)
    setMotivo("")
  }

  async function confirmarDevolver() {
    const texto = motivoDev.trim()
    if (!etapaDev) return
    if (!texto) {
      toast.error("Contale al operario qué hay que corregir")
      return
    }
    await correr(
      () => api.ordenes.devolver(orden.id, { etapa: etapaDev, motivo: texto }),
      "Etapa devuelta al operario. Cuando la corrija, hay que verificar de nuevo.",
    )
    setEtapaDev(null)
    setMotivoDev("")
  }

  const enTermino =
    orden.fecha_comprometida && orden.fecha_entrega
      ? orden.fecha_entrega <= orden.fecha_comprometida
      : null

  // Las dos acciones que cuelgan del plazo comparten renglón (maqueta): verificar
  // y marcar para rehacer. Cada una aparece sólo cuando tiene sentido.
  const puedeVerificar = !verificada && !cancelada
  // Sólo se devuelve lo que ya se registró: un pase del QR o la fecha de la ficha.
  const registradas = ETAPAS.filter((e) => orden[`fecha_${e.valor}`])
  const puedeDevolver = !cancelada && orden.estado !== "completada" && registradas.length > 0 && !etapaDev
  const puedeRehacer = !orden.rehacer && !orden.rehace_a_id && !pidiendoMotivo && !cancelada

  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-card p-5 shadow-card sm:px-7 sm:py-[1.625rem] dark:border dark:border-border">

      {/* ── El plazo pactado (RF-05) ── */}
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-subtle text-lila">
          <CalendarDays className="size-5" strokeWidth={1.75} />
        </span>
        <h3 className="min-w-0 flex-1 font-display text-[1.3125rem] font-bold text-foreground">Plazo</h3>
        {enTermino != null && (
          <Badge variant={enTermino ? "ok" : "warn"}>{enTermino ? "En término" : "Fuera de término"}</Badge>
        )}
      </div>

      <div>
        <small className="block text-sm text-muted-foreground">Comprometida con el cliente</small>
        <p className="mt-1.5 font-display text-[2.5rem] font-normal leading-none tabular-nums text-foreground">
          {orden.fecha_comprometida ? (
            fechaCorta(orden.fecha_comprometida)
          ) : (
            <span className="text-[1.0625rem] font-semibold text-foreground-2">
              Sin plazo cargado
            </span>
          )}
        </p>
      </div>

      {/* Cuando hay las dos fechas, la comparación es el dato: es exactamente
          lo que el indicador de cumplimiento mide, dicho para esta orden. */}
      {orden.fecha_comprometida && orden.fecha_entrega && (
        <p className="text-base font-semibold text-foreground">
          Entregada el {fechaCorta(orden.fecha_entrega)} ·{" "}
          {enTermino ? (
            <span className="text-ok">en término</span>
          ) : (
            <span className="text-warn">fuera de término</span>
          )}
        </p>
      )}

      {/* ── La verificación del responsable (RF-11) ── */}
      {verificada ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-start gap-2 text-base font-bold text-ok">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" strokeWidth={2.5} />
            <span>
              Verificada por {orden.verificado_por_nombre ?? "—"} el{" "}
              {fechaCorta(orden.verificado_en)}
            </span>
          </p>
          <Button
            size="sm" variant="outline" disabled={trabajando}
            onClick={() => correr(
              () => api.ordenes.desverificar(orden.id),
              "Se dio marcha atrás la verificación.",
            )}
            className="gap-1.5"
          >
            {trabajando ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
            Deshacer
          </Button>
        </div>
      ) : (
        <div className="flex gap-2.5 rounded-[1.125rem] bg-subtle px-4 py-3.5">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2} />
          <p className="text-[0.9375rem] font-medium leading-snug text-foreground">
            {orden.responsable_id
              ? "Sin verificar: el cierre está trabado hasta que el responsable revise las etapas cargadas."
              : "Sin verificar. La orden no tiene responsable asignado, así que el cierre no se traba — pero nadie revisó lo cargado."}
          </p>
        </div>
      )}

      {orden.devuelta_etapa && (
        <div className="rounded-2xl bg-warn-soft px-4 py-3">
          <p className="inline-flex items-center gap-2 text-base font-bold text-foreground">
            <Undo2 className="size-5 shrink-0 text-warn" strokeWidth={2.5} />
            {nombreDeEtapa(orden.devuelta_etapa)}: devuelta para corregir
          </p>
          <p className="mt-1 text-[0.9375rem] font-semibold text-foreground">{orden.devuelta_motivo}</p>
        </div>
      )}

      {(puedeVerificar || puedeDevolver || puedeRehacer) && (
        <div className="flex flex-wrap gap-2">
          {puedeVerificar && (
            <Button
              size="sm" disabled={trabajando}
              onClick={() => correr(
                () => api.ordenes.verificar(orden.id),
                "Verificación registrada.",
              )}
              className="gap-1.5"
            >
              {trabajando ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
              Verificar
            </Button>
          )}
          {puedeDevolver && (
            <Button
              size="sm" variant="outline"
              onClick={() => { setPidiendoMotivo(false); setEtapaDev(registradas[registradas.length - 1].valor) }}
              className="gap-1.5"
            >
              <Undo2 className="size-4" /> Devolver una etapa
            </Button>
          )}
          {puedeRehacer && (
            <Button
              size="sm" variant="outline"
              onClick={() => { setEtapaDev(null); setPidiendoMotivo(true) }}
              className="gap-1.5"
            >
              <RotateCcw className="size-4" /> Hay que rehacerla
            </Button>
          )}
        </div>
      )}

      {/* ── Devolver al operario (CU-04) ── */}
      {etapaDev && (
        <div className="space-y-3">
          <div>
            <span className="mb-1 block text-sm font-semibold text-foreground-2">Qué etapa hay que corregir</span>
            <Select
              aria-label="Etapa a devolver" value={etapaDev}
              onChange={(e) => setEtapaDev(e.target.value as EtapaProduccion)}
            >
              {registradas.map((e) => <option key={e.valor} value={e.valor}>{e.nombre}</option>)}
            </Select>
          </div>
          <label className="block">
            <span className="text-sm font-semibold text-foreground-2">Qué hay que corregir</span>
            <textarea
              autoFocus rows={2} value={motivoDev}
              onChange={(e) => setMotivoDev(e.target.value)}
              placeholder="Ej: falta el peso de la bobina 3."
              className="mt-1 w-full rounded-2xl border border-input bg-input px-4 py-3 text-base font-medium text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-lila/50 focus-visible:ring-2 focus-visible:ring-lila/20"
            />
          </label>
          <p className="text-sm font-semibold text-foreground-2">
            Le llega un aviso a quien la registró, y la orden vuelve a quedar sin verificar.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={trabajando} onClick={confirmarDevolver} className="gap-1.5">
              {trabajando ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
              Devolver al operario
            </Button>
            <Button
              size="sm" variant="outline" disabled={trabajando}
              onClick={() => { setEtapaDev(null); setMotivoDev("") }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* ── El retrabajo (RF-16) ── */}
      {orden.rehacer ? (
        /* Esta orden FALLÓ. Su producción queda tal como está: lo que se ve
           abajo en la ficha es el registro de lo que se hizo, y el arreglo
           se produjo en otra orden. */
        <div className="rounded-2xl bg-warn-soft px-4 py-3">
          <p className="inline-flex items-center gap-2 text-base font-bold text-foreground">
            <AlertTriangle className="size-5 shrink-0 text-warn" strokeWidth={2.5} />
            Marcada para rehacer
          </p>
          <p className="mt-1 text-[0.9375rem] font-semibold text-foreground">{orden.rehacer_motivo}</p>
          <p className="mt-1 text-sm font-semibold text-foreground-2">
            {orden.rehacer_por_nombre ?? "—"} · {fechaCorta(orden.rehacer_en)}
          </p>
        </div>
      ) : orden.rehace_a_id ? (
        /* Esta orden ES el arreglo de otra. */
        <p className="text-base font-semibold text-foreground">
          Rehace la orden{" "}
          <span className="ot-code font-mono font-bold text-lila">{orden.rehace_a_numero}</span>.
        </p>
      ) : pidiendoMotivo ? (
        <div className="space-y-3">
          <label className="block">
            <span className="text-sm font-semibold text-foreground-2">
              Por qué hay que rehacerla
            </span>
            <textarea
              autoFocus rows={2} value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: el cliente rechazó el lote, el color no coincide con la muestra."
              className="mt-1 w-full rounded-2xl border border-input bg-input px-4 py-3 text-base font-medium text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-lila/50 focus-visible:ring-2 focus-visible:ring-lila/20"
            />
          </label>
          <p className="text-sm font-semibold text-foreground-2">
            La producción de esta orden no se toca: se abre una orden nueva con
            la misma especificación, y el plazo se vuelve a pactar.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={trabajando} onClick={confirmarRehacer} className="gap-1.5">
              {trabajando ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
              Marcar y abrir el retrabajo
            </Button>
            <Button
              size="sm" variant="outline" disabled={trabajando}
              onClick={() => { setPidiendoMotivo(false); setMotivo("") }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
