"use client"

import { useState, useEffect, useSyncExternalStore, Suspense } from "react"
import { api } from "@/lib/api"
import { useRouter, useSearchParams } from "next/navigation"
import { LogoMark } from "@/components/logo-mark"
import { Eye, EyeOff, Loader2, AlertCircle, ArrowRight, Mail, LockKeyhole, ArrowBigUp } from "lucide-react"

/**
 * Login — rediseño 2027: una sola columna, centrada y tranquila.
 *
 * Lo abre todos los días gente de Etiplast que ya sabe qué es el sistema: no
 * hay nada que venderle, sólo tiene que entrar rápido. Por eso no hay titular
 * ni pantalla partida: arriba el logo de Etiplast grande (la marca es la
 * protagonista), abajo el formulario, todo en el medio para que la vista no
 * tenga que ir de un lado al otro. De fondo, el isotipo gigante en el azul de
 * las tarjetas, apenas visible, cortado por la esquina.
 *
 * Siempre en oscuro (`data-theme="dark"` en la raíz): es la puerta de entrada y
 * va con la marca, elija el usuario el tema que elija adentro.
 *
 * Letra grande a propósito: en monitores el ERP baja la base a ~13px
 * (globals.css), así que desde `xl` los tamaños suben para que se lea igual que
 * en el celular. Lo usa gente grande: por eso también los íconos en los campos,
 * el «Mostrar» con palabra, el aviso de mayúsculas y la ayuda de abajo.
 */

// ── Saludo según la hora ──────────────────────────────────────────────────────
// La página se arma al compilar: la hora del servidor no sirve. En el servidor
// no hay saludo y en el navegador se calcula con la hora de la compu.
function saludoPorHora(hora: number) {
  if (hora >= 5 && hora < 12) return "Buen día"
  if (hora >= 12 && hora < 20) return "Buenas tardes"
  return "Buenas noches"
}
const sinSuscripcion = () => () => {}
function useSaludo() {
  return useSyncExternalStore(
    sinSuscripcion,
    () => saludoPorHora(new Date().getHours()),
    () => null,
  )
}

