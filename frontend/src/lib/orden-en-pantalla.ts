"use client"

/**
 * El puente entre el asistente y la carga de una orden: el asistente lee qué
 * hay en los casilleros y los llena, y la persona lo ve pasar y decide si guarda.
 */

import type { Cliente } from "@/lib/api/types"

export type LlenarOrden = {
  /** Lo que dijo la persona. Lo que trae la ficha del producto lo pone el formulario, como siempre. */
  datos: Record<string, unknown>
  /** Viene cuando cambia el cliente o el producto: trae sus productos. */
  cliente?: Cliente
  /** Todos los casilleros que cambian, para marcarlos. */
  claves: string[]
}

export type OrdenEnPantalla = {
  leer: () => Record<string, unknown>
  llenar: (x: LlenarOrden) => void
  /** Va al último paso, donde está el resumen y el botón de guardar. */
  revisar: () => void
}

/** Cuánto espera un pedido a que termine de abrirse la pantalla. */
const ESPERA_MS = 60_000

let abierta: OrdenEnPantalla | null = null
let enEspera: { x: LlenarOrden; hasta: number }[] = []

export function registrarOrden(o: OrdenEnPantalla | null) { abierta = o }
export const ordenEnPantalla = () => abierta

export function llenarOrden(x: LlenarOrden) {
  if (abierta) abierta.llenar(x)
  else enEspera.push({ x, hasta: Date.now() + ESPERA_MS })
}

/** La pantalla terminó de abrirse: si había algo para llenar, es ahora. */
export function llenarLoQueEspera() {
  const pedidos = enEspera
  enEspera = []
  for (const p of pedidos) if (Date.now() < p.hasta) abierta?.llenar(p.x)
}
