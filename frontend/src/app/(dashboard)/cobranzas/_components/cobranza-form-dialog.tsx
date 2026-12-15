"use client"

/**
 * Cargar o editar una cobranza.
 *
 * Esto lo usa la oficina TODOS LOS DÍAS, con el cheque en la mano, así que el
 * orden de los campos sigue el orden en que se leen los datos del papel. Los
 * campos del cheque sólo existen cuando el medio es cheque: un formulario con
 * seis campos en gris que no se pueden usar es un formulario que se lee más
 * lento.
 *
 * ── POR QUÉ EL MEDIO ARRANCA EN «CHEQUE» ────────────────────────────────────
 *
 * Es el camino más largo —tres campos extra y una fecha obligatoria—, así que
 * se verificó en vez de dejarlo por inercia. En la base, 8 de las 14 cobranzas
 * cargadas son cheque (57 %) contra 3 de transferencia y 3 de efectivo, y la
 * empresa dice lo mismo: la mayoría de los clientes paga con cheque. Arrancar
 * en el medio minoritario obligaría a CAMBIARLO en el 57 % de las cargas —y a
 * completar igual los tres campos del cheque después—, que es más trabajo que
 * verlos ya abiertos.
 *
 * Lo que sí era un defecto real y se arregló acá: el formulario abría con la
 * «Fecha de pago» ya en rojo (`aria-invalid={!chequeFechaPago}`). Un campo
 * vacío que nadie tocó todavía no está mal, está vacío. Ahora el error aparece
 * cuando el usuario lo tocó y lo dejó mal, o cuando intenta guardar.
 *
 * ── DÓNDE SE MUESTRA UN ERROR DE VALIDACIÓN ─────────────────────────────────
 *
 * Al lado del campo que está mal, nunca en un aviso de la esquina: el toast
 * salía a ~1200 px del campo, el foco se quedaba en el botón «Registrar» y no
 * había ningún `aria-describedby` que atara el mensaje al campo, así que con
 * lector de pantalla no había forma de saber cuál de los seis era. Ahora el
 * mensaje va inline, atado por `aria-describedby`, y al rechazar el submit el
 * foco salta al primer campo mal — que además lo trae a la vista solo dentro
 * del área que desliza.
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { toast } from "sonner"
import { Check, Loader2, TriangleAlert } from "lucide-react"
import { api } from "@/lib/api"
import type { Cobranza, EstadoCheque, MedioCobranza } from "@/lib/api/types"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Selector } from "@/components/ui/selector"
import { ClienteBuscador } from "./cliente-buscador"
import { ESTADOS_CHEQUE, MEDIOS, money } from "./cobranza-presentacion"

const hoy = () => new Date().toISOString().slice(0, 10)

/** Campos grandes: los carga gente grande, mirando un papel. */
const CAMPO = "text-base font-semibold"
const ETIQUETA = "mb-2 block text-[0.9375rem] font-semibold text-foreground-2"

/** Los campos que se pueden rechazar, EN EL ORDEN EN QUE SE VEN en pantalla:
 *  el foco va al primero que esté mal, y «primero» tiene que querer decir «el
 *  de más arriba», no el primero que se le ocurrió a la función de validar. */
const ORDEN_CAMPOS = ["cliente", "importe", "fecha", "cheque_fecha_pago"] as const
type CampoCobranza = (typeof ORDEN_CAMPOS)[number]
type Errores = Partial<Record<CampoCobranza, string>>

const idError = (campo: CampoCobranza) => `cob-${campo}-error`

/** El mensaje de error de un campo, pegado al campo. */
function MensajeError({
  campo,
  texto,
  arriba = false,
}: {
  campo: CampoCobranza
  texto?: string
  /** Va encima del campo en vez de debajo (ver el caso del buscador). */
  arriba?: boolean
}) {
  if (!texto) return null
  return (
    <p
      id={idError(campo)}
      role="alert"
      data-arriba={arriba || undefined}
      // `text-bad`: el mismo rojo que el importe rechazado y la ficha de
      // «Rechazados», así que el rojo de esta pantalla sigue siendo uno solo.
      className={`flex items-start gap-1.5 text-[0.9375rem] font-semibold leading-snug text-bad ${
        arriba ? "mb-1.5" : "mt-1.5"
      }`}
    >
      <TriangleAlert aria-hidden="true" className="mt-px size-4 shrink-0" strokeWidth={2.2} />
      {texto}
    </p>
  )
}

