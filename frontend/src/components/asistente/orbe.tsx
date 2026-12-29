"use client"

/**
 * El círculo del asistente: se mueve con la voz de quien habla, gira mientras
 * piensa y late con la voz que contesta. Los colores son los azules de la marca.
 *
 * Lo dibuja la placa de video en un lienzo chico, sin sumar ninguna librería. Si
 * la máquina no puede, queda el degradé quieto; con «reducir movimiento» en el
 * sistema se dibuja una sola vez.
 */

import { useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

export type EstadoOrbe = "quieto" | "escuchando" | "pensando" | "hablando"
/** `flotando` es el del botón: chico y siempre a la vista, respira más para que se note vivo. */
type Movimiento = EstadoOrbe | "flotando"

/** El mismo círculo, quieto y sin lienzo. */
const FONDO_ORBE =
  "bg-[radial-gradient(circle_at_30%_20%,var(--primary-300),transparent_48%),radial-gradient(circle_at_78%_82%,var(--primary-400),transparent_50%),linear-gradient(160deg,var(--primary-400),var(--primary-600))]"

const MOVIMIENTO: Record<Movimiento, { velocidad: number; base: number; vaiven: number }> = {
  quieto: { velocidad: 0.25, base: 0.06, vaiven: 0.06 },
  escuchando: { velocidad: 0.6, base: 0.22, vaiven: 0.08 },
  pensando: { velocidad: 1.5, base: 0.12, vaiven: 0.12 },
  hablando: { velocidad: 0.9, base: 0.25, vaiven: 0.1 },
  flotando: { velocidad: 0.7, base: 0.35, vaiven: 0.35 },
}

const VERTICES = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }"

/** Nubes de tres azules que se arrastran entre sí, recortadas en un círculo con un halo tenue. */
const COLORES = `
precision highp float;
uniform vec2 lado;
uniform float fase, fuerza;
uniform vec3 hondo, medio, claro;

float azar(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ruido(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(azar(i), azar(i + vec2(1.0, 0.0)), f.x), mix(azar(i + vec2(0.0, 1.0)), azar(i + vec2(1.0, 1.0)), f.x), f.y);
}
float nube(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * ruido(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
void main() {
  vec2 p = (gl_FragCoord.xy * 2.0 - lado) / min(lado.x, lado.y);
  float r = length(p);
  float borde = 0.70 + 0.16 * fuerza + 0.02 * fuerza * sin(atan(p.y, p.x) * 3.0 + fase * 2.0);
  vec2 q = p / borde;
  vec2 corriente = vec2(nube(q * 1.3 + fase * 0.35), nube(q * 1.3 + vec2(5.2, 1.3) - fase * 0.28));
  float n = nube(q * 1.1 + corriente * 2.2 + vec2(0.0, fase * 0.2)) + 0.16 * q.y;
  vec3 color = mix(hondo, medio, smoothstep(0.28, 0.52, n));
  color = mix(color, claro, smoothstep(0.50, 0.78, n + 0.10 * fuerza));
  color = mix(color, hondo, 0.35 * smoothstep(0.72, 1.0, length(q)) * (1.0 - smoothstep(-0.6, 0.6, q.y)));
  float adentro = 1.0 - smoothstep(borde - 3.0 / lado.x, borde + 3.0 / lado.x, r);
  float halo = (0.12 + 0.30 * fuerza) * exp(-max(r - borde, 0.0) * 13.0) * (1.0 - smoothstep(0.90, 1.0, r));
  float alfa = max(adentro, halo);
  gl_FragColor = vec4(mix(medio, color, adentro) * alfa, alfa);
}`

/** «#8a8dff» → [0.54, 0.55, 1]. Los colores salen de globals.css, no se repiten acá. */
function colorDe(nombre: string): number[] {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim().slice(1)
  // Al compilar, «#eeeeff» queda abreviado como «#eef».
  const largo = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex
  return [0, 2, 4].map((i) => parseInt(largo.slice(i, i + 2), 16) / 255)
}

function preparar(gl: WebGLRenderingContext) {
  const programa = gl.createProgram()
  for (const [tipo, codigo] of [[gl.VERTEX_SHADER, VERTICES], [gl.FRAGMENT_SHADER, COLORES]] as const) {
    const parte = gl.createShader(tipo)
    if (!parte) return null
    gl.shaderSource(parte, codigo)
    gl.compileShader(parte)
    gl.attachShader(programa, parte)
  }
  gl.linkProgram(programa)
  if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return null
  gl.useProgram(programa)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const punto = gl.getAttribLocation(programa, "p")
  gl.enableVertexAttribArray(punto)
  gl.vertexAttribPointer(punto, 2, gl.FLOAT, false, 0, 0)
  const dato = (n: string) => gl.getUniformLocation(programa, n)
  gl.uniform3fv(dato("hondo"), colorDe("--primary-500"))
  gl.uniform3fv(dato("medio"), colorDe("--primary-300"))
  gl.uniform3fv(dato("claro"), colorDe("--primary-50"))
  return { lado: dato("lado"), fase: dato("fase"), fuerza: dato("fuerza") }
}

const callado = () => 0

/** `nivel` dice qué tan fuerte suena la voz en este instante, de 0 a 1. */
export function Orbe({ estado, nivel = callado, className }: { estado: Movimiento; nivel?: () => number; className?: string }) {
  const marco = useRef<HTMLSpanElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const ahora = useRef({ estado, nivel })
  useEffect(() => { ahora.current = { estado, nivel } })

  useEffect(() => {
    const c = lienzo.current
    const gl = c?.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true })
    const datos = gl && preparar(gl)
    if (!c || !gl || !datos) return
    const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const caja = marco.current!
    let cuadro = 0, antes = performance.now(), fase = 4, velocidad = 0.25, fuerza = 0.06

    const dibujar = (t: number) => {
      const dt = Math.min(Math.max(t - antes, 0) / 1000, 0.05)
      antes = t
      const m = MOVIMIENTO[ahora.current.estado]
      velocidad += (m.velocidad - velocidad) * (1 - Math.exp(-dt * 4))
      fase += dt * velocidad
      const meta = Math.min(1, m.base + m.vaiven * Math.sin(t / 700) + 0.75 * ahora.current.nivel())
      fuerza += (meta - fuerza) * (1 - Math.exp(-dt * 12))

      const px = Math.round(c.clientWidth * Math.min(window.devicePixelRatio || 1, 2))
      if (px && c.width !== px) { c.width = c.height = px; gl.viewport(0, 0, px, px) }
      gl.uniform2f(datos.lado, c.width, c.height)
      gl.uniform1f(datos.fase, fase)
      gl.uniform1f(datos.fuerza, fuerza)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      caja.dataset.dibujado = "si"
      if (!sinMovimiento) cuadro = requestAnimationFrame(dibujar)
    }
    const perdido = (e: Event) => { e.preventDefault(); cancelAnimationFrame(cuadro); delete caja.dataset.dibujado }
    c.addEventListener("webglcontextlost", perdido)
    cuadro = requestAnimationFrame(dibujar)
    return () => { cancelAnimationFrame(cuadro); c.removeEventListener("webglcontextlost", perdido) }
  }, [])

  return (
    <span ref={marco} aria-hidden className={cn("group/orbe relative block shrink-0", className)}>
      <span className={cn("absolute inset-[14%] rounded-full group-data-[dibujado]/orbe:hidden", FONDO_ORBE)} />
      <canvas ref={lienzo} className="absolute inset-0 size-full" />
    </span>
  )
}
