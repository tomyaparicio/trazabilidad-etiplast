/**
 * El recorrido de una orden por la planta y a qué paso se la puede llevar.
 *
 * Sin nada de pantalla: lo usan el QR, «Cambiar proceso» de la ficha y el
 * asistente, que corre en el servidor.
 */
import type { DestinoVolver, EtapaEscaneable, EtapaProduccion, OrdenTrabajo } from "@/lib/api/types"

/** Cualquiera de los cinco lugares donde puede estar una orden. */
export type PasoElegible = DestinoVolver | "finalizado"

/** El orden de la planta. «Dejarla en X» borra lo que está DESPUÉS de X acá. */
export const ORDEN: PasoElegible[] = ["sin_arrancar", "extrusion", "impresion", "troquelado", "finalizado"]
const PLANTA: EtapaProduccion[] = ["extrusion", "impresion", "troquelado"]

export const fechaDe = (o: OrdenTrabajo, e: EtapaProduccion) =>
  e === "extrusion" ? o.fecha_extrusion : e === "impresion" ? o.fecha_impresion : o.fecha_troquelado

/**
 * Los pasos que la orden YA hizo, en orden de planta.
 *
 * Mismo criterio que el backend: una etapa está hecha si tiene su fecha (el
 * escaneo siempre la escribe, y las órdenes viejas cargadas a mano también la
 * tienen); el cierre, si la orden está completada.
 */
export function pasosHechos(orden: OrdenTrabajo): EtapaEscaneable[] {
  const hechos: EtapaEscaneable[] = PLANTA.filter((e) => !!fechaDe(orden, e))
  if (orden.estado === "completada" || orden.fecha_cierre) hechos.push("finalizado")
  return hechos
}

/** Dónde está la orden ahora: el último paso hecho, o «sin arrancar». */
export function pasoActual(orden: OrdenTrabajo): PasoElegible {
  const hechos = pasosHechos(orden)
  return hechos[hechos.length - 1] ?? "sin_arrancar"
}

/** Si a la orden le toca pasar por esa etapa (una autoadhesiva no se extruda). */
export const leCorresponde = (orden: OrdenTrabajo, e: EtapaProduccion) =>
  !orden.etapas_aplicables || orden.etapas_aplicables.includes(e)

/**
 * Lo que falta registrar ANTES de poder marcar `paso` (vacío: se puede).
 *
 * Misma regla que el backend (`services/escaneo.py`): una etapa pide la
 * inmediatamente anterior que le corresponda a la orden; el cierre, todas. Si
 * la orden no trajo qué etapas le corresponden, no se adivina: decide el
 * servidor cuando se registre.
 */
export function faltaAntesDe(orden: OrdenTrabajo, paso: EtapaEscaneable): EtapaProduccion[] {
  if (!orden.etapas_aplicables) return []
  const aplican = PLANTA.filter((e) => orden.etapas_aplicables!.includes(e))
  if (paso === "finalizado") return aplican.filter((e) => !fechaDe(orden, e))
  const previa = aplican.filter((e) => PLANTA.indexOf(e) < PLANTA.indexOf(paso)).pop()
  if (!previa || fechaDe(orden, previa)) return []
  // La que falta también puede tener algo pendiente antes: se nombra todo junto.
  return [...faltaAntesDe(orden, previa), previa]
}

/**
 * A qué pasos se puede llevar para ATRÁS, del más cercano al más viejo: los que
 * ya hizo, y los que quedaron sin cargar si se los puede marcar ahora. Vacío si
 * la orden está cancelada o todavía no arrancó.
 */
export function destinosVolver(orden: OrdenTrabajo): DestinoVolver[] {
  if (orden.estado === "cancelada") return []
  return (ORDEN.slice(0, ORDEN.indexOf(pasoActual(orden))) as DestinoVolver[])
    .filter((p) => p === "sin_arrancar" || !!fechaDe(orden, p) || faltaAntesDe(orden, p).length === 0)
    .reverse()
}

/**
 * A qué pasos se puede llevar para ADELANTE. Es lo mismo que escanearlos (mismo
 * endpoint, mismas reglas): no se saltea una etapa que le corresponde. Vacío si
 * la orden ya está cerrada o cancelada. «Finalizado» sólo si `puedeCerrar`.
 */
export function destinosAdelante(orden: OrdenTrabajo, puedeCerrar: boolean): EtapaEscaneable[] {
  if (orden.estado === "cancelada" || orden.estado === "completada" || orden.fecha_cierre) return []
  return (ORDEN.slice(ORDEN.indexOf(pasoActual(orden)) + 1) as EtapaEscaneable[])
    .filter((p) => (puedeCerrar || p !== "finalizado") && faltaAntesDe(orden, p).length === 0)
}
