"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Camera, Expand, Loader2, Trash2 } from "lucide-react"

import { api } from "@/lib/api"
import { ApiError } from "@/lib/api/client"
import type { FotoEtiqueta } from "@/lib/api/types"
import { achicarFoto } from "@/lib/achicar-foto"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"

// Foto de la etiqueta de una presentación, como una tarjeta más del detalle
// (mismo fondo y redondeo que las medidas). Se monta con `key={producto.id}`:
// al cambiar de presentación arranca de cero y no muestra fotos de la anterior.

type Estado = "cargando" | "listo" | "sin-configurar" | "error"

// Botones sobre la foto: fondo oscuro translúcido para que se lean sobre cualquier imagen.
const sobreFoto =
  "inline-flex h-11 items-center gap-2 rounded-full bg-black/70 px-4 text-[0.9375rem] font-semibold text-white backdrop-blur-sm xl:text-base"

export function FotosEtiqueta({ clienteId, productoId, nombre, disabled, className }: {
  clienteId: number
  productoId: number
  /** Nombre de la presentación, para el texto alternativo y los títulos. */
  nombre: string
  disabled?: boolean
  className?: string
}) {
  const [fotos, setFotos] = useState<FotoEtiqueta[]>([])
  const [estado, setEstado] = useState<Estado>("cargando")
  const [elegida, setElegida] = useState(0)
  const [subiendo, setSubiendo] = useState(false)
  const [aBorrar, setABorrar] = useState<FotoEtiqueta | null>(null)
  const [ampliada, setAmpliada] = useState<FotoEtiqueta | null>(null)
  const elegir = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let vigente = true
    api.productos.fotos.list(clienteId, productoId)
      .then((f) => { if (vigente) { setFotos(f); setEstado("listo") } })
      .catch((e) => {
        if (!vigente) return
        setEstado(e instanceof ApiError && e.status === 503 ? "sin-configurar" : "error")
      })
    return () => { vigente = false }
  }, [clienteId, productoId])

  const subir = async (archivo: File | undefined) => {
    if (!archivo || subiendo) return
    setSubiendo(true)
    try {
      const achicada = await achicarFoto(archivo)
      const nueva = await api.productos.fotos.subir(clienteId, productoId, achicada)
      setFotos((f) => [...f, nueva])
      setElegida(fotos.length) // muestra la que se acaba de subir
      toast.success("Foto guardada")
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la foto")
    } finally {
      setSubiendo(false)
      // Permite volver a elegir el mismo archivo si falló.
      if (elegir.current) elegir.current.value = ""
    }
  }

  const borrar = async (foto: FotoEtiqueta) => {
    await api.productos.fotos.delete(clienteId, productoId, foto.id)
    setFotos((f) => f.filter((x) => x.id !== foto.id))
    setElegida(0)
    toast.success("Foto borrada")
  }

  const indice = Math.min(elegida, Math.max(fotos.length - 1, 0))
  const actual = fotos[indice]

  const abrirSelector = () => elegir.current?.click()
  const textoSubiendo = <><Loader2 className="h-5 w-5 animate-spin" />Subiendo foto…</>

  return (
    <section
      aria-labelledby={`fotos-${productoId}`}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-[1.125rem] bg-subtle p-3 sm:rounded-[1.375rem] sm:p-4",
        className,
      )}
    >
      {/* `image/*` en el celular ofrece la cámara además de la galería. */}
      <input
        ref={elegir}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => subir(e.target.files?.[0])}
      />

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 pl-1">
        <h4 id={`fotos-${productoId}`} className="font-display text-[1.125rem] font-bold text-foreground xl:text-[1.25rem]">
          Foto de la etiqueta
          {fotos.length > 1 && (
            <span className="font-sans text-[0.9375rem] font-semibold text-foreground-2 xl:text-[1.0625rem]"> · {indice + 1} de {fotos.length}</span>
          )}
        </h4>
        {estado === "listo" && fotos.length > 0 && (
          <Button
            variant="outline"
            onClick={abrirSelector}
            disabled={disabled || subiendo}
            className="h-11 gap-2 rounded-full border-border bg-card px-4 text-[0.9375rem] font-semibold xl:text-base"
          >
            {subiendo ? textoSubiendo : <><Camera className="h-5 w-5" />Agregar otra</>}
          </Button>
        )}
      </div>

      {estado === "cargando" && (
        <div className="aspect-[4/3] animate-pulse rounded-[1rem] bg-card" />
      )}

      {estado === "sin-configurar" && (
        <p className="flex flex-1 items-center rounded-[1rem] bg-card p-4 text-base text-foreground-2">
          Las fotos todavía no están configuradas en el servidor. Avisale al administrador.
        </p>
      )}

      {estado === "error" && (
        <p role="alert" className="flex flex-1 items-center rounded-[1rem] bg-bad-soft p-4 text-base font-semibold text-bad">
          No se pudieron cargar las fotos. Recargá la página para probar de nuevo.
        </p>
      )}

      {estado === "listo" && !actual && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[1rem] border-2 border-dashed border-border px-5 py-8 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-card">
            <Camera className="h-7 w-7 text-foreground-2" aria-hidden="true" />
          </span>
          <p className="text-lg font-bold text-foreground">Todavía no hay foto de esta etiqueta</p>
          <p className="max-w-[22rem] text-base text-foreground-2">
            Sacale una con el celular o elegila de la compu.
          </p>
          <Button
            onClick={abrirSelector}
            disabled={disabled || subiendo}
            className="mt-1 h-12 gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground"
          >
            {subiendo ? textoSubiendo : <><Camera className="h-5 w-5" />Subir foto</>}
          </Button>
        </div>
      )}

      {estado === "listo" && actual && (
        <>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAmpliada(actual)}
              aria-label={`Ver en grande la foto ${indice + 1} de ${nombre}`}
              className="group relative block w-full overflow-hidden rounded-[1rem] bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila"
            >
              {/* La misma foto, desenfocada, rellena los costados: la etiqueta se ve
                  entera (sin recortar) y la tarjeta no queda con franjas vacías. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2, cambia en cada carga */}
              <img
                src={actual.url}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl"
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2 */}
              <img
                src={actual.url}
                alt={`Etiqueta de ${nombre}, foto ${indice + 1}`}
                className="relative aspect-[4/3] max-h-[26rem] w-full object-contain drop-shadow-lg transition-transform duration-300 group-hover:scale-[1.02]"
              />
              <span className={cn(sobreFoto, "absolute bottom-3 left-3")}>
                <Expand className="h-4 w-4" aria-hidden="true" />Ver grande
              </span>
            </button>
            <button
              type="button"
              onClick={() => setABorrar(actual)}
              disabled={disabled}
              className={cn(
                sobreFoto,
                "absolute right-3 top-3 transition-colors hover:bg-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila disabled:opacity-40",
              )}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />Borrar
            </button>
          </div>

          {fotos.length > 1 && (
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Otras fotos de la etiqueta">
              {fotos.map((foto, i) => (
                <li key={foto.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setElegida(i)}
                    aria-label={`Mostrar la foto ${i + 1}`}
                    aria-pressed={i === indice}
                    className={cn(
                      "block h-16 w-16 overflow-hidden rounded-xl bg-card ring-2 ring-offset-2 ring-offset-subtle transition-opacity focus-visible:outline-none focus-visible:ring-lila",
                      i === indice ? "ring-lila" : "opacity-60 ring-transparent hover:opacity-100",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2 */}
                    <img src={foto.url} alt="" className="h-full w-full object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Foto a pantalla completa: para leer la etiqueta de cerca. */}
      <Dialog open={ampliada !== null} onOpenChange={(o) => { if (!o) setAmpliada(null) }}>
        <DialogContent className="sm:max-w-[min(90vw,72rem)]">
          <DialogTitle className="pr-12 font-display text-2xl font-bold">Etiqueta de {nombre}</DialogTitle>
          {ampliada && (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2
            <img
              src={ampliada.url}
              alt={`Etiqueta de ${nombre}`}
              className="max-h-[75dvh] w-full rounded-2xl bg-subtle object-contain"
            />
          )}
        </DialogContent>
      </Dialog>

      {aBorrar && (
        <ConfirmDialog
          open
          onOpenChange={(o) => { if (!o) setABorrar(null) }}
          title="¿Borrar esta foto?"
          description={
            <>
              Se borra la foto de la etiqueta de{" "}
              <span className="font-semibold text-foreground">{nombre}</span> y
              <span className="font-semibold text-foreground"> no se puede deshacer</span>.
            </>
          }
          confirmLabel="Sí, borrar"
          cancelLabel="No, volver"
          onConfirm={() => borrar(aBorrar)}
        />
      )}
    </section>
  )
}
