import Anthropic from "@anthropic-ai/sdk"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion, type SesionWeb } from "@/lib/api/sesion"
import { conCupo } from "@/lib/asistente/cupo"
import { herramientasDe, REGLAS, situacion } from "@/lib/asistente/instrucciones"
import {
  abrirPantalla, abrirSesion, accionesDe, accionPedida, casillerosDe, consultar, ErrorParaClaude, guardar, preparar, rellenarOrden, type Sesion,
} from "@/lib/asistente/servidor"
import type { Datos } from "@/lib/asistente/tarjetas"
import type { EventoAsistente, PedidoAsistente, Tarjeta } from "@/lib/asistente/tipos"

type Mensaje = Anthropic.Beta.BetaMessageParam & { role: "user" | "assistant" }
type Resultado = Anthropic.Beta.BetaToolResultBlockParam
type Uso = Anthropic.Beta.BetaToolUseBlock

export const maxDuration = 120

// Sonnet con esfuerzo bajo, por pedido del dueño: más barato y más rápido. Lo que
// se guarda igual lo revisa el sistema y lo confirma una persona.
const MODELO = "claude-sonnet-5-6"
const ESFUERZO = "low"
/** Cuántas veces puede ir y venir con el sistema en un mismo pedido. */
const VUELTAS = 14
/** Pasado esto no arranca otra vuelta: cierra con lo que tiene, antes de que corte el servidor. */
const TIEMPO_MS = 80_000
/** Una charla más larga que esto se vuelve cara y lenta. */
const CHARLA_MAXIMA = 700_000
/** En la demostración, además, cada vuelta tiene que entrar en lo que se reserva. */
const CHARLA_MAXIMA_DEMO = 120_000

const SIN_SERVICIO = "El asistente no está disponible. Avisale al administrador."
const SISTEMA_CAIDO = "El sistema no contesta. Probá de nuevo en un momento."
const CHARLA_LARGA = "Esta charla ya es muy larga. Empezá una nueva con el botón «Nueva»."

/** A la pantalla va una frase que diga qué hacer; el detalle técnico, al log. */
function errorDeClaude(err: unknown): string {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return "Tardó demasiado en contestar. Probá de nuevo."
  if (err instanceof Anthropic.APIConnectionError) return "No pudimos conectarnos con el asistente. Probá de nuevo."
  if (err instanceof Anthropic.EnforcedSpendLimitReachedError) return SIN_SERVICIO
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.OverloadedError) {
    return "Hay muchos pedidos en este momento. Esperá un minuto y probá de nuevo."
  }
  if (err instanceof Anthropic.BadRequestError && !(err.type === "billing_error" || err.message.includes("credit balance"))) {
    return "No pudimos seguir esta charla. Empezá una nueva con el botón «Nueva»."
  }
  return SIN_SERVICIO
}

const textoDe = (contenido: Anthropic.Beta.BetaContentBlock[]) =>
  contenido.filter((b) => b.type === "text").map((b) => b.text).join("\n\n").trim()

const resultado = (id: string, content: string, mal = false): Resultado =>
  ({ type: "tool_result", tool_use_id: id, content, ...(mal && { is_error: true }) })

function pedidoValido(p: unknown): p is PedidoAsistente {
  const x = p as PedidoAsistente | null
  if (!x || !Array.isArray(x.historial)) return false
  if (!x.historial.every((m) => (m?.role === "user" || m?.role === "assistant") && (typeof m.content === "string" || Array.isArray(m.content)))) return false
  if (x.mensaje !== undefined && (typeof x.mensaje !== "string" || x.mensaje.length > 8000)) return false
  if (x.pendiente && !(Array.isArray(x.pendiente.resultados) && Array.isArray(x.pendiente.tarjetas))) return false
  if (x.orden !== undefined && (typeof x.orden !== "object" || x.orden === null || Array.isArray(x.orden))) return false
  return !!x.mensaje?.trim() || !!x.pendiente
}

/** Lo que Claude dejó pedido en su último mensaje y todavía no tiene respuesta. */
function pedidosAbiertos(historial: Mensaje[]): Uso[] {
  const ultimo = historial.at(-1)
  if (ultimo?.role !== "assistant" || typeof ultimo.content === "string") return []
  return ultimo.content.filter((b): b is Uso => b.type === "tool_use")
}

