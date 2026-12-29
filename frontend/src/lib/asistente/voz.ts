/**
 * La voz y el oído de ElevenLabs para el asistente. La voz se cobra por letra y el
 * oído por tiempo grabado, en una cuenta aparte de la de Claude. Si no están
 * configurados o fallan, quedan la voz y el dictado del navegador, que son gratis.
 *
 *   ELEVENLABS_API_KEY   la clave de la cuenta, con permiso de «Text to Speech» y
 *                        de «Speech to Text»
 *   ELEVENLABS_VOICE_ID  qué voz (en ElevenLabs: Voices → la voz → «Copy voice ID»)
 */

/** El rápido: pensado para conversar, y sabe español. */
const MODELO = "eleven_v4_turbo"
/** Lo que entra en un minuto y medio hablando. Más que eso se lee, no se escucha. */
const LETRAS = 1200

/** Corta en el final de una oración, no en el medio de una palabra. */
export function recortar(texto: string, maximo = LETRAS): string {
  const t = texto.trim()
  if (t.length <= maximo) return t
  const parte = t.slice(0, maximo)
  const fin = Math.max(parte.lastIndexOf(". "), parte.lastIndexOf(".\n"), parte.lastIndexOf("\n"))
  return fin > 0 ? parte.slice(0, fin + 1).trim() : parte.slice(0, parte.lastIndexOf(" ")).trim()
}

/** El oído: el que mejor entiende español. */
const MODELO_OIDO = "scribe_v3"

export const hayOido = () => !!process.env.ELEVENLABS_API_KEY

/** Lo que se dijo en el audio; vacío si no había nadie hablando, null si falló. */
export async function pasarATexto(audio: Blob, senal: AbortSignal): Promise<string | null> {
  const datos = new FormData()
  datos.set("model_id", MODELO_OIDO)
  datos.set("language_code", "es")
  datos.set("numbers_format", "digits") // «orden 8», no «orden ocho»
  datos.set("tag_audio_events", "false")
  datos.set("file", audio, audio.type.includes("webm") ? "voz.webm" : "voz.m4a")
  const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! },
    body: datos,
    signal: AbortSignal.any([senal, AbortSignal.timeout(20_000)]),
  })
  if (r.ok) return String(((await r.json()) as { text?: string }).text ?? "").trim()
  console.error("ElevenLabs no pudo pasar la voz a texto:", r.status, (await r.text()).slice(0, 300))
  return null
}

export const hayVoz = () => !!process.env.ELEVENLABS_API_KEY && !!process.env.ELEVENLABS_VOICE_ID

export async function pedirVoz(texto: string, senal: AbortSignal): Promise<ReadableStream | null> {
  const r = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(process.env.ELEVENLABS_VOICE_ID!)}/stream?output_format=mp3_44100_64`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "xi-api-key": process.env.ELEVENLABS_API_KEY! },
      body: JSON.stringify({ text: recortar(texto), model_id: MODELO, language_code: "es" }),
      signal: AbortSignal.any([senal, AbortSignal.timeout(15_000)]),
    },
  )
  if (r.ok && r.body) return r.body
  console.error("ElevenLabs contestó", r.status, (await r.text()).slice(0, 300))
  return null
}
