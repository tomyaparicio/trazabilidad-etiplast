"use client"

import { useEffect } from "react"

/**
 * Lo que está a medio cargar en la pantalla y se perdería al salir. Lo consulta
 * el asistente antes de cambiar de pantalla: un formulario recién abierto y
 * vacío no frena a nadie.
 */
let aviso: string | null = null

/** La pantalla avisa, en una frase, qué tiene sin guardar. `null` = nada. */
export function useSinGuardar(que: string | null) {
  useEffect(() => {
    aviso = que
    return () => { aviso = null }
  }, [que])
}

/** Qué se perdería si se sale ahora de esta pantalla, o `null` si no se pierde nada. */
export function loQueSePierde(): string | null {
  // De una ventana abierta no se sabe si tiene algo cargado: se pregunta igual.
  return aviso ?? (document.querySelector('[role="dialog"][data-state="open"]') ? "Tenés una ventana abierta." : null)
}
