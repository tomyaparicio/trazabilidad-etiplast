/** Datos con los que se abre el formulario de orden ya medio completo (los trae «Escanear orden»). */
export type OrderPrefill = {
  cliente_id: number
  cliente_nombre?: string
  extrusion_color?: string
  extrusion_trat?: string
  extrusion_espesor?: number
  extrusion_formulacion?: string
  extrusion_ancho?: number
  extrusion_cant_bob?: number
  troquelado_alto?: number
  troquelado_ancho?: number
  troquelado_cierre?: number
  troquelado_envase?: string
  impresion_colores?: string[]
  cantidad?: number
  observaciones?: string
  fecha_entrega?: string
}
