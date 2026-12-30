import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion } from "@/lib/api/sesion"
import { abrirSesion } from "@/lib/asistente/servidor"
import { hayVoz, pedirVoz } from "@/lib/asistente/voz"

export const maxDuration = 30

/** Audio con la respuesta del asistente. 204: no hay voz contratada, que lea el navegador. */
export async function POST(request: NextRequest) {
  if (!hayVoz()) return new NextResponse(null, { status: 204 })
  const texto = ((await request.json().catch(() => null)) as { texto?: unknown } | null)?.texto
  if (typeof texto !== "string" || !texto.trim()) return NextResponse.json({ error: "Falta el texto." }, { status: 400 })

  try {
    // Con la sesión comprobada contra el sistema: cada audio gasta crédito.
    const web = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
    // La demostración no gasta la voz contratada: que lea el navegador.
    if (web?.demo) return new NextResponse(null, { status: 204 })
    if (!web || !(await abrirSesion(web))) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 })
    const audio = await pedirVoz(texto, request.signal)
    if (audio) return new NextResponse(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } })
  } catch (e) {
    if (!request.signal.aborted) console.error("La voz del asistente falló:", e)
  }
  return NextResponse.json({ error: "No pudimos generar la voz." }, { status: 502 })
}
