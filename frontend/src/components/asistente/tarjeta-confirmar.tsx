"use client"

/**
 * Lo que está por guardarse, con los datos del sistema.
 *
 * Es la última mirada de la persona antes de que algo cambie: por eso dice los
 * nombres (nunca un id), marca antes → después, y separa lo que pidió de lo que
 * completó el sistema.
 */

import Link from "next/link"
import { ArrowRight, Check, CircleHelp, Loader2, PencilLine, TriangleAlert, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { FilaTarjeta, Tarjeta } from "@/lib/asistente/tipos"
import type { Hecho, Renglon } from "./usar-charla"

function Filas({ filas }: { filas: FilaTarjeta[] }) {
  return (
    <dl className="divide-y divide-border">
      {filas.map((f, i) => (
        <div key={i} className="py-2.5">
          <dt className="text-[0.9375rem] text-foreground-2">{f.etiqueta}</dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[1.0625rem] font-bold leading-snug text-foreground [overflow-wrap:anywhere]">
            {f.antes !== undefined && (
              <>
                <span className="font-medium text-foreground-2 line-through decoration-1">{f.antes}</span>
                <ArrowRight className="size-4 shrink-0 text-foreground-2" strokeWidth={2.2} aria-label="pasa a" />
              </>
            )}
            <span>{f.despues}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Resultado({ hecho, borrado }: { hecho: Hecho; borrado: boolean }) {
  const [clase, Icono] = hecho.ok === true
    ? ["bg-ok-soft text-ok", Check] as const
    : hecho.ok === null ? ["bg-warn-soft text-warn", CircleHelp] as const : ["bg-bad-soft text-bad", X] as const
  return (
    <div className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 ${clase}`} role="status">
      <Icono className="size-5 shrink-0" strokeWidth={2.4} aria-hidden />
      <span className="min-w-0 flex-1 text-base font-bold leading-snug [overflow-wrap:anywhere]">{hecho.ok ? (borrado ? "Borrado" : "Guardado") : hecho.texto}</span>
      {hecho.enlace && (
        <Link href={hecho.enlace.ruta} className="rounded-full text-base font-bold underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {hecho.enlace.texto}
        </Link>
      )}
    </div>
  )
}

/** Lo que pidió la persona a la vista; lo que completó el sistema, plegado. */
function Lista({ filas }: { filas: FilaTarjeta[] }) {
  const pedidas = filas.filter((f) => !f.automatica)
  const automaticas = filas.filter((f) => f.automatica)
  return (
    <>
      {pedidas.length > 0 && <div className="mt-2"><Filas filas={pedidas} /></div>}
      {automaticas.length > 0 && (
        <details className="mt-1 border-t border-border">
          <summary className="flex min-h-11 cursor-pointer items-center rounded-lg text-base font-semibold text-foreground-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Datos que completa el sistema ({automaticas.length})
          </summary>
          <Filas filas={automaticas} />
        </details>
      )}
    </>
  )
}

/** Lo que se llenó en la orden que está en pantalla. `ver` lleva a la orden; sin él, ya no está abierta. */
export function OrdenLlenada({ r, ver }: { r: Extract<Renglon, { de: "llenado" }>; ver?: () => void }) {
  return (
    <section aria-label="Casilleros llenados" className="rounded-3xl border-2 border-border bg-card p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-lg font-bold leading-tight text-foreground">
        <PencilLine className="size-5 shrink-0 text-lila" strokeWidth={2.2} aria-hidden />Llené en la orden
      </h3>
      <Lista filas={r.filas} />
      {/* Completa: directo al último paso, a revisarla y guardarla. Si falta algo, el
          botón sólo sirve en el celular, donde el panel la está tapando. */}
      {ver && (
        <Button className={`mt-3 w-full text-[1.0625rem] font-bold ${r.completa ? "" : "sm:hidden"}`} onClick={ver}>
          {r.completa ? "Revisar y guardar" : "Ver la orden"}
        </Button>
      )}
    </section>
  )
}

function Datos({ t, hecho }: { t: Tarjeta; hecho?: Hecho }) {
  return (
    <div className="p-4 sm:p-5">
      <h3 className={`text-lg font-bold leading-tight ${t.clase === "borrado" ? "text-bad" : "text-foreground"}`}>{t.titulo}</h3>
      {t.destino && <p className="mt-1 text-[1.0625rem] font-semibold text-foreground [overflow-wrap:anywhere]">{t.destino}</p>}
      <Lista filas={t.filas} />
      {t.aviso && !hecho && (
        <p className="mt-3 flex items-start gap-2 text-base font-semibold text-foreground">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2.2} aria-hidden />
          {t.aviso}
        </p>
      )}
      {hecho && <Resultado hecho={hecho} borrado={t.clase === "borrado"} />}
    </div>
  )
}

export function TarjetaConfirmar({ r, ocupado, responder }: {
  r: Extract<Renglon, { de: "tarjetas" }>
  ocupado: boolean
  responder: (confirma: boolean) => void
}) {
  const borra = r.tarjetas.some((t) => t.clase === "borrado")
  const varias = r.tarjetas.length > 1
  return (
    <section aria-label="Para confirmar" className="overflow-hidden rounded-3xl border-2 border-border bg-card">
      <div className="divide-y-2 divide-border">
        {r.tarjetas.map((t) => <Datos key={t.id} t={t} hecho={r.hechos[t.id]} />)}
      </div>
      {(r.estado === "espera" || r.estado === "guardando") && (
        <div className="flex flex-col gap-2 border-t border-border p-4 sm:p-5">
          <Button
            className={`w-full text-[1.0625rem] font-bold ${borra ? "bg-bad text-card hover:bg-bad/90" : ""}`}
            disabled={ocupado}
            onClick={() => responder(true)}
          >
            {r.estado === "guardando" && <Loader2 className="size-5 animate-spin" />}
            {r.estado === "guardando" ? "Guardando" : varias ? `Confirmar los ${r.tarjetas.length} cambios` : r.tarjetas[0].boton}
          </Button>
          <Button variant="secondary" className="w-full text-[1.0625rem]" disabled={ocupado} onClick={() => responder(false)}>
            Cancelar
          </Button>
        </div>
      )}
      {r.estado === "cancelada" && (
        <p className="border-t border-border px-4 py-3 text-base font-semibold text-foreground-2 sm:px-5">Cancelado. No se guardó nada.</p>
      )}
    </section>
  )
}
