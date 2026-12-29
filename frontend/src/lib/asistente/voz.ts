/**
 * La voz de ElevenLabs para las respuestas del asistente. Se cobra por letra, en
 * una cuenta aparte de la de Claude. Si no está configurada o falla, la pantalla
 * lee con la voz del navegador, que es gratis: el asistente nunca queda mudo.
 *
 *   ELEVENLABS_API_KEY   la clave de la cuenta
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
