/**
 * Lo que se dicen el asistente (servidor) y su pantalla (navegador).
 *
 * El servidor contesta en renglones sueltos de JSON (uno por evento) a medida
 * que trabaja: así la pantalla puede decir «Buscando clientes…» en vez de
 * quedarse muda.
 */

import type { LlenarOrden } from "@/lib/orden-en-pantalla"

/**
 * Un dato de la tarjeta de confirmación. Con `antes`, es un cambio.
 * `automatica`: no lo dijo la persona, lo completó el sistema desde la ficha.
 */
export type FilaTarjeta = { etiqueta: string; antes?: string; despues: string; automatica?: boolean }

/** Lo que la persona lee ANTES de que algo se guarde. La arma el sistema con los datos reales, no Claude. */
export type Tarjeta = {
  id: string
  clase: "cambio" | "borrado"
  titulo: string
  /** Sobre qué registro: «OT-0042 · Aurora Multifruta». */
  destino?: string
  filas: FilaTarjeta[]
  aviso?: string
  /** Lo que dice el botón: «Crear orden», «Borrar cliente». */
  boton: string
}

/** El mensaje tal cual lo entiende la API de Claude. La pantalla sólo lo guarda y lo devuelve igual. */
export type MensajeApi = { role: "user" | "assistant"; content: unknown }

export type EventoAsistente =
  | { tipo: "paso"; texto: string }
  /** Mensajes que se suman a la charla. Llegan apenas pasan, para que un corte no los pierda. */
  | { tipo: "historial"; mensajes: MensajeApi[] }
  | { tipo: "texto"; texto: string }
  | { tipo: "confirmar"; tarjetas: Tarjeta[]; resultados: unknown[] }
  /** Cómo salió cada cambio confirmado. `ok: null` = no se sabe (se cortó en el medio). */
  | { tipo: "hecho"; id: string; ok: boolean | null; texto: string; enlace?: Enlace }
  | { tipo: "ir"; enlace: Enlace }
  | { tipo: "enlace"; enlace: Enlace }
  /** Llenar los casilleros de la orden que está en pantalla. No guarda nada. */
  | { tipo: "rellenar"; llenar: LlenarOrden; filas: FilaTarjeta[]; completa: boolean }
  | { tipo: "error"; texto: string }
  | { tipo: "fin" }

export type Enlace = { ruta: string; texto: string; nuevaPestana?: boolean }

/** Lo que manda la pantalla. */
export type PedidoAsistente = {
  historial: MensajeApi[]
  mensaje?: string
  /** Lo dijo por el micrófono y va a escuchar la respuesta: conviene corta. */
  hablado?: boolean
  pantalla?: string
  /** Hay algo a medio cargar en esa pantalla: no se la cambia sin que la persona lo decida. */
  sinGuardar?: boolean
  /** Los casilleros de la orden que tiene abierta, como están ahora. Con `orden_id`, la está editando. */
  orden?: Record<string, unknown>
  /** Respuesta a las tarjetas que estaban esperando. */
  pendiente?: {
    /** `null` = se cortó la conexión después de confirmar y no se sabe si se guardó. */
    confirma: boolean | null
    /** Las tarjetas que vio la persona: si el dato cambió desde entonces, no se guarda. */
    tarjetas: Tarjeta[]
    resultados: unknown[]
  }
}
