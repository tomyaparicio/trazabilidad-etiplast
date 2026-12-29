/**
 * El oído del asistente: cuándo terminó de hablar la persona, y si lo que se oye
 * mientras el asistente habla es la persona o es su propia voz.
 *
 * El dictado del navegador corta en la primera pausa: quien piensa en voz alta
 * («cargame una orden para… eh…») queda por la mitad. En la computadora se lo deja
 * abierto y se espera un silencio de verdad. En el celular se graba
 * (`grabadora.ts`); si no se puede, queda el dictado y decide el teléfono, porque
 * ahí el modo abierto repite palabras.
 */

type Resultados = ArrayLike<ArrayLike<{ transcript: string }>>
type Reconocedor = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: Resultados }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onaudiostart: (() => void) | null
  start: (pista?: MediaStreamTrack) => void
  stop: () => void
  abort: () => void
}
type Clase = new () => Reconocedor

/** Silencio después de una frase que puede estar terminada. */
const FIN_MS = 1700
/** Silencio cuando quedó colgada: «para…», «de…», «eh…». */
const COLGADA_MS = 3500
/** Lo que se espera a que diga la primera palabra. */
const SIN_VOZ_MS = 9000
/** Safari a veces no avisa que terminó: pasado esto se da por cerrado, o el micrófono quedaría «ocupado». */
const CIERRE_MS = 2000

const COLGADA = /(^|\s)(a|al|con|de|del|desde|e|eh|el|en|entre|este|hasta|la|las|lo|los|mi|número|o|para|pero|por|porque|que|si|sin|sobre|su|un|una|unas|unos|y)$/i

export const cuantoEsperar = (texto: string) => (COLGADA.test(texto.trim()) ? COLGADA_MS : FIN_MS)

const juntar = (r: Resultados) => Array.from(r, (x) => x[0].transcript).join(" ").replace(/\s+/g, " ").trim()

/** La palabra pelada, para comparar: sin mayúsculas, acentos ni signos. */
const pelar = (p: string) => p.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "")
const pelarTodo = (t: string) => t.split(/\s+/).map(pelar).filter(Boolean)

/** Con una alcanza para que se calle. */
const FRENA = new Set(["para", "pare", "espera", "esperate", "basta", "callate", "silencio", "momento", "alto", "stop"])
const CORTA = new Set([...FRENA, "no", "che", "dale", "escucha", "escuchame", "perdon", "disculpa"])

/** Le pidió que se calle y nada más: no hay nada para mandar. */
export const soloFrena = (texto: string) => {
  const p = pelarTodo(texto)
  return p.length > 0 && p.every((x) => FRENA.has(x) || x === "un" || x === "ya") && p.some((x) => FRENA.has(x))
}

/** Cuántas palabras seguidas de `p`, desde `i`, están así de seguidas en lo que ella dijo. */
function repetidas(p: string[], i: number, dicho: string[]): number {
  let mejor = 0
  for (let d = 0; d < dicho.length; d++) {
    let n = 0
    while (i + n < p.length && d + n < dicho.length && p[i + n] === dicho[d + n]) n++
    if (n > mejor) mejor = n
  }
  return mejor
}

/**
 * Saca de lo que se oyó la voz del propio asistente que entra por el micrófono: tres
 * palabras seguidas iguales a las que está diciendo son un eco. `interrumpe` si en lo
 * que queda hay alguien hablando: una palabra de corte, o dos juntas que ella no dijo.
 * `alguien` pide menos, una sola palabra que ella no dijo: alcanza cuando ya terminó.
 */
export function sinEco(oido: string, dicho: string): { texto: string; interrumpe: boolean; alguien: boolean } {
  const crudas = oido.split(/\s+/).filter((x) => pelar(x))
  const p = crudas.map(pelar)
  const d = pelarTodo(dicho)
  const suyas = new Set(d)
  const quedan: string[] = []
  let nuevas = 0
  let interrumpe = false
  let alguien = false
  let huboEco = false
  for (let i = 0; i < p.length;) {
    const n = repetidas(p, i, d)
    if (n >= 3) { i += n; nuevas = 0; huboEco = true; continue }
    // Pegada al eco, una palabra suelta de ella o un número son migas del mismo eco.
    if (huboEco && !quedan.length && (suyas.has(p[i]) || /^\d+$/.test(p[i]))) { i++; continue }
    quedan.push(crudas[i])
    if (!suyas.has(p[i])) {
      if (CORTA.has(p[i])) interrumpe = true
      // Un número suelto puede ser ella: dice «tres» y el dictado escribe «3».
      if (p[i] === "si" || (p[i].length > 2 && !/^\d+$/.test(p[i]))) alguien = true
      if (p[i].length > 2 && !/^\d+$/.test(p[i]) && ++nuevas >= 2) interrumpe = true
    }
    i++
  }
  return { texto: quedan.join(" "), interrumpe, alguien: alguien || interrumpe }
}

