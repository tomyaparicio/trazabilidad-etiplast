"use client"

/**
 * El asistente: se le escribe o se le habla, y hace en el sistema lo mismo que
 * podría hacer la persona a mano.
 *
 * Queda montado aunque esté cerrado, para no perder la charla al cambiar de
 * pantalla. En la computadora es un panel al costado que no tapa el menú; en el
 * celular ocupa todo.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ArrowUp, ExternalLink, Keyboard, Loader2, Mic, RotateCcw, Square, SquarePen, Volume2, VolumeX, X } from "lucide-react"
import { usePermisos } from "@/components/permisos-provider"
import { ordenEnPantalla } from "@/lib/orden-en-pantalla"
import { loQueSePierde } from "@/lib/sin-guardar"
import { cn } from "@/lib/utils"
import { Orbe, type EstadoOrbe } from "./orbe"
import { OrdenLlenada, TarjetaConfirmar } from "./tarjeta-confirmar"
import { useCharla } from "./usar-charla"
import { useVoz } from "./usar-voz"

const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
const redondo = `flex size-12 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${ring}`
const botonVoz = `inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full px-4 text-base font-bold transition-colors disabled:opacity-50 ${ring}`
const enlaceBoton = `inline-flex min-h-12 items-center gap-2 rounded-full bg-primary px-5 text-base font-bold text-primary-foreground ${ring}`

/** Las pantallas de carga tienen su barra de botones abajo: el círculo se corre. */
export const esFormulario = (ruta: string) => /\/(nueva|editar)$/.test(ruta)

/** Qué dice abajo del círculo y qué pasa al tocarlo. */
const ORBE: Record<EstadoOrbe, { texto: string; accion: string }> = {
  quieto: { texto: "Tocá el círculo para hablar", accion: "Hablar" },
  escuchando: { texto: "Te escucho…", accion: "Terminar y mandar" },
  pensando: { texto: "Pensando…", accion: "Pensando" },
  hablando: { texto: "Tocá el círculo para interrumpirme", accion: "Interrumpir y hablar" },
}

const EJEMPLOS: { texto: string; vista?: string; accion?: string }[] = [
  { texto: "¿Qué hay ahora en la planta?", vista: "ordenes" },
  { texto: "Cargá una orden nueva", accion: "ordenes:crear" },
  { texto: "Buscame el teléfono de un cliente", vista: "clientes" },
  { texto: "¿Qué órdenes vienen atrasadas?", vista: "reportes" },
  { texto: "¿Cuánto falta cobrar?", accion: "facturas:ver" },
  { texto: "¿Qué material está por debajo del mínimo?", vista: "stock" },
]

function negritas(t: string) {
  return t.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i} className="font-bold">{x}</strong> : <Fragment key={i}>{x}</Fragment>))
}

type Bloque = { tipo: "texto" | "puntos" | "pasos"; lineas: string[]; desde?: number }
/** «1. », «- 1. » o «- **1.** »: un paso numerado. */
const PASO = /^\s*(?:[-•*]\s+)?(?:\*\*(\d{1,2})[.)]\*\*|(\d{1,2})[.)])\s+/
const PUNTO = /^\s*[-•*]\s+/

/** Párrafos, negritas, listas y pasos. Nada más: ni enlaces ni imágenes que vengan de los datos. */
function Texto({ texto }: { texto: string }) {
  const bloques: Bloque[] = []
  for (const l of texto.split("\n")) {
    if (!l.trim()) { bloques.push({ tipo: "texto", lineas: [] }); continue }
    const paso = PASO.exec(l)
    const tipo = paso ? "pasos" : PUNTO.test(l) ? "puntos" : "texto"
    const linea = tipo === "pasos" ? l.replace(PASO, "") : tipo === "puntos" ? l.replace(PUNTO, "") : l
    const ultimo = bloques.at(-1)
    if (ultimo && ultimo.lineas.length && ultimo.tipo === tipo) ultimo.lineas.push(linea)
    else bloques.push({ tipo, lineas: [linea], ...(paso && { desde: Number(paso[1] ?? paso[2]) }) })
  }
  return (
    <div className="space-y-2">
      {bloques.filter((b) => b.lineas.length).map((b, i) => b.tipo === "pasos" ? (
        <ol key={i} start={b.desde} className="list-decimal space-y-1.5 pl-6 marker:font-bold marker:text-lila">{b.lineas.map((l, j) => <li key={j} className="pl-1">{negritas(l)}</li>)}</ol>
      ) : b.tipo === "puntos" ? (
        <ul key={i} className="list-disc space-y-1 pl-5 marker:text-foreground-2">{b.lineas.map((l, j) => <li key={j}>{negritas(l)}</li>)}</ul>
      ) : (
        <p key={i} className="whitespace-pre-line">{negritas(b.lineas.join("\n"))}</p>
      ))}
    </div>
  )
}

