"use client"

import { useState } from "react"
import { Toaster } from "sonner"
import { TopNav } from "@/components/top-nav"
import { VoiceAgent } from "@/components/voice-agent"
import { AiAssistant } from "@/components/ai-assistant"
import { CommandPalette } from "@/components/command-palette"
import { AccesorioSeguro } from "@/components/accesorio-seguro"
import { useTheme } from "@/components/theme-provider"
import { PermisosProvider } from "@/components/permisos-provider"
import { RouteGuard } from "@/components/route-guard"

interface DashboardShellProps {
  userEmail?: string
  userName?: string
  userRole?: string
  children: React.ReactNode
}

export function DashboardShell({ userEmail, userName, userRole, children }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  // Botón del dock oculto por pedido del usuario; los asistentes se invocan
  // por voz ("Hola Eti") o Ctrl+Espacio. Volver a un useState si se re-muestra.
  const aiDockOpen = false
  const themeCtx = useTheme()
  const isAdmin = userRole === "admin"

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
        {children}
      </div>

      {/* ── IA sin botón flotante a la vista: los asistentes quedan montados
           pero ocultos. El micrófono aparece solo al invocarlo ("Hola Eti" o
           Ctrl+Espacio); el estado del dock queda por si se vuelve a mostrar. ── */}
      {/* Cada accesorio, aislado: si uno se rompe, se apaga solo y el ERP sigue. */}
      <AccesorioSeguro nombre="agente de voz"><VoiceAgent dockOpen={aiDockOpen} /></AccesorioSeguro>
      <AccesorioSeguro nombre="asistente"><AiAssistant dockOpen={aiDockOpen} /></AccesorioSeguro>
      <AccesorioSeguro nombre="paleta de comandos"><CommandPalette isAdmin={isAdmin} /></AccesorioSeguro>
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
