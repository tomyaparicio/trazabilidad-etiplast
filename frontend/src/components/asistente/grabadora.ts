/**
 * El oído del celular: graba lo que se dice y el servidor lo pasa a texto.
 *
 * El dictado del navegador ahí no sirve para conversar. En el iPhone, desde iOS 27,
 * queda sordo después de la primera vez (bugs.webkit.org 326069); en Android corta
 * en la primera pausa y hace un pitido cada vez que se abre.
 */

import type { Oido } from "./escucha"

/** Cada cuánto se mide el volumen. */
const CADA_MS = 50
/** Silencio con el que se da por terminada la frase. */
const SILENCIO_MS = 1800
/** Lo que se espera a que diga la primera palabra. */
const SIN_VOZ_MS = 9000
/** Con ruido parejo de fondo puede no notarse el final: hasta acá se graba. */
const TOPE_MS = 60_000
/** Por debajo de esto no hay nadie hablando. */
const PISO = 0.01
/** El ruido de fondo nunca se toma por más que esto: quien arranca hablando de una no es ruido. */
const TECHO = 0.04

/**
 * Se da cuenta de si alguien habla. No compara contra un volumen fijo, porque en la
 * planta hay máquinas: compara contra lo más bajo que se oyó en los últimos segundos.
 */
export function crearDetector() {
  const ultimos: number[] = []
  let suave = 0
  let ceros = 0
  let seguidos = 0
  let hablo = false
  let ultima = 0
  return (volumen: number, ahora: number) => {
    if (volumen > 0) {
      suave = suave ? (suave + volumen) / 2 : volumen
      ultimos.push(suave)
    } else if (++ceros > 10) {
      // Hay teléfonos que borran el ruido del todo. Los primeros ceros son el micrófono arrancando.
      ultimos.push(0)
    }
    if (ultimos.length > 3000 / CADA_MS) ultimos.shift()
    const fondo = Math.min(...ultimos, TECHO)
    // Un golpe o un portazo dura menos de tres medidas.
    seguidos = volumen > Math.max(PISO, fondo * 2.5) ? seguidos + 1 : 0
    if (seguidos >= 3) { hablo = true; ultima = ahora }
    return { hablo, callado: ahora - ultima }
  }
}

/** Cada uno en el suyo: con el del iPhone, Chrome graba bien una vez y después sale vacío. */
const formato = () => {
  const iphone = "audio/mp4;codecs=mp4a.40.2"
  const android = "audio/webm;codecs=opus"
  const orden = navigator.vendor.startsWith("Apple") ? [iphone, android] : [android, iphone]
  return [...orden, "audio/mp4"].find((f) => MediaRecorder.isTypeSupported(f))
}

export const puedeGrabar = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia

interface Opciones {
  alOir: (texto: string) => void
  /** `servidor`: se grabó, pero no se pudo pasar a texto. */
  alFallar: (error: string) => void
  /** `abrio`: el micrófono llegó a abrirse. */
  alCerrar: (abrio: boolean) => void
  /** Qué tan fuerte se oye, de 0 a 1. */
  alMedir: (volumen: number) => void
  /** Ya no graba: está pasando a texto. */
  alEntender: () => void
}

/**
 * Con qué se mide el volumen. Es uno para toda la charla: el iPhone sólo lo deja
 * arrancar con un toque, y de la segunda vuelta en adelante nadie toca nada.
 */
let medidor: AudioContext | undefined

export function abrirGrabadora({ alOir, alFallar, alCerrar, alMedir, alEntender }: Opciones): Oido {
  const corte = new AbortController()
  let micro: MediaStream | undefined
  let grabadora: MediaRecorder | undefined
  let reloj: ReturnType<typeof setInterval> | undefined
  let desconectar = () => {}
  let cerrada = false
  const c = medidor ??= new AudioContext()
  c.resume().catch(() => {})

  /** Suelta el micrófono: con él abierto, el iPhone baja el volumen de la respuesta. */
  const soltar = () => {
    clearInterval(reloj)
    desconectar()
    micro?.getTracks().forEach((x) => x.stop())
    c.suspend().catch(() => {})
  }
  const descartar = () => {
    cerrada = true
    corte.abort()
    if (grabadora) grabadora.onstop = null
    soltar()
  }
  const cerrar = (error?: string) => {
    if (cerrada) return
    descartar()
    if (error) alFallar(error)
    alCerrar(!!micro)
  }

  const entender = async (audio: Blob) => {
    soltar()
    if (!audio.size) return cerrar("servidor")
    try {
      const r = await fetch("/api/ai/oir", {
        method: "POST", headers: { "Content-Type": audio.type }, body: audio, signal: corte.signal,
      })
      if (r.status !== 200) return cerrar("servidor")
      const { texto } = (await r.json()) as { texto: string }
      if (cerrada) return
      if (!texto) return cerrar("no-speech")
      alOir(texto)
      cerrar()
    } catch { cerrar("network") }
  }

  const terminar = () => {
    if (!grabadora) return cerrar()
    if (grabadora.state === "inactive") return
    clearInterval(reloj)
    grabadora.stop()
    alEntender()
  }

  /** Mira el volumen para saber cuándo terminó de hablar. */
  const medir = (m: MediaStream) => {
    const oreja = c.createAnalyser()
    oreja.fftSize = 2048
    const fuente = c.createMediaStreamSource(m)
    fuente.connect(oreja)
    desconectar = () => fuente.disconnect()
    const muestras = new Float32Array(oreja.fftSize)
    const detectar = crearDetector()
    const empezo = performance.now()
    reloj = setInterval(() => {
      const van = performance.now() - empezo
      if (van > TOPE_MS) return terminar()
      // Si el navegador no deja medir, se manda tocando el botón.
      if (c.state !== "running") return void c.resume().catch(() => {})
      oreja.getFloatTimeDomainData(muestras)
      const volumen = Math.sqrt(muestras.reduce((s, x) => s + x * x, 0) / muestras.length)
      alMedir(Math.min(1, volumen * 8))
      const { hablo, callado } = detectar(volumen, van)
      if (hablo ? callado > SILENCIO_MS : van > SIN_VOZ_MS) {
        if (hablo) terminar()
        else cerrar("no-speech")
      }
    }, CADA_MS)
  }

  const abrir = async () => {
    try {
      const m = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      micro = m
      if (cerrada) return soltar()
      const g = grabadora = new MediaRecorder(m, { mimeType: formato(), audioBitsPerSecond: 48_000 })
      const partes: Blob[] = []
      g.ondataavailable = (e) => { partes.push(e.data) }
      g.onstop = () => { void entender(new Blob(partes, { type: g.mimeType })) }
      g.start()
      medir(m)
    } catch (e) {
      cerrar((e as Error).name === "NotAllowedError" ? "not-allowed" : "audio-capture")
    }
  }
  void abrir()

  return { terminar, descartar, contar: () => {} }
}
