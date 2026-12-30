import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion } from "@/lib/api/sesion"
import { abrirSesion } from "@/lib/asistente/servidor"
import { hayOido, pasarATexto } from "@/lib/asistente/voz"

export const maxDuration = 30

/** Un minuto grabado pesa mucho menos: más que esto no salió de la pantalla. */
const MAXIMO = 4_000_000

/** Lo que la persona dijo, en texto. 204: no está contratado, que dicte el navegador. */
export async function POST(request: NextRequest) {
  if (!hayOido()) return new NextResponse(null, { status: 204 })
  const tipo = request.headers.get("content-type") ?? ""
  if (!tipo.startsWith("audio/")) return NextResponse.json({ error: "Falta el audio." }, { status: 400 })
  if (Number(request.headers.get("content-length")) > MAXIMO) return NextResponse.json({ error: "El audio es demasiado largo." }, { status: 413 })

  try {
    // Con la sesión comprobada contra el sistema: cada audio gasta crédito.
    const web = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
    // La demostración no gasta la voz contratada: que dicte el navegador.
    if (web?.demo) return new NextResponse(null, { status: 204 })
    if (!web || !(await abrirSesion(web))) return NextResponse.json({ error: "Tu sesión venció." }, { status: 401 })
    const audio = await request.arrayBuffer()
    if (!audio.byteLength || audio.byteLength > MAXIMO) return NextResponse.json({ error: "El audio no sirve." }, { status: 400 })
    const texto = await pasarATexto(new Blob([audio], { type: tipo }), request.signal)
    if (texto !== null) return NextResponse.json({ texto }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    if (!request.signal.aborted) console.error("El oído del asistente falló:", e)
  }
  return NextResponse.json({ error: "No pudimos entender el audio." }, { status: 502 })
}
