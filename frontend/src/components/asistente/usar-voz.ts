"use client"

/**
 * La voz del asistente: dictado del navegador para hablarle, y para contestar la
 * voz de ElevenLabs si está configurada (`/api/ai/voz`) o la del navegador si no.
 *
 * Firefox no tiene dictado: ahí `puedeEscuchar` es false y el micrófono no se
 * muestra. Se puede escribir igual.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

type Reconocedor = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onaudiostart: (() => void) | null
  onspeechstart: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type Ventana = {
  SpeechRecognition?: new () => Reconocedor
  webkitSpeechRecognition?: new () => Reconocedor
}

const ERRORES: Record<string, string> = {
  "not-allowed": "El navegador no tiene permiso para usar el micrófono. Tocá el candado al lado de la dirección y permitilo.",
  "service-not-allowed": "Este navegador no deja dictar. Podés escribir.",
  "audio-capture": "No encontramos un micrófono conectado.",
  "no-speech": "No te escuché. Tocá el micrófono y hablá de nuevo.",
  network: "El dictado necesita internet. Probá de nuevo o escribilo.",
}

/** Chrome, cuando lleva días abierto, a veces corta sin abrir el micrófono y sin decir por qué. */
const NO_ABRIO = "El micrófono no se abrió. Cerrá el navegador del todo, volvé a abrirlo y probá de nuevo."

const CLAVE_LEER = "eti:asistente-leer"
/** Un instante de silencio: sirve para que Safari deje sonar lo que venga después. */
const SILENCIO = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA="
/** Lo que se espera al terminar de hablar para no escucharse a sí misma. */
const PAUSA_MS = 300
/** Veces seguidas que escucha sin que nadie toque nada: con una radio de fondo, no sigue sola toda la tarde. */
const SEGUIDAS = 20
const nada = () => () => {}

function quiereLectura(): boolean {
  try { return typeof window !== "undefined" && localStorage.getItem(CLAVE_LEER) === "1" } catch { return false }
}

const COMO_SE_DICE: Record<string, string> = { OT: "orden", REM: "remito", PRES: "presupuesto", FC: "factura", COB: "cobranza" }

/** Como lo diría una persona: sin asteriscos, «orden 8» y no «OT, menos, cero, cero, cero, ocho». */
const paraLeer = (t: string) => t
  .replace(/\*\*/g, "")
  .replace(/^- /gm, "")
  .replace(/\b(OT|REM|PRES|FC|COB)-0*(\d+)/g, (_, que: string, n: string) => `${COMO_SE_DICE[que]} ${n}`)
  .replace(/\b(orden|remito|presupuesto|factura|cobranza) \1\b/gi, "$1")
  .replace(/(^|\s)00(\d\d)\b/g, (_, antes: string, n: string) => antes + Number(n))

/** Cada cuánto se mide el volumen del audio, en segundos. */
const TRAMO = 0.04

/** El volumen del audio tramo por tramo, de 0 a 1. Se mide aparte: así, si algo falla, igual suena. */
async function medirVolumen(audio: Blob): Promise<number[] | null> {
  try {
    const datos = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await audio.arrayBuffer())
    const canal = datos.getChannelData(0)
    const largo = Math.round(datos.sampleRate * TRAMO)
    const tramos = Array.from({ length: Math.ceil(canal.length / largo) }, (_, i) => {
      const t = canal.subarray(i * largo, (i + 1) * largo)
      return Math.sqrt(t.reduce((s, x) => s + x * x, 0) / t.length)
    })
    const tope = tramos.reduce((a, b) => Math.max(a, b), 0)
    return tope > 0 ? tramos.map((t) => t / tope) : null
  } catch { return null }
}

/** Para que suene mientras llega. El iPhone lo llama distinto; si no está, se espera el audio entero. */
function fuenteDeAudio(): MediaSource | null {
  const v = window as unknown as { ManagedMediaSource?: typeof MediaSource; MediaSource?: typeof MediaSource }
  const Clase = v.ManagedMediaSource ?? v.MediaSource
  return Clase?.isTypeSupported("audio/mpeg") ? new Clase() : null
}

const espera = (quien: EventTarget, que: string) => new Promise((listo) => quien.addEventListener(que, listo, { once: true }))

