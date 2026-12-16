"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Camera, Expand, ExternalLink, FileText, Loader2, Plus, Trash2, Upload } from "lucide-react"

import { api } from "@/lib/api"
import { ApiError } from "@/lib/api/client"
import type { FotoEtiqueta } from "@/lib/api/types"
import { achicarFoto } from "@/lib/achicar-foto"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"

// Foto o PDF de la etiqueta de una presentación, como una tarjeta más del
// detalle (mismo fondo y redondeo que las medidas). Se monta con
// `key={producto.id}`: al cambiar de presentación arranca de cero y no muestra
// archivos de la anterior.

type Estado = "cargando" | "listo" | "sin-configurar" | "error"

// El proxy de Vercel corta en 4,5 MB. Las fotos se achican en el navegador; el
// PDF va tal cual, así que se avisa antes de subir en vez de esperar el error.
const MAX_PDF_BYTES = 4 * 1024 * 1024

const esPdf = (a: FotoEtiqueta) => a.content_type === "application/pdf"

function pesoLegible(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`
}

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
    // Algunos celulares entregan el PDF sin tipo: se reconoce también por el nombre.
    const pdf = archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name)
    try {
      if (pdf && archivo.size > MAX_PDF_BYTES) {
        throw new Error("El PDF pesa más de 4 MB. Guardalo más liviano y probá de nuevo.")
      }
      const cuerpo = pdf ? new Blob([archivo], { type: "application/pdf" }) : await achicarFoto(archivo)
      const nueva = await api.productos.fotos.subir(clienteId, productoId, cuerpo)
      setFotos((f) => [...f, nueva])
      setElegida(fotos.length) // muestra el que se acaba de subir
      toast.success(pdf ? "PDF guardado" : "Foto guardada")
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar el archivo")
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
    toast.success(esPdf(foto) ? "PDF borrado" : "Foto borrada")
  }

  const indice = Math.min(elegida, Math.max(fotos.length - 1, 0))
  const actual = fotos[indice]

  const abrirSelector = () => elegir.current?.click()
  const textoSubiendo = <><Loader2 className="h-5 w-5 animate-spin" />Subiendo…</>

  return (
    <section
      aria-labelledby={`fotos-${productoId}`}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-[1.125rem] bg-subtle p-3 sm:rounded-[1.375rem] sm:p-4",
        className,
      )}
    >
      {/* En el celular ofrece la cámara, la galería y los archivos (para el PDF). */}
      <input
        ref={elegir}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => subir(e.target.files?.[0])}
      />

      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 pl-1">
        <h4 id={`fotos-${productoId}`} className="font-display text-[1.125rem] font-bold text-foreground xl:text-[1.25rem]">
          Foto o PDF de la etiqueta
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
            {subiendo ? textoSubiendo : <><Plus className="h-5 w-5" />Agregar más</>}
          </Button>
        )}
      </div>

      {estado === "cargando" && (
        <div className="aspect-[4/3] animate-pulse rounded-[1rem] bg-card" />
      )}

      {estado === "sin-configurar" && (
        <p className="flex flex-1 items-center rounded-[1rem] bg-card p-4 text-base text-foreground-2">
          Las fotos y los PDF todavía no están configurados en el servidor. Avisale al administrador.
        </p>
      )}

      {estado === "error" && (
        <p role="alert" className="flex flex-1 items-center rounded-[1rem] bg-bad-soft p-4 text-base font-semibold text-bad">
          No se pudieron cargar las fotos ni los PDF. Recargá la página para probar de nuevo.
        </p>
      )}

      {estado === "listo" && !actual && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[1rem] border-2 border-dashed border-border px-5 py-8 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-card">
            <Camera className="h-7 w-7 text-foreground-2" aria-hidden="true" />
          </span>
          <p className="text-lg font-bold text-foreground">Todavía no hay foto ni PDF de esta etiqueta</p>
          <p className="max-w-[24rem] text-base text-foreground-2">
            Sacale una foto con el celular, o elegí una foto o el PDF de la etiqueta desde la compu.
          </p>
          <Button
            onClick={abrirSelector}
            disabled={disabled || subiendo}
            className="mt-1 h-12 gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground"
          >
            {subiendo ? textoSubiendo : <><Upload className="h-5 w-5" />Subir foto o PDF</>}
          </Button>
        </div>
      )}

      {estado === "listo" && actual && (
        <>
          <div className="relative">
            {esPdf(actual) ? (
              // El PDF se abre en otra pestaña, con el visor del navegador (en el
              // celular, el del teléfono): ahí se puede hacer zoom y descargarlo.
              <a
                href={actual.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Abrir en otra pestaña el PDF de la etiqueta de ${nombre}`}
                // En celular la tarjeta es angosta: arriba queda lugar para «Borrar».
                className="group flex min-h-[17.5rem] w-full flex-col items-center justify-center gap-3 rounded-[1rem] bg-card px-5 pb-6 pt-16 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila sm:aspect-[4/3] sm:max-h-[26rem] sm:px-6 sm:pt-6"
              >
                <span className="grid size-16 place-items-center rounded-2xl bg-subtle sm:size-20">
                  <FileText className="size-8 text-foreground-2 sm:size-10" aria-hidden="true" />
                </span>
                <span className="text-lg font-bold text-foreground xl:text-xl">PDF de la etiqueta</span>
                <span className="text-base text-foreground-2">{pesoLegible(actual.tamano_bytes)}</span>
                <span className="mt-1 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground transition-colors group-hover:bg-primary/90">
                  <ExternalLink className="h-5 w-5" aria-hidden="true" />Abrir PDF
                </span>
              </a>
            ) : (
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
            )}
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
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Otras fotos y PDF de la etiqueta">
              {fotos.map((foto, i) => (
                <li key={foto.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setElegida(i)}
                    aria-label={`Mostrar ${esPdf(foto) ? "el PDF" : "la foto"} ${i + 1}`}
                    aria-pressed={i === indice}
                    className={cn(
                      "block h-16 w-16 overflow-hidden rounded-xl bg-card ring-2 ring-offset-2 ring-offset-subtle transition-opacity focus-visible:outline-none focus-visible:ring-lila",
                      i === indice ? "ring-lila" : "opacity-60 ring-transparent hover:opacity-100",
                    )}
                  >
                    {esPdf(foto) ? (
                      <span className="flex h-full w-full flex-col items-center justify-center text-foreground-2">
                        <FileText className="h-6 w-6" aria-hidden="true" />
                        <span className="text-xs font-bold">PDF</span>
                      </span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2
                      <img src={foto.url} alt="" className="h-full w-full object-cover" />
                    )}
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
          title={esPdf(aBorrar) ? "¿Borrar este PDF?" : "¿Borrar esta foto?"}
          description={
            <>
              Se borra {esPdf(aBorrar) ? "el PDF" : "la foto"} de la etiqueta de{" "}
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
