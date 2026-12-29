/**
 * Lo que una orden toma de la ficha del producto.
 *
 * Son las MISMAS reglas que aplica el formulario cuando elegís un cliente y una
 * presentación (`handleSelectProducto` en `orden-form-dialog.tsx`): una orden
 * cargada hablando tiene que quedar igual que una cargada a mano.
 */

import { leerLamina } from "@/app/(dashboard)/ordenes/_components/venus"
import type { Datos } from "./tarjetas"

export function datosDelProducto(p: Datos): Datos {
  const lamina = typeof p.lamina === "string" && p.lamina ? p.lamina : null
  const { color, ancho } = leerLamina(lamina)
  return {
    ...(p.cilindro != null && { impresion_cilindro: p.cilindro }),
    ...(p.alto != null && { troquelado_alto: p.alto }),
    ...(p.cierre != null && { troquelado_cierre: p.cierre }),
    ...(p.envase ? { troquelado_envase: p.envase } : {}),
    ...(lamina && { extrusion_formulacion: lamina }),
    ...(color != null && { extrusion_color: color }),
    ...(ancho != null && { extrusion_ancho: ancho }),
    ...(p.maquina_impresora_nombre ? { impresion_maquina: p.maquina_impresora_nombre } : {}),
  }
}

/** Con qué arranca una orden nueva antes de saber nada (lo mismo que `emptyForm`). */
export const ordenDeArranque = (hoy: string): Datos => ({
  estado: "en_proceso",
  fecha: hoy,
  extrusion_color: "Blanco",
  extrusion_trat: "Con",
  extrusion_formulacion: "2045/208",
})