/** Hace sonar la respuesta sin esperar a que llegue toda. `alLlegar` recibe lo que hay hasta ese momento. */
async function sonar(r: Response, a: HTMLAudioElement, sigue: () => boolean, alLlegar: (hastaAca: Blob) => void) {
  const poner = (que: Blob | MediaSource) => {
    const url = URL.createObjectURL(que)
    a.addEventListener("pause", () => URL.revokeObjectURL(url), { once: true })
    a.src = url
  }
  const fuente = fuenteDeAudio()
  if (!fuente || !r.body) {
    const entero = await r.blob()
    if (!sigue()) return
    poner(entero)
    alLlegar(entero)
    return a.play()
  }

  a.disableRemotePlayback = true // sin esto el iPhone no abre la fuente
  const abierta = espera(fuente, "sourceopen")
  poner(fuente)
  await abierta
  const pista = fuente.addSourceBuffer("audio/mpeg")
  const lector = r.body.getReader()
  const partes: BlobPart[] = []
  let arranque: Promise<void> | undefined
  try {
    for (;;) {
      const { done, value } = await lector.read()
      if (!sigue()) return void lector.cancel()
      if (done) break
      const lista = espera(pista, "updateend")
      pista.appendBuffer(value)
      await lista
      partes.push(value)
      alLlegar(new Blob(partes))
      if (!arranque) {
        arranque = a.play()
        arranque.catch(() => {}) // se mira al final
      }
    }
  } catch (e) {
    if (!partes.length) throw e // se cortó por la mitad: suena lo que llegó
  }
  if (!arranque) throw new Error("La voz llegó vacía")
  if (fuente.readyState === "open") fuente.endOfStream()
  await arranque
}

/** `alTerminar` recibe si se llegó a leer entera. */
function leerConElNavegador(texto: string, alDecir: () => void, alTerminar: (entera: boolean) => void) {
  if (!("speechSynthesis" in window)) return alTerminar(false)
  const s = window.speechSynthesis
  s.cancel()
  const u = new SpeechSynthesisUtterance(texto)
  const voces = s.getVoices().filter((v) => v.lang.toLowerCase().startsWith("es"))
  const voz = ["es-ar", "es-419", "es-us", "es-mx"].map((l) => voces.find((v) => v.lang.toLowerCase().replace("_", "-") === l)).find(Boolean) ?? voces[0]
  if (voz) u.voice = voz
  u.lang = voz?.lang ?? "es-AR"
  u.onstart = u.onboundary = alDecir
  u.onend = () => alTerminar(true)
  u.onerror = () => alTerminar(false)
  s.speak(u)
}

