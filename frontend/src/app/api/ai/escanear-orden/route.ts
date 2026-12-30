import Anthropic from "@anthropic-ai/sdk"
import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion, type SesionWeb } from "@/lib/api/sesion"
import { conCupo, SinCupo } from "@/lib/asistente/cupo"

// Leer una hoja lleva varios segundos: Claude la mira entera antes de contestar.
export const maxDuration = 120

const MODELO = "claude-opus-5-6"
const ESPERA_MAXIMA_MS = 50_000 // por intento; con un reintento entra en maxDuration

const MAX_SIZE_BYTES = 4 * 1024 * 1024 // 4MB

// Altos de etiqueta de la ficha de productos (los mismos que explica venus.ts).
const ALTO_MIN_CM = 4
const ALTO_MAX_CM = 20
const TIPOS_IMAGEN = ["image/jpeg", "image/png", "image/webp"] as const
type TipoImagen = (typeof TIPOS_IMAGEN)[number]
const esTipoImagen = (t: string): t is TipoImagen => (TIPOS_IMAGEN as readonly string[]).includes(t)

// ── Schema estricto de extracción (Structured Outputs) ───────────────────────
const CAMPOS = [
  "cliente_nombre",
  "extrusion_color",
  "extrusion_trat",
  "extrusion_espesor",
  "extrusion_ancho",
  "extrusion_cant_bob",
  "extrusion_formulacion",
  "impresion_colores",
  "impresion_cilindro",
  "troquelado_ancho",
  "troquelado_alto",
  "troquelado_envase",
  "cantidad",
  "fecha_entrega",
  "observaciones",
] as const

const FORMATO_EXTRACCION = betaJSONSchemaOutputFormat(
  {
    type: "object",
    additionalProperties: false,
    required: [...CAMPOS, "campos_dudosos"],
    properties: {
      cliente_nombre:        { type: ["string", "null"], description: "Nombre del cliente o marca del pedido" },
      extrusion_color:       { type: ["string", "null"], description: "Color de extrusión. Ej: Blanco, Cristal, Negro" },
      extrusion_trat:        { type: ["string", "null"], description: "Tratamiento corona: 'Con' o 'Sin'" },
      extrusion_espesor:     { type: ["number", "null"], description: "Micronaje/espesor en µ. Ej: 60" },
      extrusion_ancho:       { type: ["number", "null"], description: "Ancho de extrusión en mm" },
      extrusion_cant_bob:    { type: ["number", "null"], description: "Cantidad de bobinas" },
      extrusion_formulacion: { type: ["string", "null"], description: "Formulación/lámina. Ej: 2045/208" },
      impresion_colores:     { type: ["array", "null"], items: { type: "string" }, description: "Colores de impresión, uno por elemento" },
      impresion_cilindro:    { type: ["number", "null"], description: "Cilindro de impresión en mm" },
      troquelado_ancho:      { type: ["number", "null"], description: "Ancho del troquelado en mm" },
      troquelado_alto:       { type: ["number", "null"], description: "Alto de la etiqueta en CENTÍMETROS. Ej: 11.5" },
      troquelado_envase:     { type: ["string", "null"], description: "Tipo de envase. Ej: Jubahi, Doypack, Bolsa" },
      cantidad:              { type: ["number", "null"], description: "Cantidad de unidades a producir" },
      fecha_entrega:         { type: ["string", "null"], description: "Fecha de entrega en formato YYYY-MM-DD" },
      observaciones:         { type: ["string", "null"], description: "Observaciones generales del pedido" },
      campos_dudosos:        { type: "array", items: { type: "string", enum: CAMPOS }, description: "Nombres de los campos ilegibles o inciertos" },
    },
  },
  // El schema va tal cual: la transformación del SDK, en un tipo que admite null,
  // pasa `items` a la descripción y la lista de colores perdería su tipo.
  { transform: false }
)

const INSTRUCCIONES = `Esto es una hoja de pedido de etiquetas/envases flexibles de la empresa Etiplast, manuscrita o impresa, en español.
Extraé los datos del pedido según el schema JSON.

Reglas:
- Extraé SOLO lo que se lee con confianza. Si un campo es ilegible, dudoso o no aparece en el documento, devolvé null en ese campo y agregá su nombre al array campos_dudosos.
- fecha_entrega siempre en formato YYYY-MM-DD (las fechas argentinas DD/MM/YYYY convertilas).
- extrusion_trat es el tratamiento corona: "Con" o "Sin".
- Los valores numéricos van como number, sin unidades (ej: 60, no "60µ").
- troquelado_alto va en CENTÍMETROS: si la hoja lo da en milímetros, convertilo (115 mm → 11.5). Los altos reales van de 4 a 20 cm. Si la hoja no aclara la unidad, usá la que dé un alto real y agregá troquelado_alto a campos_dudosos.
- Las demás medidas (ancho de extrusión, cilindro, ancho de troquelado) van en milímetros.
- impresion_colores es la lista de colores de impresión, un color por elemento.
- No inventes datos que no estén en el documento.`

// ── Errores ──────────────────────────────────────────────────────────────────
// A la pantalla va una frase que diga qué hacer; el detalle técnico, al log.

const NO_SE_LEYO = "No pudimos leer la hoja. Probá con una foto más nítida, derecha y con buena luz."
const SIN_SERVICIO = "La lectura de hojas no está disponible. Avisale al administrador y cargá la orden a mano."

