"use client"

import { useState, useEffect, Suspense } from "react"
import { MarcaAgua } from "@/components/marca-agua"
import { api } from "@/lib/api"
import { useRouter, useSearchParams } from "next/navigation"
import { LogoMark } from "@/components/logo-mark"
import { Eye, EyeOff, Loader2, AlertCircle, ArrowRight } from "lucide-react"

/**
 * Login — rediseño 2027: a la izquierda una tarjeta hero (gradiente azul de
 * marca) con el wordmark, el titular y dos datos de la empresa; a la derecha
 * la tarjeta del formulario, con campos de 60px pensados para usuarios mayores.
 * En celular queda sólo el wordmark y el formulario.
 */

// ── Formulario ────────────────────────────────────────────────────────────────
function LoginForm() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()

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
      router.push("/")
      router.refresh()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      setError(
        message === "Credenciales incorrectas"
          ? "Email o contraseña incorrectos. Verificá tus credenciales e intentá de nuevo."
          : message
      )
    } finally {
      setLoading(false)
    }
  }

  const fieldCls =
    "w-full h-[3.75rem] rounded-2xl border-2 border-transparent bg-subtle px-5 text-[1.125rem] font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground outline-none transition-all focus:border-primary focus:bg-card focus:ring-4 focus:ring-primary/15"
  const labelCls = "mb-2 block text-[0.9375rem] font-bold text-foreground-2"

  return (
    <div className="w-full max-w-[480px]">
      <div className="rounded-3xl bg-card p-7 shadow-card sm:p-10">
        <h1 className="font-display text-[2.125rem] font-bold leading-tight tracking-tight text-foreground sm:text-[2.375rem]">
          Buen día
        </h1>
        <p className="mt-2 text-[1.0625rem] text-foreground-2">Entrá con tu cuenta para abrir el sistema.</p>

        {sessionExpired && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl bg-warn-soft p-4 text-[1rem] font-semibold leading-snug text-warn" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <span>Tu sesión expiró. Ingresá de nuevo para continuar.</span>
          </div>
        )}

        {error && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl bg-bad-soft p-4 text-[1rem] font-semibold leading-snug text-bad" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-7 space-y-5" noValidate>
          <div>
            <label htmlFor="login-email" className={labelCls}>Email</label>
            <input
              id="login-email" name="email" type="email" autoComplete="email" required spellCheck={false}
              value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@etiplast.com" className={fieldCls}
            />
          </div>

          <div>
            <label htmlFor="login-password" className={labelCls}>Contraseña</label>
            <div className="relative">
              <input
                id="login-password" name="password" type={showPassword ? "text" : "password"}
                autoComplete="current-password" required
                value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••" className={`${fieldCls} pr-14`}
              />
              <button
                type="button" onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-2 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-foreground-2 transition-colors hover:bg-card hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[1rem] font-bold text-foreground">
            <input type="checkbox" defaultChecked className="size-[1.375rem] rounded-md accent-primary" />
            Recordarme
          </label>

          <button
            type="submit" disabled={loading}
            className="flex h-[3.75rem] w-full items-center justify-center gap-2.5 rounded-full bg-primary text-[1.1875rem] font-bold text-primary-foreground transition hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-60"
          >
            {loading ? (
              <><Loader2 className="h-5 w-5 animate-spin" />Ingresando…</>
            ) : (
              <>Entrar al sistema<ArrowRight className="h-5 w-5" strokeWidth={2.6} /></>
            )}
          </button>
        </form>
      </div>

      <p className="mt-6 text-center text-[0.875rem] text-muted-foreground">
        Etiplast ERP · © {new Date().getFullYear()} · Todos los derechos reservados
      </p>
    </div>
  )
}

function Wordmark({ onHero = false }: { onHero?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark className={`size-12 ${onHero ? "text-white" : "text-brand dark:text-white"}`} />
      <span className={`font-brand text-[1.875rem] font-bold lowercase leading-none tracking-tight ${onHero ? "text-white" : "text-foreground"}`}>
        etiplast
      </span>
    </div>
  )
}

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-background text-foreground lg:grid-cols-[1.05fr_1fr]">
      {/* Hero de marca a sangre (sin tarjeta): de borde a borde y de arriba a abajo.
          En celular queda como banda superior con wordmark + titular. */}
      <section className="bg-hero relative isolate flex flex-col justify-between gap-10 overflow-hidden p-7 text-white sm:p-10 lg:p-14">
        <MarcaAgua />
        <Wordmark onHero />

        <div>
          <h2 className="font-display text-5xl font-bold leading-[0.95] tracking-tight sm:text-7xl lg:text-[5rem] xl:text-[6rem]">
            La planta,<br />en <span className="text-etiplast-500">una sola</span><br />pantalla.
          </h2>
          <p className="mt-6 hidden max-w-[46ch] text-[1.1875rem] leading-relaxed text-white/80 lg:block">
            Clientes, presentaciones, órdenes de trabajo y stock — todo el circuito de Etiplast, ordenado y al alcance de un click.
          </p>
        </div>

      </section>

      {/* Formulario */}
      <section className="flex flex-col items-center justify-center px-4 py-8 sm:px-8 lg:py-12">
        <Suspense fallback={<div className="h-[32.5rem] w-full max-w-[480px] animate-pulse rounded-3xl bg-card" />}>
          <LoginForm />
        </Suspense>
      </section>
    </div>
  )
}
