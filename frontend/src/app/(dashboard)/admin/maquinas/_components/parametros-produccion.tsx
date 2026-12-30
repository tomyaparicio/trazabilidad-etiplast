"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Check, Loader2 } from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import { api } from "@/lib/api"
import type { Parametro } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

/**
 * Los parámetros de producción que el administrador cambia sin tocar código.
 *
 * Micronaje de la orden nueva, turnos de planta, umbral de riesgo y plazos de
 * referencia por etapa. Se dibuja a partir de lo que devuelve el backend, así que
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
    <section className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card">
      <h2 className="mb-4 font-display text-[1.375rem] font-bold text-foreground">Parámetros de producción</h2>

      {error && <p role="alert" className="text-[0.9375rem] font-semibold text-bad">{error}</p>}
      {!error && parametros === null && (
        <div className="grid gap-3.5 md:grid-cols-2">
          <AvisoCargando>Cargando los parámetros…</AvisoCargando>
          <div className="space-y-2.5 rounded-[1.25rem] bg-subtle p-4">
            <Skeleton className="h-4 w-2/5 rounded-full" />
            <Skeleton className="h-3.5 w-full rounded-full" />
            <Skeleton className="h-3.5 w-3/5 rounded-full" />
            <div className="flex justify-between gap-3 pt-1.5">
              <Skeleton className="h-11 w-24 rounded-full" />
              <Skeleton className="h-11 w-28 rounded-full" />
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-3.5 md:grid-cols-2">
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
    <div className="flex flex-col gap-3 rounded-[1.25rem] bg-subtle p-4">
      <div>
        <label htmlFor={id} className="block text-base font-bold text-foreground">
          {parametro.nombre}
        </label>
        <p className="mt-0.5 text-sm text-foreground-2">{parametro.ayuda}</p>
      </div>

      <form
        className="flex flex-wrap items-start justify-between gap-3"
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
              className="w-28 bg-card text-right text-[1.0625rem] font-bold"
            />
            <span className="text-base font-bold text-foreground">{parametro.unidad}</span>
          </div>
          <p id={`${id}-aviso`} className="mt-1 text-sm font-semibold text-bad empty:hidden">
            {problema || errorServidor}
          </p>
        </div>
        <Button type="submit" variant="outline" className="shadow-none" disabled={!cambio || guardando}>
          {guardando ? <Loader2 className="animate-spin" /> : <><Check />Guardar</>}
        </Button>
      </form>
    </div>
  )
}