export function PanelAsistente({ abierto, cerrar, alGuardar }: { abierto: boolean; cerrar: () => void; alGuardar: () => void }) {
  const ruta = usePathname()
  const router = useRouter()
  const { can, canVer } = usePermisos()
  const [borrador, setBorrador] = useState("")
  const final = useRef<HTMLDivElement>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  /** Si preguntó hablando, se le contesta hablando. */
  const porVoz = useRef(false)
  /** Hablando se ve el círculo; escribiendo, el campo de texto. */
  const [enVoz, setEnVoz] = useState(false)

  const abrir = useCallback((destino: string) => {
    if (destino !== window.location.pathname) router.push(destino)
    // En el celular el panel tapa todo: se corre para que se vea lo que pidió.
    if (window.matchMedia("(max-width: 639px)").matches) cerrar()
  }, [router, cerrar])
  const irA = useCallback((destino: string) => {
    const aviso = destino === window.location.pathname ? null : loQueSePierde()
    if (!aviso) abrir(destino)
    return aviso
  }, [abrir])

  const hablarRef = useRef<(t: string) => void>(() => {})
  const alContestar = useCallback((t: string) => hablarRef.current(t), [])
  const charla = useCharla({ pantalla: ruta, alGuardar, irA, alContestar })
  const { decir, ocupado } = charla
  /** Hay datos esperando que los confirmen. */
  const porConfirmar = charla.renglones.some((r) => r.de === "tarjetas" && r.estado === "espera")
  /** Sólo la última lleva botón: las anteriores muestran una orden que ya cambió. */
  const ultimoLlenado = esFormulario(ruta) ? charla.renglones.findLast((r) => r.de === "llenado")?.id : undefined
  const verOrden = (completa: boolean) => {
    if (completa) ordenEnPantalla()?.revisar()
    if (window.matchMedia("(max-width: 639px)").matches) cerrarTodo()
  }
  const voz = useVoz(
    (t) => { porVoz.current = true; decir(t, true) },
    // Con el panel cerrado o en otra pestaña no abre el micrófono. Con una tarjeta
    // en espera tampoco: cualquier cosa que oyera la cancelaría.
    () => abierto && enVoz && !ocupado && !porConfirmar && !document.hidden,
  )
  const { hablar, descartar, callar, leer } = voz
  const estado: EstadoOrbe = voz.entendiendo ? "pensando" : voz.escuchando ? "escuchando" : ocupado ? "pensando" : voz.hablando ? "hablando" : "quieto"
  const empezarAHablar = () => { setEnVoz(true); voz.escuchar() }
  const tocarOrbe = () => {
    if (estado === "escuchando") voz.terminar()
    // Con una tarjeta en espera sólo se calla: lo que oyera la cancelaría.
    else if (estado === "hablando") { if (porConfirmar) callar(); else voz.escuchar(false, true) }
    else if (estado === "quieto") voz.escuchar()
  }
  useEffect(() => {
    hablarRef.current = (t) => { if (leer || porVoz.current) hablar(t) }
  }, [hablar, leer])

  const cerrarTodo = useCallback(() => { descartar(); callar(); setEnVoz(false); cerrar() }, [descartar, callar, cerrar])

  // Siempre a la vista lo último que se dijo.
  useEffect(() => {
    if (abierto) final.current?.scrollIntoView({ block: "end" })
  }, [abierto, charla.renglones, charla.paso, enVoz])

  useEffect(() => {
    if (!abierto) return
    // En el celular, enfocar abre el teclado y tapa media pantalla.
    if (window.matchMedia("(min-width: 640px)").matches) campo.current?.focus()
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) cerrarTodo() }
    document.addEventListener("keydown", tecla)
    return () => document.removeEventListener("keydown", tecla)
  }, [abierto, cerrarTodo])

  const mandar = () => {
    if (!borrador.trim() || ocupado) return
    porVoz.current = false
    voz.callar()
    decir(borrador)
    setBorrador("")
  }

  if (!abierto) return null
  const vacia = charla.renglones.length === 0
  const ejemplos = EJEMPLOS.filter((e) => (!e.vista || canVer(e.vista)) && (!e.accion || can(e.accion))).slice(0, 4)

  return (
    <aside
      role="dialog"
      aria-label="Asistente"
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground sm:inset-auto sm:bottom-4 sm:right-4 sm:top-20 sm:w-[28rem] sm:overflow-hidden sm:rounded-[1.75rem] sm:border sm:border-border sm:shadow-2xl"
    >
      <header className="flex shrink-0 items-center gap-1 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
        <h2 className="flex-1 text-xl font-bold">Asistente</h2>
        {!vacia && (
          <button type="button" onClick={() => { voz.callar(); charla.nueva() }} disabled={charla.guardando}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-base font-semibold text-foreground-2 transition-colors hover:text-foreground disabled:opacity-50 ${ring}`}>
            <SquarePen className="size-5" strokeWidth={1.9} aria-hidden />Nueva
          </button>
        )}
        {voz.puedeLeer && (
          <button type="button" onClick={voz.alternarLectura} aria-pressed={leer}
            aria-label={leer ? "Dejar de leer en voz alta" : "Leer las respuestas en voz alta"} title={leer ? "Dejar de leer en voz alta" : "Leer en voz alta"}
            className={cn(redondo, "size-11", leer ? "bg-lila-soft text-lila" : "text-foreground-2 hover:text-foreground")}>
            {leer ? <Volume2 className="size-[1.375rem]" strokeWidth={1.9} /> : <VolumeX className="size-[1.375rem]" strokeWidth={1.9} />}
          </button>
        )}
        <button type="button" onClick={cerrarTodo} aria-label="Cerrar el asistente" className={cn(redondo, "size-11 text-foreground-2 hover:text-foreground")}>
          <X className="size-6" strokeWidth={2} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-5">
        {vacia ? (
          <div className="flex min-h-full flex-col justify-end gap-4 pt-6">
            <div>
              {voz.puedeEscuchar && !enVoz && (
                <button type="button" onClick={empezarAHablar} aria-label="Hablar con el asistente" className={`-ml-3 mb-1 rounded-full ${ring}`}>
                  <Orbe estado="quieto" className="size-28" />
                </button>
              )}
              <p className="text-2xl font-bold leading-tight">¿Qué necesitás?</p>
              <p className="mt-2 text-[1.0625rem] leading-relaxed text-foreground-2">
                Pedímelo con tus palabras, {voz.puedeEscuchar ? "escribiendo o hablando" : "escribiendo"}. Antes de guardar algo, te muestro los datos para que confirmes.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {ejemplos.map((e) => (
                <button key={e.texto} type="button" onClick={() => { porVoz.current = false; decir(e.texto) }}
                  className={`min-h-12 rounded-2xl bg-card px-4 py-3 text-left text-[1.0625rem] font-semibold shadow-card transition-colors hover:bg-subtle ${ring}`}>
                  {e.texto}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div role="log" aria-live="polite" className="flex flex-col gap-4 pt-2 text-[1.0625rem] leading-relaxed">
            {charla.renglones.map((r) => {
              switch (r.de) {
                case "persona":
                  return <p key={r.id} className="max-w-[85%] self-end whitespace-pre-line rounded-3xl rounded-br-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground [overflow-wrap:anywhere]">{r.texto}</p>
                case "asistente":
                  return <div key={r.id} className="[overflow-wrap:anywhere]"><Texto texto={r.texto} /></div>
                case "tarjetas":
                  return <TarjetaConfirmar key={r.id} r={r} ocupado={ocupado} responder={charla.responder} />
                case "llenado":
                  return <OrdenLlenada key={r.id} r={r} ver={r.id === ultimoLlenado ? () => verOrden(r.completa) : undefined} />
                case "enlace":
                  return r.enlace.nuevaPestana ? (
                    <a key={r.id} href={r.enlace.ruta} target="_blank" rel="noopener" className={cn(enlaceBoton, "self-start")}>
                      <ExternalLink className="size-5" strokeWidth={2} aria-hidden />{r.enlace.texto}
                    </a>
                  ) : (
                    <div key={r.id} className="flex flex-col items-start gap-3">
                      {r.aviso && <p className="font-semibold">{r.aviso}</p>}
                      <button type="button" onClick={() => abrir(r.enlace.ruta)} className={cn(enlaceBoton, "text-left")}>{r.enlace.texto}</button>
                    </div>
                  )
                case "error":
                  return (
                    <div key={r.id} role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-bad">
                      <p className="font-semibold">{r.texto}</p>
                      {r.reintentar && (
                        <button type="button" disabled={ocupado} onClick={() => charla.reintentar(r.id, r.reintentar!)}
                          className={`mt-1 inline-flex min-h-11 items-center gap-2 rounded-full font-bold underline underline-offset-4 disabled:opacity-50 ${ring}`}>
                          <RotateCcw className="size-4" strokeWidth={2.4} aria-hidden />Probar de nuevo
                        </button>
                      )}
                    </div>
                  )
              }
            })}
            {charla.paso && !charla.guardando && !enVoz && (
              <p role="status" className="flex items-center gap-2.5 font-semibold text-foreground-2">
                <Loader2 className="size-5 animate-spin" strokeWidth={2.2} aria-hidden />{charla.paso}…
              </p>
            )}
          </div>
        )}
        <div ref={final} />
      </div>

      <div className="shrink-0 border-t border-border bg-card px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-4 sm:pb-4">
        {voz.error && <p role="alert" className="px-2 pb-2 text-base font-semibold text-bad">{voz.error}</p>}
        {enVoz ? (
          <div className="flex flex-col items-center">
            <button type="button" onClick={tocarOrbe} disabled={estado === "pensando"} aria-label={ORBE[estado].accion}
              className={`relative -my-1 flex items-center justify-center rounded-full ${ring}`}>
              <Orbe estado={estado} nivel={voz.nivel} className="size-40 sm:size-44" />
              {estado === "quieto" && <Mic className="absolute size-9 text-white drop-shadow-md" strokeWidth={2} aria-hidden />}
            </button>
            <p role="status" className="max-h-24 w-full overflow-y-auto px-2 text-center text-[1.0625rem] font-semibold leading-snug [overflow-wrap:anywhere]">
              {(estado === "escuchando" && voz.parcial)
                || (estado === "pensando" && charla.paso && `${charla.paso}…`)
                || (estado === "quieto" && porConfirmar && "Fijate los datos y tocá el botón")
                || (estado === "hablando" && porConfirmar && "Tocá el círculo para que me calle")
                || (estado === "hablando" && voz.interrumpible && "Hablá o tocá el círculo para interrumpirme")
                || ORBE[estado].texto}
            </p>
            <div className="mt-3 flex w-full gap-2">
              {estado === "escuchando" ? (
                <>
                  <button type="button" onClick={voz.descartar} className={cn(botonVoz, "bg-subtle text-foreground")}>Cancelar</button>
                  <button type="button" onClick={voz.terminar} className={cn(botonVoz, "bg-primary text-primary-foreground")}>
                    <ArrowUp className="size-5" strokeWidth={2.2} aria-hidden />Mandar
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { porVoz.current = false; voz.callar(); setEnVoz(false) }} className={cn(botonVoz, "bg-subtle text-foreground")}>
                    <Keyboard className="size-5" strokeWidth={1.9} aria-hidden />Escribir
                  </button>
                  {estado === "hablando" && (
                    <button type="button" onClick={callar} className={cn(botonVoz, "bg-subtle text-foreground")}>
                      <VolumeX className="size-5" strokeWidth={1.9} aria-hidden />Callar
                    </button>
                  )}
                  {estado === "pensando" && (
                    <button type="button" onClick={voz.entendiendo ? descartar : charla.frenar} disabled={charla.guardando} className={cn(botonVoz, "bg-subtle text-foreground")}>
                      <Square className="size-4 fill-current" aria-hidden />Frenar
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); mandar() }}>
            <textarea
              ref={campo}
              value={borrador}
              rows={1}
              maxLength={4000}
              onChange={(e) => setBorrador(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); mandar() } }}
              placeholder="Escribí acá"
              aria-label="Mensaje para el asistente"
              className="field-sizing-content max-h-40 min-h-12 min-w-0 flex-1 resize-none rounded-3xl border border-border bg-background px-4 py-[0.6875rem] text-[1.0625rem] leading-relaxed outline-none placeholder:text-foreground-2 focus-visible:ring-2 focus-visible:ring-ring"
            />
            {ocupado ? (
              <button type="button" onClick={charla.frenar} disabled={charla.guardando} aria-label="Frenar" className={cn(redondo, "bg-subtle text-foreground")}>
                <Square className="size-4 fill-current" />
              </button>
            ) : borrador.trim() || !voz.puedeEscuchar ? (
              <button type="submit" disabled={!borrador.trim()} aria-label="Mandar" className={cn(redondo, "bg-primary text-primary-foreground")}>
                <ArrowUp className="size-6" strokeWidth={2.2} />
              </button>
            ) : (
              <button type="button" onClick={empezarAHablar} aria-label="Hablar" className={cn(redondo, "bg-primary text-primary-foreground")}>
                <Mic className="size-6" strokeWidth={2} />
              </button>
            )}
          </form>
        )}
      </div>
    </aside>
  )
}
