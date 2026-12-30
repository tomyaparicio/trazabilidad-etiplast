import { cookies } from "next/headers"
import { DashboardShell } from "@/components/dashboard-shell"
import { COOKIE_SESION, leerSesion } from "@/lib/api/sesion"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const sesion = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
  const token = sesion?.token

  let userEmail: string | undefined
  let userRole: string | undefined
  let userName: string | undefined

  try {
    if (token) {
      // Decodimos el JWT localmente — sin llamada al backend en cada carga
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString())
      userEmail = payload.sub
      userRole  = payload.role
      const parts = [payload.nombre, payload.apellido].filter(Boolean)
      if (parts.length > 0) userName = parts.join(" ")
    }
  } catch { /* ignorar si el token es inválido */ }

  return (
    <DashboardShell userEmail={userEmail} userRole={userRole} userName={userName} conAsistente={!sesion?.demo}>
      <main className="flex-1 overflow-auto min-w-0">
        {children}
        {/* Aire al final, para que el botón del asistente no tape lo último de la página. */}
        <div aria-hidden className="h-20 print:hidden" />
      </main>
    </DashboardShell>
  )
}