// ── Formulario ────────────────────────────────────────────────────────────────
function LoginForm() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [mayusculas, setMayusculas] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()
  const saludo = useSaludo()

  useEffect(() => {
    if (searchParams.get("session") === "expired") {
      setSessionExpired(true)
      router.replace("/login", { scroll: false })
    }
  }, [searchParams, router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)
    try {
      const res = await api.auth.login(email, password)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || data.detail || "Error al iniciar sesión")
      }
      if (data.recargar) {
        window.location.assign("/")
        return
      }
      router.push("/")
      router.refresh()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      setError(
        message === "Credenciales incorrectas"
          ? "Email o contraseña incorrectos. Revisalos y probá de nuevo."
          : message
      )
    } finally {
      setLoading(false)
    }
  }

  const revisarMayusculas = (e: React.KeyboardEvent<HTMLInputElement>) =>
    setMayusculas(e.getModifierState("CapsLock"))

  const fieldCls =
    "peer w-full h-16 xl:h-[4.875rem] rounded-2xl border-2 border-border bg-card pl-14 pr-5 xl:pl-[4.25rem] xl:pr-6 text-[1.1875rem] xl:text-[1.5rem] font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground outline-none transition-colors hover:border-foreground-2/40 focus:border-primary focus:ring-4 focus:ring-primary/25"
  const iconCls =
    "pointer-events-none absolute left-4 top-1/2 size-6 -translate-y-1/2 text-muted-foreground transition-colors peer-focus:text-foreground xl:left-5 xl:size-7"
  const labelCls = "mb-2.5 block text-[1.0625rem] xl:text-[1.375rem] font-bold text-foreground"
  const avisoCls =
    "flex items-start gap-3 rounded-2xl p-4 xl:p-5 text-[1.0625rem] xl:text-[1.3125rem] font-semibold leading-snug"

  return (
    <div className="w-full max-w-[30rem] xl:max-w-[38rem]">
      <h1 className="min-h-[1.1em] font-display text-[2.5rem] font-bold leading-none tracking-tight text-foreground xl:text-[3.75rem]">
        {saludo ?? " "}
      </h1>
      <p className="mt-3 text-[1.1875rem] text-foreground-2 xl:text-[1.5rem]">
        Entrá con tu email y tu contraseña.
      </p>

      {(sessionExpired || error) && (
        <div className="mt-7 space-y-3">
          {sessionExpired && (
            <div className={`${avisoCls} bg-warn-soft text-warn`} role="alert">
              <AlertCircle className="mt-0.5 size-6 shrink-0" />
              <span>Tu sesión se cerró por tiempo. Entrá de nuevo para seguir.</span>
            </div>
          )}
          {error && (
            <div className={`${avisoCls} bg-bad-soft text-bad`} role="alert">
              <AlertCircle className="mt-0.5 size-6 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-6 xl:mt-10 xl:gap-7" noValidate>
        <div>
          <label htmlFor="login-email" className={labelCls}>Email</label>
          <div className="relative">
            <input
              id="login-email" name="email" type="email" autoComplete="email" required spellCheck={false}
              value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@etiplast.com" className={fieldCls}
            />
            <Mail className={iconCls} aria-hidden />
          </div>
        </div>

        <div>
          <label htmlFor="login-password" className={labelCls}>Contraseña</label>
          <div className="relative">
            <input
              id="login-password" name="password" type={showPassword ? "text" : "password"}
              autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)}
              onKeyDown={revisarMayusculas} onKeyUp={revisarMayusculas} onBlur={() => setMayusculas(false)}
              aria-describedby={mayusculas ? "login-mayusculas" : undefined}
              className={`${fieldCls} pr-36! xl:pr-44!`}
            />
            <LockKeyhole className={iconCls} aria-hidden />
            <button
              type="button" onClick={() => setShowPassword(!showPassword)}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 flex h-12 -translate-y-1/2 items-center gap-2 rounded-xl px-3.5 text-[1.0625rem] font-bold text-foreground-2 transition-colors hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 xl:right-3 xl:h-14 xl:px-4 xl:text-[1.3125rem]"
            >
              {showPassword ? <EyeOff className="size-6 xl:size-7" /> : <Eye className="size-6 xl:size-7" />}
              {showPassword ? "Ocultar" : "Mostrar"}
            </button>
          </div>
          {mayusculas && (
            <p id="login-mayusculas" className="mt-2.5 flex items-center gap-2 text-[1.0625rem] font-bold text-warn xl:text-[1.3125rem]" role="status">
              <ArrowBigUp className="size-6 shrink-0 xl:size-7" aria-hidden />
              Tenés las mayúsculas activadas.
            </p>
          )}
        </div>

        <button
          type="submit" disabled={loading}
          className="mt-3 flex h-16 w-full items-center justify-center gap-3 rounded-full bg-primary text-[1.25rem] font-bold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:pointer-events-none disabled:opacity-60 xl:h-[4.875rem] xl:text-[1.625rem]"
        >
          {loading ? (
            <><Loader2 className="size-6 animate-spin xl:size-7" />Entrando…</>
          ) : (
            <>Entrar al sistema<ArrowRight className="size-6 xl:size-7" strokeWidth={2.6} /></>
          )}
        </button>
      </form>

      <p className="mt-8 text-[1.0625rem] leading-relaxed text-foreground-2 xl:mt-10 xl:text-[1.3125rem]">
        ¿No podés entrar? Pedile a un administrador que te ponga una contraseña nueva.
      </p>
    </div>
  )
}

function Wordmark() {
  return (
    <div className="flex items-center gap-3.5 xl:gap-4">
      <LogoMark className="size-14 text-white xl:size-[5.5rem]" />
      <span className="font-brand text-[2.5rem] font-bold lowercase leading-none tracking-tight text-white xl:text-[4rem]">
        etiplast
      </span>
    </div>
  )
}

export default function LoginPage() {
  return (
    <div
      data-theme="dark"
      className="relative isolate flex min-h-dvh flex-col items-center justify-center overflow-clip bg-background px-6 py-12 text-foreground sm:px-10"
    >
      {/* El isotipo gigante de fondo, apenas visible (mismo azul que las
          tarjetas), cortado por la esquina de abajo a la derecha. */}
      <LogoMark className="login-aparece pointer-events-none absolute -bottom-[12rem] -right-[12rem] -z-10 size-[30rem] bg-subtle sm:-bottom-[16rem] sm:-right-[14rem] sm:size-[44rem] lg:-bottom-[38vh] lg:-right-[32vh] lg:size-[115vh]" />

      <main className="w-full max-w-[30rem] xl:max-w-[38rem]">
        <Wordmark />
        <div className="mt-12 xl:mt-16">
          <Suspense fallback={<div className="h-[34rem]" />}>
            <LoginForm />
          </Suspense>
        </div>
      </main>
    </div>
  )
}