/** `sigue` contesta, cuando termina de hablar, si tiene que ponerse a escuchar sola. */
export function useVoz(alDictar: (texto: string) => void, sigue: () => boolean) {
  const puedeEscuchar = useSyncExternalStore(
    nada,
    () => { const v = window as unknown as Ventana; return !!(v.SpeechRecognition ?? v.webkitSpeechRecognition) },
    () => false,
  )
  const puedeLeer = useSyncExternalStore(nada, () => "speechSynthesis" in window, () => false)

  const [escuchando, setEscuchando] = useState(false)
  const [hablando, setHablando] = useState(false)
  const [parcial, setParcial] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [leer, setLeer] = useState(quiereLectura)
  const rec = useRef<Reconocedor | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  /** Cambia cada vez que empieza o se corta una lectura: la que llega tarde no suena. */
  const lectura = useRef(0)
  /** Para que el círculo acompañe la voz: el volumen del audio, o el golpe de cada palabra. */
  const volumen = useRef<number[] | null>(null)
  const golpe = useRef({ fuerza: 0, cuando: 0 })
  const seguidas = useRef(0)
  const avisos = useRef({ alDictar, sigue })
  useEffect(() => { avisos.current = { alDictar, sigue } })

  const golpear = useCallback(() => {
    golpe.current = { fuerza: 0.6 + Math.random() * 0.4, cuando: performance.now() }
  }, [])

  /** Qué tan fuerte suena la voz ahora, de 0 a 1. */
  const nivel = useCallback(() => {
    const a = audio.current
    if (volumen.current && a && !a.paused) return volumen.current[Math.floor(a.currentTime / TRAMO)] ?? 0
    return golpe.current.fuerza * Math.exp(-(performance.now() - golpe.current.cuando) / 220)
  }, [])

  const callar = useCallback(() => {
    lectura.current++
    volumen.current = null
    setHablando(false)
    audio.current?.pause()
    if ("speechSynthesis" in window) window.speechSynthesis.cancel()
  }, [])

  /** Safari sólo deja sonar algo si la primera vez fue con un toque: se llama desde uno. */
  const habilitarSonido = useCallback(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(""))
    if (audio.current) return
    audio.current = new Audio(SILENCIO)
    audio.current.play().catch(() => {})
  }, [])

  const alternarLectura = useCallback(() => {
    const ahora = !leer
    try { localStorage.setItem(CLAVE_LEER, ahora ? "1" : "0") } catch { /* no se recuerda */ }
    if (ahora) habilitarSonido()
    else callar()
    setLeer(ahora)
  }, [leer, callar, habilitarSonido])

  /** `sola`: no la tocó nadie, sigue la charla. Si no se dice nada, se queda quieta sin quejarse. */
  const escuchar = useCallback((sola = false) => {
    const v = window as unknown as Ventana
    const Clase = v.SpeechRecognition ?? v.webkitSpeechRecognition
    if (!Clase || rec.current) return
    seguidas.current = sola ? seguidas.current + 1 : 0
    callar()
    habilitarSonido()
    const r = new Clase()
    let texto = ""
    let explicado = false // ya se abrió el micrófono, o ya se dijo qué falló
    r.lang = "es-AR"
    r.interimResults = true
    r.continuous = false
    r.onresult = (e) => {
      texto = Array.from(e.results, (x) => x[0].transcript).join(" ").trim()
      setParcial(texto)
      golpear()
    }
    r.onaudiostart = () => { explicado = true }
    r.onspeechstart = golpear
    r.onerror = (e) => {
      explicado = true
      if (e.error === "aborted" || (sola && (e.error === "no-speech" || e.error === "not-allowed"))) return
      setError(ERRORES[e.error] ?? "No pudimos usar el micrófono. Podés escribir.")
    }
    r.onend = () => {
      if (rec.current === r) rec.current = null
      setEscuchando(false)
      setParcial("")
      if (texto) avisos.current.alDictar(texto)
      else if (!explicado) setError(NO_ABRIO)
    }
    rec.current = r
    setError(null)
    setParcial("")
    try {
      r.start()
      setEscuchando(true)
    } catch {
      rec.current = null
      setError("No pudimos usar el micrófono. Podés escribir.")
    }
  }, [callar, golpear, habilitarSonido])

  const hablar = useCallback(async (respuesta: string) => {
    callar()
    const esta = lectura.current
    const texto = paraLeer(respuesta)
    const termino = (entera: boolean) => {
      if (esta !== lectura.current) return
      if (!entera) return setHablando(false)
      setTimeout(() => {
        if (esta !== lectura.current) return
        setHablando(false)
        if (seguidas.current < SEGUIDAS && avisos.current.sigue()) escuchar(true)
      }, PAUSA_MS)
    }
    setHablando(true)
    try {
      const r = await fetch("/api/ai/voz", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto }),
      })
      if (r.status === 200) {
        if (esta !== lectura.current) return
        const a = (audio.current ??= new Audio())
        a.onended = () => termino(true)
        a.onpause = () => { if (!a.ended) termino(false) }
        // De a una medición por vez, siempre con lo último que llegó.
        let porMedir: Blob | null = null
        let midiendo = false
        const medir = async (hastaAca: Blob) => {
          porMedir = hastaAca
          if (midiendo) return
          midiendo = true
          while (porMedir) {
            const este: Blob = porMedir
            porMedir = null
            const v = await medirVolumen(este)
            if (esta !== lectura.current) return
            if (v) volumen.current = v
          }
          midiendo = false
        }
        await sonar(r, a, () => esta === lectura.current, medir)
        return
      }
    } catch { /* sin audio: lee el navegador */ }
    if (esta === lectura.current) leerConElNavegador(texto, golpear, termino)
  }, [callar, golpear, escuchar])

  /** Termina de escuchar y manda lo que se entendió. */
  const terminar = useCallback(() => rec.current?.stop(), [])
  /** Deja de escuchar y tira lo dicho. */
  const descartar = useCallback(() => {
    const r = rec.current
    if (!r) return
    r.onend = null
    r.onresult = null
    r.abort()
    rec.current = null
    setEscuchando(false)
    setParcial("")
  }, [])

  // Si la pantalla se va en medio del dictado, lo dicho a medias no se manda.
  useEffect(() => () => { descartar(); callar() }, [descartar, callar])

  return { puedeEscuchar, puedeLeer, escuchando, hablando, nivel, parcial, error, leer, alternarLectura, escuchar, terminar, descartar, hablar, callar }
}