async function charlar(web: SesionWeb, s: Sesion, p: PedidoAsistente, senal: AbortSignal, avisar: (e: EventoAsistente) => void) {
  const claude = new Anthropic({ timeout: 50_000, maxRetries: 1 })
  const empezo = Date.now()
  const herramientas = herramientasDe(s)
  const mensajes = [...p.historial] as Mensaje[]

  // Lo que se suma a la charla y la pantalla todavía no tiene.
  let sinEntregar: Mensaje[] = []
  const sumar = (m: Mensaje) => { mensajes.push(m); sinEntregar.push(m) }
  const entregar = () => {
    if (sinEntregar.length) avisar({ tipo: "historial", mensajes: sinEntregar })
    sinEntregar = []
  }

  const dicho = p.mensaje?.trim()
    ? [{ type: "text" as const, text: `${situacion(s, p)}\n${p.mensaje.trim()}` }]
    : []

  // ── 1. Lo que la persona contestó a las tarjetas ───────────────────────────
  const abiertos = pedidosAbiertos(mensajes)
  if (abiertos.length) {
    const yaTiene = new Map((p.pendiente?.resultados as Resultado[] | undefined)?.map((r) => [r.tool_use_id, r]))
    const respuestas: Resultado[] = []
    for (const uso of abiertos) {
      const previo = yaTiene.get(uso.id)
      if (previo) { respuestas.push(previo); continue }
      if (p.pendiente?.confirma === true) {
        avisar({ tipo: "paso", texto: "Guardando" })
        const h = await guardar(s, uso.name, uso.input, p.pendiente.tarjetas.find((t) => t.id === uso.id))
        avisar({ tipo: "hecho", id: uso.id, ok: h.ok, texto: h.pantalla, ...(h.enlace && { enlace: h.enlace }) })
        respuestas.push(resultado(uso.id, h.claude, h.ok !== true))
      } else if (p.pendiente?.confirma === null) {
        respuestas.push(resultado(uso.id, "NO SE SABE si se guardó: se cortó la conexión después de confirmar. No lo repitas sin buscar antes si ya está hecho.", true))
      } else {
        respuestas.push(resultado(uso.id, "La persona NO confirmó: no se guardó nada."))
      }
    }
    sumar({ role: "user", content: [...respuestas, ...dicho] })
    entregar() // lo guardado ya pasó: tiene que quedar anotado aunque Claude falle después
  } else if (dicho.length) {
    sumar({ role: "user", content: dicho })
  } else {
    throw new ErrorParaClaude("No hay nada para confirmar.")
  }

  /** Los casilleros de la orden que tiene en pantalla, con lo que se les va sumando. */
  let orden: Datos | undefined = p.orden
  const llena = accionesDe(s.permisos).some((a) => a.nombre === "ordenes_rellenar")

  // ── 2. La charla: Claude pide, el sistema contesta ─────────────────────────
  for (let vuelta = 0; vuelta < VUELTAS; vuelta++) {
    if (senal.aborted) return
    if (Date.now() - empezo > TIEMPO_MS) break
    avisar({ tipo: "paso", texto: "Pensando" })

    const r = await conCupo(web, MODELO, () => claude.beta.messages.create({
      model: MODELO,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01", "thinking-binding-controls-2026-08-01"],
      fallbacks: "default",
      // Si entre un mensaje y otro cambió el rol o se actualizó el sistema, se
      // descarta el razonamiento viejo en vez de rechazar la charla entera.
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      output_config: { effort: ESFUERZO },
      cache_control: { type: "ephemeral" },
      system: REGLAS,
      tools: herramientas,
      messages: mensajes,
      // Cortado a la mitad no se sabe cuánto costó: en la demostración se deja terminar.
    }, { signal: web.demo ? undefined : senal }))

    if (r.stop_reason === "refusal") {
      avisar({ tipo: "texto", texto: "Con eso no puedo ayudarte. Probá pedírmelo de otra manera." })
      return
    }
    if (r.stop_reason === "model_context_window_exceeded") {
      avisar({ tipo: "error", texto: CHARLA_LARGA })
      return
    }

    const usos = r.content.filter((b): b is Uso => b.type === "tool_use")
    const texto = textoDe(r.content)
    // Un pedido cortado al medio no se puede cumplir ni dejar en la charla.
    if (!r.content.length || (r.stop_reason === "max_tokens" && usos.length)) {
      avisar({ tipo: "error", texto: "No llegué a terminar. Pedímelo de nuevo, si podés más corto." })
      return
    }

    sumar({ role: "assistant", content: r.content })
    if (texto) avisar({ tipo: "texto", texto })
    if (r.stop_reason === "pause_turn") continue
    if (r.stop_reason !== "tool_use" || !usos.length) {
      entregar()
      if (!texto) avisar({ tipo: "texto", texto: "Listo." })
      return
    }

    const respuestas: Resultado[] = []
    const tarjetas: Tarjeta[] = []
    const hacer = async (uso: Uso) => {
      try {
        if (uso.name === "abrir_pantalla") {
          const enlace = abrirPantalla(s, uso.input)
          avisar({ tipo: enlace.nuevaPestana ? "enlace" : "ir", enlace })
          if (!enlace.nuevaPestana && enlace.ruta !== p.pantalla && !p.sinGuardar) {
            const { pantalla, id } = uso.input as { pantalla: string; id?: number }
            orden = pantalla === "orden_nueva" ? {} : pantalla === "orden_editar" ? await casillerosDe(s, id) : undefined
          }
          respuestas.push(resultado(uso.id, enlace.nuevaPestana
            ? "La persona tiene un botón en la charla para abrir la hoja. Decile que lo toque."
            : enlace.ruta === p.pantalla
              ? "Ya está en esa pantalla."
              : p.sinGuardar === true
                ? `NO se abrió: tiene algo sin guardar en la pantalla y se perdería. En la charla ya le quedó ese aviso con un botón para salir igual. No digas que la abriste.${p.hablado === true ? " Contáselo, que te está escuchando." : " No repitas el aviso."}`
                : "Pantalla abierta."))
          return
        }
        const datos = uso.input as Datos
        const accion = accionPedida(s, uso.name, datos)
        // Guardarla por otro lado dejaría la pantalla abierta con los mismos datos: se cargaría dos veces, o se pisaría.
        if (llena && orden && (orden.orden_id ? accion.nombre === "ordenes_modificar" && datos.id === orden.orden_id : accion.nombre === "ordenes_crear")) {
          throw new ErrorParaClaude("Tiene esa orden abierta en la pantalla: llenala con ordenes_rellenar. La guarda la persona con el botón del último paso.")
        }
        if (accion.clase === "pantalla") {
          if (!orden && p.sinGuardar === true) {
            throw new ErrorParaClaude("No se puede abrir la carga de la orden: tiene otra cosa sin guardar en la pantalla. Pedile que la termine o la cierre.")
          }
          avisar({ tipo: "paso", texto: accion.titulo })
          const lista = await rellenarOrden(s, accion, datos, orden ?? {})
          if (!orden) avisar({ tipo: "ir", enlace: abrirPantalla(s, { pantalla: "orden_nueva" }) })
          avisar(lista.evento)
          orden = lista.queda
          respuestas.push(resultado(uso.id, `Casilleros llenos, SIN guardar. En la charla ya ve qué se llenó. ${
            lista.faltan.length
              ? `Falta: ${lista.faltan.join(", ")}.`
              : `No falta nada: que la revise y toque «${orden.orden_id ? "Guardar cambios" : "Crear orden"}» en el último paso.`}`))
          return
        }
        if (accion.clase === "lectura") {
          avisar({ tipo: "paso", texto: accion.titulo })
          respuestas.push(resultado(uso.id, await consultar(s, accion, datos)))
        } else {
          avisar({ tipo: "paso", texto: "Preparando los datos" })
          tarjetas.push({ id: uso.id, ...(await preparar(s, accion, datos)).tarjeta })
        }
      } catch (e) {
        if (!(e instanceof ErrorParaClaude)) console.error(`[asistente] ${uso.name}:`, e)
        respuestas.push(resultado(uso.id, e instanceof Error ? e.message : "Falló", true))
      }
    }
    // Primero las pantallas: llenar una orden depende de cuál quedó abierta.
    const abre = (u: Uso) => u.name === "abrir_pantalla"
    for (const u of usos.filter(abre)) await hacer(u)
    await Promise.all(usos.filter((u) => !abre(u)).map(hacer))

    if (tarjetas.length) {
      entregar()
      // En el orden en que se van a guardar.
      tarjetas.sort((a, b) => usos.findIndex((u) => u.id === a.id) - usos.findIndex((u) => u.id === b.id))
      avisar({ tipo: "confirmar", tarjetas, resultados: respuestas })
      return
    }
    sumar({ role: "user", content: respuestas })
    entregar()
  }

  avisar({ tipo: "texto", texto: "Me está llevando demasiado. Pedímelo por partes, o decime «seguí»." })
}

