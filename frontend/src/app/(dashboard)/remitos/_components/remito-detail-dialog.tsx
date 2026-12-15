"use client"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { RemitoX } from "./remitos-table"
import { RemitoDetalle } from "./remito-detalle"

interface Props {
  remito: RemitoX
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: () => void
  onChanged: (remito: RemitoX) => void
}

/** Detalle del remito en celular y tablet: la misma ficha del panel lateral, dentro de un diálogo. */
export function RemitoDetailDialog({ remito, open, onOpenChange, onEdit, onChanged }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-y-auto p-5 sm:max-w-xl sm:p-6">
        <DialogTitle className="sr-only">Remito {remito.numero}</DialogTitle>
        <DialogDescription className="sr-only">Detalle del remito</DialogDescription>
        <RemitoDetalle key={remito.id} remito={remito} onEdit={onEdit} onChanged={onChanged} />
      </DialogContent>
    </Dialog>
  )
}