function errorDeLectura(err: unknown): { mensaje: string; status: number } {
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return { mensaje: "La lectura tardó demasiado. Probá de nuevo.", status: 504 }
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { mensaje: "No pudimos conectarnos para leer la hoja. Probá de nuevo.", status: 502 }
  }
  if (err instanceof Anthropic.EnforcedSpendLimitReachedError) {
    return { mensaje: SIN_SERVICIO, status: 503 }
  }
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.OverloadedError) {
    return { mensaje: "Hay muchas lecturas en este momento. Esperá un minuto y probá de nuevo.", status: 503 }
  }
  if (err instanceof Anthropic.BadRequestError) {
    // Crédito agotado: la documentación sólo publica el texto, sin un código propio.
    if (err.type === "billing_error" || err.message.includes("credit balance")) {
      return { mensaje: SIN_SERVICIO, status: 503 }
    }
    return { mensaje: "No pudimos abrir ese archivo. Probá con una foto o con otro PDF.", status: 422 }
  }
  if (err instanceof Anthropic.APIError) {
    return { mensaje: SIN_SERVICIO, status: 503 }
  }
  // Lo que queda del SDK es una respuesta que no se pudo interpretar (JSON cortado).
  if (err instanceof Anthropic.AnthropicError) {
    return { mensaje: NO_SE_LEYO, status: 422 }
  }
  return { mensaje: SIN_SERVICIO, status: 500 }
}

/** Cada lectura gasta crédito: la cookie tiene que ser de una sesión de verdad. */
async function verificarSesion({ token, api }: SesionWeb): Promise<"ok" | "invalida" | "sin-servidor"> {
  try {
    const res = await fetch(`${api}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
    if (res.ok) return "ok"
    return res.status >= 500 ? "sin-servidor" : "invalida"
  } catch {
    return "sin-servidor"
  }
}

export async function POST(request: NextRequest) {
  const web = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
  if (!web) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 })
  }
  const { token } = web

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("[escanear-orden] ANTHROPIC_API_KEY no configurada")
    return NextResponse.json({ error: SIN_SERVICIO }, { status: 503 })
  }

  const sesion = await verificarSesion(web)
  if (sesion === "invalida") {
    return NextResponse.json({ error: "Tu sesión venció. Volvé a ingresar." }, { status: 401 })
  }
  if (sesion === "sin-servidor") {
    return NextResponse.json({ error: "No pudimos conectarnos con el servidor. Probá de nuevo." }, { status: 502 })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Body inválido: se espera multipart/form-data" }, { status: 400 })
  }

  const file = form.get("file")
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Falta el archivo (campo 'file')" }, { status: 400 })
  }
  const esPdf = file.type === "application/pdf"
  if (!esPdf && !esTipoImagen(file.type)) {
    return NextResponse.json(
      { error: `Tipo de archivo no soportado: ${file.type || "desconocido"}. Aceptados: JPEG, PNG, WebP o PDF.` },
      { status: 400 }
    )
  }
  // Un PDF puede traer cien páginas: no entra en lo que la demostración reserva.
  if (esPdf && web.demo) {
    return NextResponse.json({ error: "En la demostración se leen fotos, no PDF." }, { status: 400 })
  }
  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json({ error: "El archivo supera el máximo de 4MB" }, { status: 413 })
  }

  const data = Buffer.from(await file.arrayBuffer()).toString("base64")
  const hoja: Anthropic.Beta.BetaContentBlockParam = esTipoImagen(file.type)
    ? { type: "image", source: { type: "base64", media_type: file.type, data } }
    : { type: "document", source: { type: "base64", media_type: "application/pdf", data } }

  // ── Lectura con Claude, con salida estructurada ─────────────────────────────
  const claude = new Anthropic({ timeout: ESPERA_MAXIMA_MS, maxRetries: 1 })
  let extraido
  try {
    const respuesta = await conCupo(web, MODELO, () => claude.beta.messages.parse({
      model: MODELO,
      max_tokens: 16000,
      // Si el modelo declina una hoja por error, la API reintenta sola con otro.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: FORMATO_EXTRACCION },
      messages: [{ role: "user", content: [hoja, { type: "text", text: INSTRUCCIONES }] }],
    }))
    extraido = respuesta.parsed_output
    // Sólo vale una respuesta completa: cortada o rechazada puede traer datos a medias.
    if (respuesta.stop_reason !== "end_turn" || !extraido) {
      console.error("[escanear-orden] respuesta sin datos:", respuesta.stop_reason)
      return NextResponse.json({ error: NO_SE_LEYO }, { status: 422 })
    }
  } catch (err) {
    if (err instanceof SinCupo) return NextResponse.json({ error: err.message }, { status: 429 })
    console.error("[escanear-orden]", err)
    const { mensaje, status } = errorDeLectura(err)
    return NextResponse.json({ error: mensaje }, { status })
  }

  // El alto define los metros de film: leído en mm en vez de cm pide diez veces más.
  // Si no es un alto de etiqueta posible, se marca para que lo mire una persona.
  const alto = extraido.troquelado_alto
  if (alto != null && (alto < ALTO_MIN_CM || alto > ALTO_MAX_CM) && !extraido.campos_dudosos.includes("troquelado_alto")) {
    extraido.campos_dudosos.push("troquelado_alto")
  }

  // ── Match de cliente contra el backend ──────────────────────────────────────
  let cliente_match: { id: number; marca: string | null } | null = null
  const clienteNombre = extraido.cliente_nombre
  if (clienteNombre?.trim()) {
    try {
      const url = `${web.api}/api/clientes?search=${encodeURIComponent(clienteNombre.trim())}&per_page=3`
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      })
      if (res.ok) {
        const clientes = await res.json()
        const first = (clientes.data ?? [])[0] as { id: number; marca?: string | null } | undefined
        if (first) cliente_match = { id: first.id, marca: first.marca ?? null }
      }
    } catch { /* sin match si falla la búsqueda */ }
  }

  return NextResponse.json({ extraido, cliente_match })
}
