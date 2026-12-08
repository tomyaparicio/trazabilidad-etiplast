"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Loader2, SlidersHorizontal } from "lucide-react"
import { api } from "@/lib/api"
import type { Parametro } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

/**
 * Los parámetros de producción que el administrador cambia sin tocar código.
 *
 * Hoy es uno: con qué micronaje arranca una orden nueva (antes era un 60 fijo
 * en el formulario). Se dibuja a partir de lo que devuelve el backend, así que
 * un parámetro nuevo aparece acá solo, sin tocar esta pantalla.
 *
 * Los límites y si admite decimales vienen del backend: la pantalla valida con
 * la MISMA regla que el servidor, y avisa antes de mandar en vez de después.
 */
export function ParametrosProduccion() {
  const [parametros, setParametros] = useState<Parametro[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    let vigente = true
    api.parametros.list()
      .then((ps) => { if (vigente) setParametros(ps) })
      .catch(() => { if (vigente) setError("No se pudieron leer los parámetros.") })
    return () => { vigente = false }
  }, [])

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-2.5">
        <SlidersHorizontal className="h-5 w-5 text-gold" strokeWidth={2.4} />
        <h2 className="text-[17px] font-extrabold text-foreground">Parámetros de la orden de trabajo</h2>
      </div>

      {error && <p className="text-[15px] font-semibold text-destructive">{error}</p>}
      {!error && parametros === null && (
        <p className="flex items-center gap-2 text-[15px] text-foreground/85">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </p>
      )}

      <div className="flex flex-col gap-5">
        {parametros?.map((p) => (
          <FilaParametro
            key={p.clave}
            parametro={p}
            onGuardado={(nuevo) =>
              setParametros((ps) => ps?.map((x) => (x.clave === nuevo.clave ? nuevo : x)) ?? ps)
            }
          />
        ))}
      </div>
    </section>
  )
}

function FilaParametro({ parametro, onGuardado }: {
  parametro: Parametro
  onGuardado: (p: Parametro) => void
}) {
  const [texto, setTexto] = useState(String(parametro.valor))
  const [guardando, setGuardando] = useState(false)
  const [errorServidor, setErrorServidor] = useState("")

  const numero = texto.trim() === "" ? NaN : Number(texto.replace(",", "."))
  const problema =
    Number.isNaN(numero) ? "Escribí un número."
    : parametro.entero && !Number.isInteger(numero) ? "Tiene que ser un número entero."
    : numero < parametro.minimo || numero > parametro.maximo
      ? `Tiene que estar entre ${parametro.minimo} y ${parametro.maximo} ${parametro.unidad}.`
    : ""
  const cambio = !problema && numero !== parametro.valor

  const guardar = async () => {
    if (!cambio || guardando) return
    setGuardando(true)
    setErrorServidor("")
    try {
      const nuevo = await api.parametros.update(parametro.clave, numero)
      onGuardado(nuevo)
      setTexto(String(nuevo.valor))
      toast.success(`${nuevo.nombre}: ${nuevo.valor} ${nuevo.unidad}`)
    } catch (e) {
      setErrorServidor(e instanceof Error ? e.message : "No se pudo guardar.")
    } finally {
      setGuardando(false)
    }
  }

  const id = `parametro-${parametro.clave}`
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <div>
        <label htmlFor={id} className="block text-[15px] font-bold text-foreground">
          {parametro.nombre}
        </label>
        <p className="mt-0.5 text-[14px] text-foreground/80">{parametro.ayuda}</p>
      </div>

      <form
        className="flex items-start gap-2"
        onSubmit={(e) => { e.preventDefault(); guardar() }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Input
              id={id}
              type="number"
              inputMode={parametro.entero ? "numeric" : "decimal"}
              step={parametro.entero ? 1 : "any"}
              min={parametro.minimo}
              max={parametro.maximo}
              value={texto}
              onChange={(e) => { setTexto(e.target.value); setErrorServidor("") }}
              aria-invalid={problema ? true : undefined}
              aria-describedby={`${id}-aviso`}
              className="h-11 w-28 text-right text-[17px] font-bold md:text-[17px]"
            />
            <span className="text-[16px] font-bold text-foreground">{parametro.unidad}</span>
          </div>
          <p id={`${id}-aviso`} className="mt-1 min-h-[18px] text-[13px] font-semibold text-destructive">
            {problema || errorServidor}
          </p>
        </div>
        <Button
          type="submit"
          disabled={!cambio || guardando}
          className="h-11 rounded-xl bg-brand px-4 text-[14px] font-bold text-white hover:bg-brand-strong"
        >
          {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Guardar"}
        </Button>
      </form>
    </div>
  )
}