export function claseDeDictado(): Clase | undefined {
  const v = window as unknown as { SpeechRecognition?: Clase; webkitSpeechRecognition?: Clase }
  return v.SpeechRecognition ?? v.webkitSpeechRecognition
}

export const esCelular = () => /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/**
 * ¿Puede escuchar mientras habla? Hace falta pasarle al dictado un micrófono sin eco;
 * si el navegador ignorara ese micrófono, se escucharía a sí misma. Los que tienen
 * `available` ya lo aceptan.
 */
export const puedeOirHablando = () => {
  const C = claseDeDictado()
  return !!C && "available" in C && !esCelular() && !!navigator.mediaDevices?.getUserMedia
}

/** El micrófono sin la voz que sale por los parlantes. Sin permiso ya dado no pregunta: devuelve null. */
export async function microfonoSinEco(): Promise<MediaStream | null> {
  try {
    const permiso = await navigator.permissions.query({ name: "microphone" as PermissionName })
    if (permiso.state !== "granted") return null
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch { return null }
}

export interface Oido {
  /** Cierra y entrega lo que entendió. */
  terminar: () => void
  /** Cierra y lo tira. */
  descartar: () => void
  /** Vuelve a contar el silencio: para cuando recién ahora importa cuándo termina. */
  contar: () => void
}

interface Opciones {
  pista?: MediaStreamTrack
  /** Cambió lo que se entendió. Devuelve lo que vale: con eso se decide si terminó. */
  alOir: (oido: string) => string
  alFallar: (error: string) => void
  /** `abrio`: el micrófono llegó a abrirse. */
  alCerrar: (abrio: boolean) => void
  /** Mientras no, el silencio no lo cierra. */
  cuentaSilencio: () => boolean
}

/** Abre el dictado. Tira un error si el navegador no lo deja arrancar. */
export function abrirOido({ pista, alOir, alFallar, alCerrar, cuentaSilencio }: Opciones): Oido {
  const r = new (claseDeDictado()!)()
  let texto = ""
  let palabras = ""
  let abrio = false
  let reloj: ReturnType<typeof setTimeout> | undefined

  const callado = () => { r.onresult = r.onerror = r.onend = r.onaudiostart = null }
  const cerrar = () => {
    clearTimeout(reloj)
    callado()
    alCerrar(abrio)
  }
  const terminar = () => {
    clearTimeout(reloj)
    r.stop()
    reloj = setTimeout(cerrar, CIERRE_MS)
  }
  const contar = () => {
    clearTimeout(reloj)
    if (!cuentaSilencio()) return
    reloj = setTimeout(() => {
      if (texto) return terminar()
      callado()
      r.abort()
      alFallar("no-speech")
      cerrar()
    }, !texto ? SIN_VOZ_MS : r.continuous ? cuantoEsperar(texto) : 2 * COLGADA_MS)
  }

  r.lang = "es-AR"
  r.interimResults = true
  r.continuous = !esCelular()
  r.onaudiostart = () => { abrio = true; contar() }
  r.onresult = (e) => {
    const oido = juntar(e.results)
    texto = alOir(oido)
    // El dictado corrige comas y mayúsculas cuando ya se calló: eso no es seguir hablando.
    const ahora = pelarTodo(oido).join("")
    if (ahora !== palabras) contar()
    palabras = ahora
  }
  r.onerror = (e) => { if (e.error !== "aborted") alFallar(e.error) }
  r.onend = cerrar
  if (pista) r.start(pista)
  else r.start()

  return {
    contar,
    terminar,
    descartar: () => {
      clearTimeout(reloj)
      callado()
      r.abort()
    },
  }
}
