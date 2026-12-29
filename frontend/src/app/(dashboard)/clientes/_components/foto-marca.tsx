"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Camera, Loader2 } from "lucide-react"

import { api } from "@/lib/api"
import { fotoDePerfil } from "@/lib/achicar-foto"
import { usePermisos } from "@/components/permisos-provider"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { AvatarMarca } from "./avatar-marca"

/** Foto de perfil de la marca, en el bloque azul de la ficha. Tocarla la abre en
 *  grande; el botón de la cámara la sube o la cambia (sólo quien puede editar). */
export function FotoMarca({ clienteId, marca, fotoUrl, onCambio }: {
  clienteId: number
  marca: string | null
  fotoUrl?: string | null
  onCambio: (fotoUrl: string) => void
}) {
  const { can } = usePermisos()
  const [subiendo, setSubiendo] = useState(false)
  const [ampliada, setAmpliada] = useState(false)
  const elegir = useRef<HTMLInputElement>(null)

  const subir = async (archivo: File | undefined) => {
    if (!archivo || subiendo) return
    setSubiendo(true)
    try {
      const { foto_url } = await api.clientes.subirFoto(clienteId, await fotoDePerfil(archivo))
      onCambio(foto_url)
      toast.success("Foto guardada")
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la foto")
    } finally {
      setSubiendo(false)
      // Permite volver a elegir el mismo archivo si falló.
      if (elegir.current) elegir.current.value = ""
    }
  }

  const puedeCambiar = can("clientes:editar")
  const abrirSelector = () => elegir.current?.click()
  const circulo = (
    <AvatarMarca
      marca={marca}
      fotoUrl={fotoUrl}
      className="size-24 bg-white font-display text-[2.25rem] text-[#1D206B] shadow-[0_0_0_4px_rgba(255,255,255,0.22)] sm:size-32 sm:text-[3rem]"
    />
  )
  const foco = "rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-[#292D96]"

  return (
    <div className="relative w-fit">
      {/* Con foto, tocarla la abre en grande. Sin foto, tocar el círculo la sube. */}
      {fotoUrl ? (
        <button type="button" onClick={() => setAmpliada(true)} aria-label={`Ver en grande la foto de ${marca ?? "la marca"}`}
          className={`block cursor-zoom-in transition-transform hover:scale-[1.03] ${foco}`}>
          {circulo}
        </button>
      ) : puedeCambiar ? (
        <button type="button" onClick={abrirSelector} disabled={subiendo} aria-label={`Subir foto de ${marca ?? "la marca"}`}
          className={`block ${foco}`}>
          {circulo}
        </button>
      ) : circulo}

      {puedeCambiar && (
        <>
          <input
            ref={elegir}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => subir(e.target.files?.[0])}
          />
          {/* Botón chico a propósito, para no tapar la foto; el `after` agranda la zona que se toca. */}
          <button
            type="button"
            onClick={abrirSelector}
            disabled={subiendo}
            aria-label={subiendo ? "Subiendo la foto" : fotoUrl ? "Cambiar foto" : "Subir foto"}
            title={fotoUrl ? "Cambiar foto" : "Subir foto"}
            className={`absolute -bottom-1.5 -right-1.5 grid size-9 place-items-center bg-[#1D206B] text-white shadow-[0_0_0_2px_#fff] transition-colors after:absolute after:-inset-1 after:rounded-full hover:bg-[#292D96] sm:bottom-0 sm:right-0 sm:size-10 ${foco}`}
          >
            {subiendo
              ? <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              : <Camera className="size-5" aria-hidden="true" />}
          </button>
        </>
      )}

      <Dialog open={ampliada && !!fotoUrl} onOpenChange={setAmpliada}>
        <DialogContent className="sm:max-w-[min(90vw,44rem)]">
          <DialogTitle className="break-words pr-12 font-display text-2xl font-bold">{marca || "Foto de la marca"}</DialogTitle>
          {fotoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada de R2
            <img
              src={fotoUrl}
              alt={`Foto de ${marca ?? "la marca"}`}
              className="max-h-[75dvh] w-full rounded-2xl bg-subtle object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
