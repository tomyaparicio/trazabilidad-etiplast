/**
 * Cuánto puede gastar la demostración en IA. Sólo servidor.
 *
 * Su clave es pública, así que cada llamada a Claude reserva antes el costo más
 * alto posible en el backend de la demostración, y al terminar lo cierra con el
 * real. Si el backend no contesta, no hay IA. Las cuentas de la empresa no pasan
 * por acá.
 */
import Anthropic from "@anthropic-ai/sdk"

import type { SesionWeb } from "@/lib/api/sesion"
import { ErrorParaClaude } from "./servidor"

/** Dólares por millón de tokens. */
const PRECIOS = {
  "claude-sonnet-5-6": { entrada: 2, guardar: 2.5, leer: 0.1, salida: 10 },
  "claude-opus-5-6": { entrada: 4, guardar: 5, leer: 0.2, salida: 20 },
}

type Consumo = {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

export class SinCupo extends ErrorParaClaude {
  constructor() {
    super("La demostración ya usó toda la inteligencia artificial de hoy. Mañana vuelve a andar.")
  }
}

const costo = (modelo: keyof typeof PRECIOS, u: Consumo) => {
  const p = PRECIOS[modelo]
  return (u.input_tokens * p.entrada + (u.cache_creation_input_tokens ?? 0) * p.guardar
    + (u.cache_read_input_tokens ?? 0) * p.leer + u.output_tokens * p.salida) / 1e6
}

const mandar = (web: SesionWeb, ruta: string, cuerpo?: object) =>
  fetch(`${web.api}/api/ia/reservas${ruta}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${web.token}`, "Content-Type": "application/json" },
    ...(cuerpo && { body: JSON.stringify(cuerpo) }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  })

export async function conCupo<T extends { usage: Consumo }>(
  web: SesionWeb, modelo: keyof typeof PRECIOS, llamar: () => Promise<T>,
): Promise<T> {
  if (!web.demo) return llamar()

  const res = await mandar(web, "").catch(() => null)
  const id = res?.ok ? ((await res.json()) as { id: string }).id : null
  if (!id) throw new SinCupo()

  // Si no se puede cerrar, queda reservado el máximo: nunca se cuenta de menos.
  const cerrar = (usd: number) =>
    mandar(web, `/${id}/cierre`, { usd }).catch((e) => console.error("[cupo] no se pudo cerrar:", e))
  try {
    const r = await llamar()
    await cerrar(costo(modelo, r.usage))
    return r
  } catch (e) {
    // Con un código de error, Claude rechazó el pedido y no lo cobra. Sin código
    // (se cortó, tardó demasiado) puede haberlo cobrado igual.
    if (e instanceof Anthropic.APIError && e.status) await cerrar(0)
    throw e
  }
}
