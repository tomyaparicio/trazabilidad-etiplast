import { NextResponse } from "next/server"
import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion } from "@/lib/api/sesion"

export async function GET() {
  const sesion = leerSesion((await cookies()).get(COOKIE_SESION)?.value)

  if (!sesion) {
    return NextResponse.json({ detail: "No autorizado" }, { status: 401 })
  }

  try {
    const res = await fetch(`${sesion.api}/auth/me`, {
      headers: { Authorization: `Bearer ${sesion.token}` },
      cache: "no-store",
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return NextResponse.json(data, { status: res.status })
    }
    return NextResponse.json(data)
  } catch {
    return NextResponse.json({ detail: "Error de conexión con el servidor" }, { status: 500 })
  }
}
