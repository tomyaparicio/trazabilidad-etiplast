"use client"

import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Loader2, TriangleAlert } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** Estilo del botón de confirmar (default: destructive). */
  variant?: "destructive" | "default"
  /**
   * Acción a ejecutar al confirmar. Puede ser async.
   * Convención: LANZÁ el error para que el diálogo lo muestre (toast.error) y
   * quede abierto. Si resuelve OK, el diálogo se cierra solo. Mostrá el
   * toast.success dentro de la acción tras el éxito.
   */
  onConfirm: () => void | Promise<void>
  /** Contenido extra entre el texto y los botones (p. ej. un campo a completar). */
  children?: ReactNode
  /** Bloquea el botón de confirmar hasta que se cumpla lo que pide `children`. */
  confirmDisabled?: boolean
  /** Pasa al `DialogContent`: con un buscador adentro, evita que el foco inicial
   *  abra su lista encima de los botones. */
  onOpenAutoFocus?: (e: Event) => void
}

/**
 * Diálogo de confirmación reutilizable (estilo AlertDialog) construido sobre el
 * `Dialog` existente. Reemplaza `window.confirm` en todo el ERP.
 *
 * - Previene doble-submit: deshabilita el botón mientras corre la acción.
 * - Spinner en el botón de confirmar mientras la request está en curso.
 * - Cierra al éxito; si `onConfirm` lanza, muestra el error y queda abierto.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "destructive",
  onConfirm,
  children,
  confirmDisabled = false,
  onOpenAutoFocus,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false)

  async function handleConfirm() {
    if (busy || confirmDisabled) return
    setBusy(true)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Ocurrió un error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent
        showCloseButton={false}
        // Nunca más alto que la pantalla: con contenido largo (opciones, avisos)
        // se desplaza el medio y los botones quedan siempre a la vista.
        className="flex max-h-[calc(100dvh-1.5rem)] max-w-md flex-col rounded-3xl"
        onEscapeKeyDown={(e) => { if (busy) e.preventDefault() }}
        onOpenAutoFocus={onOpenAutoFocus}
      >
        <DialogHeader className="shrink-0 pr-0">
          <div className="flex items-start gap-3">
            <div
              className={`flex size-11 shrink-0 items-center justify-center rounded-full ${
                variant === "destructive" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"
              }`}
            >
              <TriangleAlert className="size-[1.375rem]" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <DialogTitle>{title}</DialogTitle>
              {description && (
                <DialogDescription className="mt-1.5">{description}</DialogDescription>
              )}
            </div>
          </div>
        </DialogHeader>
        {children && (
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">{children}</div>
        )}
        <DialogFooter className="mt-2 shrink-0">
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={variant === "destructive" ? "destructive" : "default"}
            // Es la acción final del aviso: rojo lleno y letra fuerte para que se lea
            // bien (el rojo suave del botón destructivo se perdía sobre el fondo oscuro).
            className={`w-full sm:w-auto ${
              variant === "destructive" ? "bg-bad font-bold text-card hover:bg-bad/90" : ""
            }`}
            onClick={handleConfirm}
            disabled={busy || confirmDisabled}
          >
            {busy && <Loader2 className="size-5 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
