import { NextRequest, NextResponse } from "next/server"

import { COOKIE_SESION, destinoDelLogin } from "@/lib/api/sesion"

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const destino = destinoDelLogin(body?.email)
    const res = await fetch(`${destino.api}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Error al iniciar sesión" },
        { status: res.status }
      )
    }
    const token = data.access_token
    if (!token) {
      return NextResponse.json({ error: "No se recibió token" }, { status: 500 })
    }
    // La copia de demostración es otra versión del sistema: se entra cargando la
    // página de nuevo, no navegando dentro de ésta.
    const recargar = destino.demo && !!process.env.DEMO_WEB_URL
    const response = NextResponse.json({ ok: true, ...(recargar && { recargar }) })
    response.cookies.set(COOKIE_SESION, destino.cookie(token), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7, // 7 días
      path: "/",
    })
    return response
  } catch (e) {
    console.error("Login error:", e)
    return NextResponse.json({ error: "Error de conexión" }, { status: 500 })
  }
}
