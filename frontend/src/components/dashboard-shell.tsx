"use client"

import { Fragment, useCallback, useEffect, useState } from "react"
import { Toaster } from "sonner"
import { TopNav } from "@/components/top-nav"
import { BotonAsistente } from "@/components/asistente/boton-asistente"
import { PanelAsistente } from "@/components/asistente/panel-asistente"
import { loQueSePierde } from "@/lib/sin-guardar"
import { AccesorioSeguro } from "@/components/accesorio-seguro"
import { useTheme } from "@/components/theme-provider"
import { PermisosProvider } from "@/components/permisos-provider"
import { RouteGuard } from "@/components/route-guard"

interface DashboardShellProps {
  userEmail?: string
  userName?: string
  userRole?: string
  /** Apagado en la demostración: cada pregunta gasta crédito de verdad. */
  conAsistente?: boolean
  children: React.ReactNode
}

export function DashboardShell({ userEmail, userName, userRole, conAsistente = true, children }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [asistente, setAsistente] = useState(false)
  /** Sube cuando el asistente guarda algo: la pantalla de abajo se vuelve a cargar. */
  const [version, setVersion] = useState(0)
  const themeCtx = useTheme()

  const cerrarAsistente = useCallback(() => setAsistente(false), [])
  const alGuardar = useCallback(() => {
    // Con algo a medio cargar no: recargar borraría lo que escribieron.
    if (!loQueSePierde()) setVersion((v) => v + 1)
  }, [])

  // Ctrl + Espacio abre y cierra el asistente desde cualquier pantalla.
  useEffect(() => {
    if (!conAsistente) return
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space") { e.preventDefault(); setAsistente((v) => !v) }
    }
    document.addEventListener("keydown", tecla)
    return () => document.removeEventListener("keydown", tecla)
  }, [conAsistente])

  return (
    <PermisosProvider userRole={userRole}>
    <div className="flex h-screen flex-col bg-background text-foreground">
      <RouteGuard />
      <TopNav
        userName={userName}
        userEmail={userEmail}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Fragment key={version}>{children}</Fragment>
      </div>

      {/* Aislado: si el asistente se rompe, se apaga solo y el ERP sigue. */}
      {conAsistente && (
        <AccesorioSeguro nombre="asistente">
          {!asistente && <BotonAsistente abrir={() => setAsistente(true)} />}
          <PanelAsistente abierto={asistente} cerrar={cerrarAsistente} alGuardar={alGuardar} />
        </AccesorioSeguro>
      )}
      <Toaster
        richColors
        position="top-right"
        theme={themeCtx?.theme ?? "light"}
        toastOptions={{
          style: {
            borderRadius: "0.75rem",
            fontFamily: "var(--font-dm-sans), sans-serif",
          },
        }}
      />
    </div>
    </PermisosProvider>
  )
}