export async function POST(request: NextRequest) {
  const web = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
  if (!web) return NextResponse.json({ error: "Tu sesión venció. Volvé a ingresar." }, { status: 401 })
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("[asistente] ANTHROPIC_API_KEY no configurada")
    return NextResponse.json({ error: SIN_SERVICIO }, { status: 503 })
  }

  const crudo = await request.text()
  if (crudo.length > (web.demo ? CHARLA_MAXIMA_DEMO : CHARLA_MAXIMA)) return NextResponse.json({ error: CHARLA_LARGA }, { status: 413 })
  let pedido: unknown
  try { pedido = JSON.parse(crudo) } catch { pedido = null }
  if (!pedidoValido(pedido)) return NextResponse.json({ error: "No se entendió el pedido." }, { status: 400 })

  // Cada mensaje gasta crédito: la sesión tiene que ser de verdad.
  let sesion: Sesion | null
  try {
    sesion = await abrirSesion(web)
  } catch {
    return NextResponse.json({ error: SISTEMA_CAIDO }, { status: 503 })
  }
  if (!sesion) return NextResponse.json({ error: "Tu sesión venció. Volvé a ingresar." }, { status: 401 })

  const s = sesion, p = pedido
  const enc = new TextEncoder()
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      // Si la persona cerró la página, escribir falla: lo que se está guardando sigue igual.
      const avisar = (e: EventoAsistente) => { try { ctrl.enqueue(enc.encode(JSON.stringify(e) + "\n")) } catch {} }
      try {
        await charlar(web, s, p, request.signal, avisar)
      } catch (e) {
        if (!request.signal.aborted) {
          console.error("[asistente]", e)
          avisar({ tipo: "error", texto: e instanceof ErrorParaClaude ? e.message : errorDeClaude(e) })
        }
      }
      avisar({ tipo: "fin" })
      try { ctrl.close() } catch {}
    },
  })
  return new Response(cuerpo, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  })
}