export function CobranzaFormDialog({
  open,
  onOpenChange,
  cobranza,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  cobranza: Cobranza | null
  onSaved: () => void
}) {
  const [clienteId, setClienteId] = useState<number | null>(null)
  const [clienteNombre, setClienteNombre] = useState<string | null>(null)
  const [fecha, setFecha] = useState(hoy())
  const [medio, setMedio] = useState<MedioCobranza>("cheque")
  const [importe, setImporte] = useState("")
  const [observaciones, setObservaciones] = useState("")
  const [chequeNumero, setChequeNumero] = useState("")
  const [chequeBanco, setChequeBanco] = useState("")
  const [chequeFechaPago, setChequeFechaPago] = useState("")
  const [chequeEstado, setChequeEstado] = useState<EstadoCheque>("en_cartera")
  const [saving, setSaving] = useState(false)
  const [errores, setErrores] = useState<Errores>({})

  const refCliente = useRef<HTMLInputElement>(null)
  const refImporte = useRef<HTMLInputElement>(null)
  const refFecha = useRef<HTMLInputElement>(null)
  const refChequeFechaPago = useRef<HTMLInputElement>(null)
  const refs: Record<CampoCobranza, RefObject<HTMLInputElement | null>> = {
    cliente: refCliente,
    importe: refImporte,
    fecha: refFecha,
    cheque_fecha_pago: refChequeFechaPago,
  }

  useEffect(() => {
    if (!open) return
    setErrores({}) // cada apertura arranca limpia: nada está mal todavía
    if (cobranza) {
      setClienteId(cobranza.cliente_id)
      setClienteNombre(cobranza.cliente_nombre ?? null)
      setFecha(cobranza.fecha ?? hoy())
      setMedio(cobranza.medio ?? "cheque")
      setImporte(cobranza.importe != null ? String(cobranza.importe) : "")
      setObservaciones(cobranza.observaciones ?? "")
      setChequeNumero(cobranza.cheque_numero ?? "")
      setChequeBanco(cobranza.cheque_banco ?? "")
      setChequeFechaPago(cobranza.cheque_fecha_pago ?? "")
      setChequeEstado(cobranza.cheque_estado ?? "en_cartera")
    } else {
      setClienteId(null); setClienteNombre(null)
      setFecha(hoy()); setMedio("cheque"); setImporte(""); setObservaciones("")
      setChequeNumero(""); setChequeBanco(""); setChequeFechaPago(""); setChequeEstado("en_cartera")
    }
  }, [open, cobranza])

  const esCheque = medio === "cheque"
  const importeNum = useMemo(() => Number(importe.replace(",", ".")), [importe])

  /** Se olvida el error de un campo en cuanto el usuario lo toca. */
  const limpiar = (campo: CampoCobranza) =>
    setErrores((e) => (e[campo] ? { ...e, [campo]: undefined } : e))

  const revisar = (): Errores => {
    const e: Errores = {}
    if (!clienteId) e.cliente = "Elegí de qué cliente es la cobranza."
    if (!Number.isFinite(importeNum) || importeNum <= 0) e.importe = "El importe tiene que ser mayor a cero."
    if (!fecha) e.fecha = "Poné la fecha en que se recibió."
    // Un cheque sin fecha de pago no se puede agendar, y agendarlo es la razón
    // de ser de esta pantalla.
    if (esCheque && !chequeFechaPago) e.cheque_fecha_pago = "Un cheque necesita su fecha de pago."
    return e
  }

  const guardar = async () => {
    if (saving) return
    const malos = revisar()
    const primero = ORDEN_CAMPOS.find((c) => malos[c])
    if (primero) {
      setErrores(malos)
      // El foco va al campo, no se queda en el botón: además de decir CUÁL es,
      // el navegador lo trae a la vista dentro del área que desliza.
      refs[primero].current?.focus()
      return
    }
    setErrores({})

    setSaving(true)
    try {
      const body = {
        cliente_id: clienteId,
        fecha,
        medio,
        importe: importeNum,
        observaciones: observaciones.trim() || null,
        // Se mandan siempre: así, si una cobranza en cheque pasa a
        // transferencia, los datos del cheque quedan BORRADOS y no a medias.
        cheque_numero: esCheque ? (chequeNumero.trim() || null) : null,
        cheque_banco: esCheque ? (chequeBanco.trim() || null) : null,
        cheque_fecha_pago: esCheque ? chequeFechaPago : null,
        cheque_estado: esCheque ? chequeEstado : null,
      }
      if (cobranza) await api.cobranzas.update(cobranza.id, body)
      else await api.cobranzas.create(body)
      toast.success(cobranza ? "Cobranza actualizada" : "Cobranza registrada")
      onSaved()
      onOpenChange(false)
    } catch (e) {
      // El error del SERVIDOR sí va al aviso: no es de ningún campo en
      // particular y no hay a qué pegarlo.
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la cobranza")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-[680px] gap-5">
        <DialogHeader>
          <p className="text-[0.9375rem] font-semibold text-foreground-2">
            {cobranza ? "Editar cobranza" : "Nueva cobranza"}
          </p>
          <DialogTitle className={cobranza ? "ot-code !text-[1.75rem]" : "text-[1.75rem]"}>
            {cobranza ? cobranza.numero : "Registrar lo que entró"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Formulario de cobranza: cliente, fecha, medio de pago e importe
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 max-h-[60vh] overflow-y-auto px-1 py-1">
          <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
            <div className="sm:col-span-6">
              <label className={ETIQUETA} htmlFor="cob-cliente">Cliente</label>
              {/* ARRIBA del campo, al revés que los demás: el buscador abre su
                  lista de clientes justo debajo (absolute, `top-full`), y al
                  llevarle el foco —que es lo que hace el submit rechazado— la
                  lista se desplegaba ENCIMA del mensaje y lo tapaba. Un
                  mensaje tapado no existe. Pegado al rótulo se lee igual de
                  cerca y no hay nada que lo pise. */}
              <MensajeError campo="cliente" texto={errores.cliente} arriba />
              <ClienteBuscador
                id="cob-cliente"
                inputRef={refCliente}
                invalido={!!errores.cliente}
                descritoPor={errores.cliente ? idError("cliente") : undefined}
                value={clienteId}
                nombre={clienteNombre}
                onSelect={(c) => {
                  setClienteId(c?.id ?? null); setClienteNombre(c?.marca ?? null)
                  if (c) limpiar("cliente")
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={ETIQUETA} htmlFor="cob-importe">Importe</label>
              <Input
                id="cob-importe" ref={refImporte} type="number" step="0.01" min="0" inputMode="decimal"
                value={importe}
                onChange={(e) => { setImporte(e.target.value); limpiar("importe") }}
                aria-invalid={!!errores.importe || undefined}
                aria-describedby={errores.importe ? idError("importe") : undefined}
                placeholder="0,00" className={CAMPO}
              />
              <MensajeError campo="importe" texto={errores.importe} />
            </div>
            <div className="sm:col-span-2">
              <label className={ETIQUETA} htmlFor="cob-fecha">Fecha en que se recibió</label>
              <Input
                id="cob-fecha" ref={refFecha} type="date" value={fecha}
                onChange={(e) => { setFecha(e.target.value); limpiar("fecha") }}
                aria-invalid={!!errores.fecha || undefined}
                aria-describedby={errores.fecha ? idError("fecha") : undefined}
                className={CAMPO}
              />
              <MensajeError campo="fecha" texto={errores.fecha} />
            </div>
            <div className="sm:col-span-2">
              {/* <span> y no <label>: el Selector es un combobox propio (botón +
                  listbox), no un control nativo al que un `for` pueda apuntar;
                  su nombre accesible va por `etiqueta`. */}
              <span className={ETIQUETA}>Medio de pago</span>
              <Selector
                opciones={MEDIOS.map((m) => ({ valor: m.valor, label: m.label }))}
                valor={medio}
                onCambio={(v) => {
                  setMedio(v as MedioCobranza)
                  // Al salir de «cheque», la fecha de pago deja de ser
                  // obligatoria: el error que quedaba colgado ya no aplica.
                  if (v !== "cheque") limpiar("cheque_fecha_pago")
                }}
                etiqueta="Medio de pago"
              />
            </div>

            {esCheque && (
              <>
                <div className="sm:col-span-6">
                  <div className="h-px bg-border" />
                  <p className="mt-4 text-base font-bold text-foreground">
                    Datos del cheque
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <label className={ETIQUETA} htmlFor="cob-cheque-num">N° de cheque</label>
                  <Input
                    id="cob-cheque-num" value={chequeNumero} autoComplete="off"
                    onChange={(e) => setChequeNumero(e.target.value)}
                    placeholder="Sin número" className={CAMPO}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={ETIQUETA} htmlFor="cob-cheque-banco">Banco</label>
                  <Input
                    id="cob-cheque-banco" value={chequeBanco} autoComplete="off"
                    onChange={(e) => setChequeBanco(e.target.value)}
                    placeholder="Banco emisor" className={CAMPO}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={ETIQUETA} htmlFor="cob-cheque-pago">
                    Fecha de pago <span className="text-bad">*</span>
                  </label>
                  <Input
                    id="cob-cheque-pago" ref={refChequeFechaPago} type="date" value={chequeFechaPago}
                    onChange={(e) => { setChequeFechaPago(e.target.value); limpiar("cheque_fecha_pago") }}
                    // El error aparece recién cuando el campo se tocó y se
                    // dejó vacío. Antes era `aria-invalid={!chequeFechaPago}`
                    // y el formulario abría ya en rojo con todo sin tocar.
                    onBlur={() => {
                      if (!chequeFechaPago) {
                        setErrores((x) => ({ ...x, cheque_fecha_pago: "Un cheque necesita su fecha de pago." }))
                      }
                    }}
                    aria-invalid={!!errores.cheque_fecha_pago || undefined}
                    aria-describedby={errores.cheque_fecha_pago ? idError("cheque_fecha_pago") : undefined}
                    className={CAMPO}
                  />
                  <MensajeError campo="cheque_fecha_pago" texto={errores.cheque_fecha_pago} />
                </div>
                <div className="sm:col-span-3">
                  <span className={ETIQUETA}>Estado del cheque</span>
                  <Selector
                        opciones={ESTADOS_CHEQUE.map((e) => ({ valor: e.valor, label: e.label }))}
                    valor={chequeEstado}
                    onCambio={(v) => setChequeEstado(v as EstadoCheque)}
                    etiqueta="Estado del cheque"
                      />
                </div>
                <div className="sm:col-span-3 flex items-end">
                  <p className="text-[0.9375rem] leading-snug text-foreground-2">
                    Hasta que no esté <span className="font-bold text-foreground">acreditado</span>,
                    el importe no cuenta como plata que entró.
                  </p>
                </div>
              </>
            )}

            {/* Lo que se va a guardar, en grande: el único número que importa. */}
            <div className="sm:col-span-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-subtle px-5 py-4">
              <span className="text-base font-semibold text-foreground-2">
                {esCheque ? "Entra cuando se acredite" : "Entra ahora"}
              </span>
              <span
                className={`font-display text-[1.875rem] font-bold tabular-nums ${esCheque ? "text-warn" : "text-ok"}`}
              >
                {money(Number.isFinite(importeNum) ? importeNum : 0)}
              </span>
            </div>

            <div className="sm:col-span-6">
              <label className={ETIQUETA} htmlFor="cob-obs">Observaciones</label>
              <textarea
                id="cob-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2}
                placeholder="Notas de la cobranza…"
                className="w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={guardar} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Check />}
            {cobranza ? "Guardar cambios" : "Registrar cobranza"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
