"use client"

import { useCallback, useEffect, useState } from "react"
import { EnlaceHoja } from "@/components/enlace-hoja"
import { MarcaAgua } from "@/components/marca-agua"
import { usePermisos } from "@/components/permisos-provider"
import { toast } from "sonner"
import { VolverPasoDialog } from "@/components/volver-paso-dialog"
import { destinosAdelante, destinosVolver, type PasoElegible } from "@/lib/pasos-orden"
import { api } from "@/lib/api"
import { desdeHaceCorto, fechaCorta } from "@/lib/fechas"
import {
  PASOS_DE_PLANTA, PASOS_ORDENADOS, TITULO_PASO,
  type ClavePaso, type EstadoOrden, type OrdenTrabajo, type QcRegistro, type ResultadoQc,
} from "@/lib/api/types"
import { PageContainer } from "@/components/ui/page-container"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Check, ChevronDown, ChevronLeft, ClipboardCheck, ClipboardList, Clock, Droplet, FileText, Layers, ListChecks,
  Pencil, Plus, Receipt, RotateCcw, Scissors, Users, X, type LucideIcon,
} from "lucide-react"
import { SkeletonLista } from "@/components/ui/skeleton"
import { QcRegistroDialog } from "./qc-registro-dialog"
import { OrdenPlazoPanel } from "./orden-plazo-panel"

const ESTADO_BADGE: Record<EstadoOrden, { label: string; variant: "neutral" | "warn" | "info" | "ok" | "bad" }> = {
  borrador:   { label: "Borrador",   variant: "neutral" },
  pendiente:  { label: "Pendiente",  variant: "warn" },
  en_proceso: { label: "En Proceso", variant: "info" },
  completada: { label: "Completada", variant: "ok" },
  cancelada:  { label: "Cancelada",  variant: "bad" },
}

function estadoBadge(estado: EstadoOrden) {
  const s = ESTADO_BADGE[estado] ?? { label: estado, variant: "neutral" as const }
  return <Badge variant={s.variant}>{s.label}</Badge>
}

function Field({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "") return null
  return (
    <div className="min-w-0">
      <small className="block text-base font-medium text-foreground-2">{label}</small>
      <b className="mt-1 block break-words text-xl font-bold leading-snug text-foreground">{value}</b>
    </div>
  )
}

function FullRow({ label, value }: { label: string; value?: string | number | null }) {
  if (value == null || value === "") return null
  return (
    <div className="col-span-full">
      <Field label={label} value={value} />
    </div>
  )
}

/** Tarjeta del bento (`.card` de la maqueta): ícono en círculo suave + título de sección. */
function Tarjeta({
  icon: Icon, title, action, className = "", children,
}: {
  icon: LucideIcon
  title: string
  action?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`rounded-3xl bg-card p-5 shadow-card sm:px-7 sm:py-[1.625rem] dark:border dark:border-border ${className}`}>
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-lila">
          <Icon className="size-[1.375rem]" strokeWidth={1.75} />
        </span>
        <h3 className="min-w-0 flex-1 font-display text-2xl font-bold text-foreground max-sm:basis-[60%]">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Tarjeta con sus datos en dos columnas (una sola en la columna lateral). */
function Section({
  icon, title, children, uno = false, className = "",
}: { icon: LucideIcon; title: string; children: React.ReactNode; uno?: boolean; className?: string }) {
  return (
    <Tarjeta icon={icon} title={title} className={className}>
      <div className={`grid gap-x-5 gap-y-5 ${uno ? "grid-cols-1" : "grid-cols-2"}`}>{children}</div>
    </Tarjeta>
  )
}

// ─── Hero: el pedido y el recorrido por las cinco etapas ────────────────────

type EstadoPaso = "hecho" | "ahora" | "falta"

const ICONO_PASO: Record<ClavePaso, LucideIcon> = {
  orden_trabajo: ClipboardList,
  extrusion:     Layers,
  impresion:     Droplet,
  troquelado:    Scissors,
  finalizado:    Check,
}

/** «Tomás Aparicio» → «Tomás A.»: cabe bajo el paso y se lee igual en la planta. */
function nombreCorto(nombre?: string | null): string {
  const p = (nombre ?? "").trim().split(/\s+/).filter(Boolean)
  if (p.length === 0) return ""
  return p.length === 1 ? p[0] : `${p[0]} ${p[1][0].toUpperCase()}.`
}

/** «11/12» a partir de un día suelto o un momento ISO (la maqueta no lleva el año). */
const diaMes = (iso: string | null | undefined) => (iso ? fechaCorta(iso).slice(0, 5) : "")

/** «hace 13 días», «hace 2 h 15 min», «recién». */
const hace = (iso: string | null) => {
  const c = desdeHaceCorto(iso)
  return c && c !== "recién" ? `hace ${c}` : c
}

/** Une las partes que existan con « · ». */
const unir = (...partes: (string | null | undefined | false)[]) => partes.filter(Boolean).join(" · ")

/**
 * En qué paso está la orden, para pintar los cinco pasos.
 *
 * La fuente buena es el tablero de planta (`claveActual`: en qué paso lo
 * encontró). Si la orden no aparece ahí —el tablero trae sólo las 20 más
 * recientes de cada paso, o la consulta falló— se deduce de lo que la propia
 * orden sabe: su estado y las fechas que escribió cada escaneo.
 *
 * Devuelve cuántos pasos están HECHOS (desde el primero) y cuál es el «ahora»
 * (`-1` si ninguno: orden completada o cancelada).
 */
function recorrido(orden: OrdenTrabajo, claveActual: ClavePaso | null): { hechos: number; ahora: number } {
  if (orden.estado === "completada" || claveActual === "finalizado") return { hechos: 5, ahora: -1 }
  if (orden.estado === "cancelada") return { hechos: 1, ahora: -1 }
  if (claveActual) {
    const i = PASOS_ORDENADOS.indexOf(claveActual)
    return { hechos: i, ahora: i }
  }
  if (orden.estado === "borrador" || orden.estado === "pendiente") return { hechos: 0, ahora: 0 }
  // En proceso sin ubicación conocida: el último paso con fecha es el que viene.
  const fechas = [true, !!orden.fecha_extrusion, !!orden.fecha_impresion, !!orden.fecha_troquelado]
  let ultimo = 0
  fechas.forEach((hay, i) => { if (hay) ultimo = i })
  const sig = Math.max(ultimo, 1)
  return { hechos: sig, ahora: Math.min(sig, 3) }
}

function Hero({ orden, ubicacion, elegibles, cambiando, onCambiando, onElegirPaso }: {
  orden: OrdenTrabajo
  ubicacion: { clave: ClavePaso; lugar: string; desde: string | null; operario: string | null; enMaquina: boolean } | null
  /** Los pasos donde se puede dejar la orden: los de antes y los que vienen. */
  elegibles: PasoElegible[]
  /** Se apretó «Cambiar proceso»: los pasos se pueden tocar. */
  cambiando: boolean
  onCambiando: (si: boolean) => void
  /** Abre la confirmación con ese paso. Sin esto (sin permiso) no hay botón. */
  onElegirPaso?: (paso: PasoElegible) => void
}) {
  const { hechos, ahora } = recorrido(orden, ubicacion?.clave ?? null)
  const estadoDe = (i: number): EstadoPaso => (i < hechos ? "hecho" : i === ahora ? "ahora" : "falta")

  const nombreProducto = orden.producto_nombre
    ? unir(orden.producto_nombre, orden.producto_volumen_cantidad != null &&
        `${orden.producto_volumen_cantidad} ${orden.producto_volumen_unidad ?? ""}`.trim())
    : null

  // Lo que cada paso dice debajo del nombre: cuándo y quién, o «Todavía no».
  const detalle = (i: number, st: EstadoPaso): string => {
    if (st === "falta") return "Todavía no"
    return detalleHecho(i, st) || "Sin cargar"
  }
  const detalleHecho = (i: number, st: EstadoPaso): string => {
    switch (PASOS_ORDENADOS[i]) {
      case "orden_trabajo":
        return unir(diaMes(orden.fecha), nombreCorto(orden.creador_nombre ?? orden.responsable_nombre))
      case "extrusion":
        return unir(diaMes(orden.fecha_extrusion), nombreCorto(orden.operador_extrusion))
      case "impresion":
        return st === "ahora" && ubicacion
          ? unir(hace(ubicacion.desde), nombreCorto(ubicacion.operario))
          : unir(diaMes(orden.fecha_impresion), nombreCorto(orden.operador_impresion))
      case "troquelado":
        return st === "ahora" && ubicacion
          ? unir(hace(ubicacion.desde), nombreCorto(ubicacion.operario))
          : unir(diaMes(orden.fecha_troquelado), nombreCorto(orden.operador_troquelado))
      case "finalizado":
        return unir(diaMes(orden.fecha_cierre), nombreCorto(orden.operador_cierre))
    }
  }

  return (
    <section className="bg-hero relative isolate flex flex-col gap-1.5 overflow-clip rounded-3xl px-5 py-6 text-white sm:px-7 sm:py-[1.625rem]">
      <MarcaAgua />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 text-xl font-bold">{nombreProducto ?? "Sin producto específico"}</span>
        {ubicacion?.enMaquina && (
          <span className="inline-flex h-[2.125rem] items-center gap-2 rounded-full bg-white/15 px-3.5 text-[0.9375rem] font-semibold">
            <i className="size-[0.5625rem] rounded-full bg-gold" />
            {unir(`En ${ubicacion.lugar}`, hace(ubicacion.desde))}
          </span>
        )}
      </div>

      {orden.cantidad != null && (
        <p className="mt-2 flex flex-wrap items-end gap-x-3">
          <b className="font-display text-[3.5rem] font-normal leading-none tabular-nums sm:text-[5rem]">
            {orden.cantidad.toLocaleString("es-AR")}
          </b>
          <span className="pb-2.5 text-xl font-bold">etiquetas</span>
        </p>
      )}

      <p className="text-base text-white/85">
        {orden.cliente_nombre ?? `Cliente #${orden.cliente_id}`}
        {orden.lote && <> · lote <span className="font-mono">{orden.lote}</span></>}
      </p>

      {/* «Cambiar proceso»: un solo botón. Los pasos se tocan SÓLO después de
          apretarlo, así nadie cambia una orden por tocar un paso sin querer. */}
      {onElegirPaso && elegibles.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <p className="min-h-11 content-center text-base font-semibold" aria-live="polite">
            {cambiando && "Tocá el paso donde tiene que quedar la orden."}
            {cambiando && orden.estado !== "completada" && orden.puede_cerrar === false && " La finaliza el responsable de la orden o un administrador."}
          </p>
          <button
            type="button"
            onClick={() => onCambiando(!cambiando)}
            aria-pressed={cambiando}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              cambiando ? "bg-white text-[#1D206B] hover:bg-white/90" : "bg-white/15 hover:bg-white/25"
            }`}
          >
            {cambiando
              ? <><X className="size-5" strokeWidth={2.4} /> Cancelar</>
              : <><ListChecks className="size-5" strokeWidth={2.2} /> Cambiar proceso</>}
          </button>
        </div>
      ) : <div className="mt-2" />}

      {/* El recorrido en una línea: blanca hasta donde llegó la orden, apagada
          en lo que falta. En el celular baja; desde `md` va de costado. */}
      <ol className="-mx-2.5 mt-2 grid gap-1.5 md:grid-cols-5">
        {PASOS_ORDENADOS.map((clave, i) => {
          const st = estadoDe(i)
          const Icono = ICONO_PASO[clave]
          // Con «Cambiar proceso» apretado, cualquier paso que no sea el actual
          // se toca para dejar la orden ahí. «Orden de trabajo» es dejarla sin
          // arrancar.
          const destino: PasoElegible = clave === "orden_trabajo" ? "sin_arrancar" : clave
          const tocable = cambiando && !!onElegirPaso && st !== "ahora" && elegibles.includes(destino)
          const clases = "flex h-full w-full items-center gap-3.5 rounded-[1.125rem] p-2.5 text-left md:flex-col md:items-start md:gap-3"
          const contenido = (
            <>
              <span className={`grid size-11 shrink-0 place-items-center rounded-full ${
                st === "ahora" ? "bg-white text-[#1D206B] ring-[0.375rem] ring-white/25"
                : st === "hecho" ? "bg-white text-[#1D206B]"
                : "border-2 border-white/35 text-white/80"
              }`}>
                {st === "hecho" ? <Check className="size-5" strokeWidth={2.8} /> : <Icono className="size-5" strokeWidth={2.2} />}
              </span>
              <span className="min-w-0">
                <b className={`block leading-tight ${
                  st === "ahora" ? "text-xl font-bold" : st === "hecho" ? "text-[1.0625rem] font-bold" : "text-[1.0625rem] font-semibold text-white/80"
                }`}>
                  {TITULO_PASO[clave]}
                </b>
                <small className={`mt-0.5 block text-[0.9375rem] ${st === "falta" ? "text-white/75" : "text-white/90"}`}>
                  {detalle(i, st)}
                </small>
              </span>
            </>
          )
          return (
            <li key={clave} className="relative" aria-current={st === "ahora" ? "step" : undefined}>
              {/* El tramo hasta el paso siguiente: del borde de este círculo al
                  del próximo (círculo 2.75rem, relleno 0.625rem, separación 0.375rem). */}
              {i < PASOS_ORDENADOS.length - 1 && (
                <span
                  aria-hidden
                  className={`pointer-events-none absolute -bottom-4 left-[1.875rem] top-[3.375rem] w-1 md:-right-4 md:bottom-auto md:left-[3.375rem] md:top-[1.875rem] md:h-1 md:w-auto ${
                    estadoDe(i + 1) === "falta" ? "bg-white/25" : "bg-white"
                  }`}
                />
              )}
              {tocable ? (
                <button
                  type="button"
                  onClick={() => onElegirPaso(destino)}
                  title={`Dejar la orden en ${TITULO_PASO[clave]}`}
                  className={`${clases} cursor-pointer outline-2 -outline-offset-2 outline-dashed outline-white/70 transition-colors hover:bg-white/15 hover:outline-solid hover:outline-white focus-visible:outline-solid focus-visible:outline-white`}
                >
                  {contenido}
                </button>
              ) : (
                <div className={clases}>{contenido}</div>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

// ─── Control de calidad (registros QC) ───────────────────────────────────────

type QcRegistroExt = QcRegistro & {
  plantilla_nombre?: string | null
  usuario_nombre?: string | null
}

const RESULTADO_BADGE: Record<ResultadoQc, { label: string; variant: "ok" | "bad" | "warn" }> = {
  aprobado:  { label: "Aprobado",  variant: "ok" },
  rechazado: { label: "Rechazado", variant: "bad" },
  observado: { label: "Observado", variant: "warn" },
}

function resultadoBadge(resultado: ResultadoQc) {
  const s = RESULTADO_BADGE[resultado] ?? { label: resultado, variant: "warn" as const }
  return <Badge variant={s.variant}>{s.label}</Badge>
}

const QC_ETAPA_LABEL: Record<string, string> = {
  extrusion:  "Extrusión",
  impresion:  "Impresión",
  troquelado: "Troquelado",
}

function QcControlesSection({ ordenId }: { ordenId: number }) {
  const [registros, setRegistros] = useState<QcRegistroExt[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [expandido, setExpandido] = useState<number | null>(null)
  const [nuevoControl, setNuevoControl] = useState(false)

  const fetchRegistros = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const data = await api.calidad.registros(ordenId)
      setRegistros(data as QcRegistroExt[])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar controles")
    } finally {
      setLoading(false)
    }
  }, [ordenId])

  useEffect(() => {
    fetchRegistros()
  }, [fetchRegistros])

  const fmtFechaHora = (d?: string | null) =>
    d ? new Date(d).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"

  return (
    <Tarjeta
      icon={ClipboardCheck}
      title="Control de calidad"
      action={
        <Button size="sm" variant="outline" onClick={() => setNuevoControl(true)} className="gap-1.5 max-sm:h-11 max-sm:w-full">
          <Plus className="size-4" /> Nuevo control
        </Button>
      }
    >
      {loading ? (
        <SkeletonLista filas={2} aviso="Cargando los controles…" className="min-h-14 border-b border-border px-0 last:border-0" />
      ) : error ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-bad-soft px-4 py-3">
          <p className="min-w-0 flex-1 text-[0.9375rem] font-semibold text-bad">{error}</p>
          <Button size="sm" variant="outline" onClick={() => fetchRegistros()} className="shrink-0 gap-1.5">
            <RotateCcw className="size-4" /> Reintentar
          </Button>
        </div>
      ) : registros.length === 0 ? (
        <p className="text-base text-foreground-2">Sin controles registrados.</p>
      ) : (
        <div className="divide-y divide-border">
          {registros.map((r) => {
            const abierto = expandido === r.id
            return (
              <div key={r.id}>
                <button
                  type="button"
                  onClick={() => setExpandido(abierto ? null : r.id)}
                  aria-expanded={abierto}
                  className="flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 py-3 text-left"
                >
                  <span className="font-mono text-[0.9375rem] text-foreground-2 shrink-0">
                    {fmtFechaHora(r.created_at)}
                  </span>
                  <span className="text-[1.0625rem] font-bold text-foreground shrink-0">
                    {QC_ETAPA_LABEL[r.etapa] ?? r.etapa}
                  </span>
                  {resultadoBadge(r.resultado)}
                  <span className="ml-auto truncate text-[0.9375rem] text-foreground-2">
                    {r.usuario_nombre || r.user_email || "—"}
                  </span>
                  <ChevronDown className={`size-5 shrink-0 text-foreground-2 transition-transform ${abierto ? "rotate-180" : ""}`} />
                </button>

                {abierto && (
                  <div className="space-y-2 pb-4">
                    {r.plantilla_nombre && (
                      <p className="text-[0.9375rem] text-foreground-2">
                        Plantilla: <span className="font-semibold text-foreground">{r.plantilla_nombre}</span>
                      </p>
                    )}
                    {r.items.length > 0 ? (
                      <div className="space-y-1.5">
                        {r.items.map((item) => (
                          <div key={item.id} className="flex items-start gap-2 text-[0.9375rem]">
                            {item.cumple
                              ? <Check className="size-4 text-ok shrink-0 mt-1" />
                              : <X className="size-4 text-bad shrink-0 mt-1" />}
                            <div className="min-w-0">
                              <span className="font-semibold text-foreground">{item.item_descripcion}</span>
                              {item.valor && (
                                <span className="text-foreground-2"> · {item.valor}</span>
                              )}
                              {item.observacion && (
                                <p className="text-foreground-2">{item.observacion}</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[0.9375rem] text-foreground-2">Sin ítems de checklist.</p>
                    )}
                    {r.observaciones && (
                      <p className="border-t border-border pt-2 text-[0.9375rem] text-foreground-2">
                        {r.observaciones}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {nuevoControl && (
        <QcRegistroDialog
          ordenId={ordenId}
          onClose={() => setNuevoControl(false)}
          onSaved={fetchRegistros}
        />
      )}
    </Tarjeta>
  )
}

interface Props {
  orden: OrdenTrabajo
  /** Vuelve al listado de órdenes. */
  onBack: () => void
  onEdit: () => void
  /**
   * La orden cambió desde el panel de plazo (se verificó, se desverificó o se
   * marcó para rehacer). La página la vuelve a pedir: si no, el estado que se
   * ve queda viejo y el botón vuelve a ofrecer lo que ya se hizo.
   */
  onCambio?: () => void
}

/**
 * Detalle de una orden de trabajo, como página completa (`/ordenes/[id]`).
 * Antes era un diálogo encima del listado; ahora tiene su propia dirección,
 * se puede abrir en otra pestaña y el «atrás» del navegador vuelve a la lista.
 */
export function OrdenDetalle({ orden, onBack, onEdit, onCambio }: Props) {
  const { can, isAdmin } = usePermisos()
  const puedeCerrar = orden.puede_cerrar ?? isAdmin
  // El paso que se tocó para dejar la orden ahí (null: diálogo cerrado).
  const [eligiendo, setEligiendo] = useState<PasoElegible | null>(null)
  // «Cambiar proceso» apretado: los pasos se pueden tocar.
  const [cambiando, setCambiando] = useState(false)
  // Lo mismo que exige el escaneo: quien puede marcar un paso puede corregirlo.
  const puedeElegir = can("ordenes:editar")
  const elegibles: PasoElegible[] = [...destinosVolver(orden), ...destinosAdelante(orden, puedeCerrar)]

  const coloresActivos = orden.impresion_colores?.filter(Boolean) ?? []

  const fmtFecha = (d?: string | null) =>
    d ? new Date(d + "T00:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" }) : null

  // Dónde está la orden AHORA, del tablero de planta: alimenta el «En ReinaFlex ·
  // hace 3 h» y el paso «ahora» del recorrido. Si la consulta falla el
  // recorrido se deduce de la propia orden (ver `recorrido`): no vale romper el detalle.
  const [ubicacion, setUbicacion] = useState<{
    clave: ClavePaso; lugar: string; desde: string | null; operario: string | null; enMaquina: boolean
  } | null>(null)

  useEffect(() => {
    let vivo = true
    api.produccion.tablero()
      .then((t) => {
        if (!vivo) return
        for (const paso of t.pasos) {
          const o = paso.ordenes.find((x) => x.id === orden.id)
          if (!o) continue
          setUbicacion({
            clave: paso.clave,
            lugar: o.maquina ?? TITULO_PASO[paso.clave],
            desde: o.desde,
            operario: o.operario,
            enMaquina: o.en_maquina && PASOS_DE_PLANTA.includes(paso.clave),
          })
          return
        }
        setUbicacion(null)
      })
      .catch(() => { /* sin tablero: el recorrido se deduce de la orden */ })
    return () => { vivo = false }
    // `orden` y no sólo `orden.id`: cuando la página la recarga (por ejemplo
    // después de volver a un paso) el tablero también cambió.
  }, [orden])

  const hayImpresion = !!(orden.impresion_frente || orden.impresion_observaciones || orden.impresion_cilindro != null || orden.operador_impresion || orden.impresion_maquina || coloresActivos.length > 0)
  const hayTroquelado = !!(orden.troquelado_cierre != null || orden.troquelado_ancho != null || orden.troquelado_alto != null || orden.troquelado_envase || orden.troquelado_maquina || orden.operador_troquelado || orden.troquelado_observaciones)
  const etapasConDatos = 1 + (hayImpresion ? 1 : 0) + (hayTroquelado ? 1 : 0)
  const hayTotales = orden.total_final != null || !!orden.observaciones || orden.cantidad_producida != null

  return (
    <PageContainer>
        {/* Cabecera de la página: volver, número + estado, acciones */}
        <header className="flex flex-col gap-1">
          <button
            type="button"
            onClick={onBack}
            className="-ml-2 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full px-2 text-base font-semibold text-foreground-2 transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-[1.125rem]" /> Órdenes de trabajo
          </button>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="font-mono text-[1.75rem] font-normal leading-none tracking-[0.02em] text-foreground md:text-[2.5rem]">
                {orden.numero}
              </h1>
              {estadoBadge(orden.estado)}
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Button asChild variant="outline" className="gap-2">
                <EnlaceHoja tipo="ordenes" id={orden.id}>
                  <FileText className="size-5" /> Ver PDF
                </EnlaceHoja>
              </Button>
              <Button onClick={onEdit} className="gap-2">
                <Pencil className="size-5" /> Editar
              </Button>
            </div>
          </div>
        </header>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">

          {/* ── Columna principal ── */}
          <div className="flex min-w-0 flex-col gap-5">
            <Hero
              orden={orden}
              ubicacion={ubicacion}
              elegibles={elegibles}
              cambiando={cambiando}
              onCambiando={setCambiando}
              onElegirPaso={puedeElegir ? setEligiendo : undefined}
            />

            {/* Las tres etapas: de a tres cuando entran; si no, Extrusión (la
                más larga) a la izquierda y las otras dos apiladas a la derecha.
                Así no queda media pantalla vacía al lado de una sola tarjeta. */}
            <div className="@container">
            <div className={`grid gap-5 md:grid-cols-2 ${etapasConDatos === 3 ? "@6xl:grid-cols-3" : ""}`}>
              {/* Extrusión */}
              <Section
                icon={Layers}
                title="Extrusión"
                className={etapasConDatos === 1 ? "md:col-span-2" : etapasConDatos === 3 ? "md:row-span-2 @6xl:row-span-1" : ""}
              >
                <Field label="Color" value={orden.extrusion_color} />
                <Field label="Micronaje" value={orden.extrusion_espesor != null ? `${orden.extrusion_espesor} µ` : "60 µ"} />
                <Field label="Ancho" value={orden.extrusion_ancho != null ? `${orden.extrusion_ancho} mm` : null} />
                <Field label="Cant. bobinas" value={orden.extrusion_cant_bob} />
                <Field label="Tratamiento" value={orden.extrusion_trat} />
                <Field label="Formulación" value={orden.extrusion_formulacion} />
                <Field label="Máquina" value={orden.extrusion_maquina} />
                <Field label="Operador" value={orden.operador_extrusion} />
                <FullRow label="Observaciones" value={orden.extrusion_observaciones} />
                {orden.bobinas && orden.bobinas.length > 0 && (
                  <div className="col-span-full flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                    <span className="w-full text-sm font-semibold text-muted-foreground">Bobinas</span>
                    {orden.bobinas.map((b, i) => (
                      <span key={b.id ?? i} className="flex items-baseline gap-2 rounded-[0.875rem] bg-subtle px-3 py-2 text-[0.9375rem]">
                        <span className="font-semibold text-muted-foreground">#{i + 1}</span>
                        <b className="font-bold text-foreground">{b.metros ?? "—"} m</b>
                        <small className="text-sm text-foreground-2">{b.kg_bob ?? "—"} kg</small>
                      </span>
                    ))}
                  </div>
                )}
              </Section>

              {/* Impresión */}
              {hayImpresion && (
                <Section icon={Droplet} title="Impresión">
                  <Field label="Frente" value={orden.impresion_frente} />
                  <Field label="Cilindro" value={orden.impresion_cilindro != null ? `${orden.impresion_cilindro} mm` : null} />
                  <Field label="Máquina" value={orden.impresion_maquina} />
                  <Field label="Operador" value={orden.operador_impresion} />
                  <FullRow label="Observaciones" value={orden.impresion_observaciones} />
                  {coloresActivos.length > 0 && (
                    <div className="col-span-full flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
                      <span className="w-full text-sm font-semibold text-muted-foreground">Colores</span>
                      {coloresActivos.map((c, i) => (
                        <span key={i} className="inline-flex h-[2.125rem] items-center rounded-full bg-subtle px-3.5 text-[0.9375rem] font-semibold text-foreground">
                          {i + 1}. {c}
                        </span>
                      ))}
                    </div>
                  )}
                </Section>
              )}

              {/* Troquelado */}
              {hayTroquelado && (
                <Section icon={Scissors} title="Troquelado">
                  <Field label="Cierre" value={orden.troquelado_cierre != null ? String(orden.troquelado_cierre) : null} />
                  {/* Las órdenes viejas tienen ancho y no cierre: el dato ya cargado
                      se sigue mostrando en vez de desaparecer del historial. */}
                  <Field label="Ancho" value={orden.troquelado_ancho != null ? `${orden.troquelado_ancho} mm` : null} />
                  <Field label="Alto" value={orden.troquelado_alto != null ? `${orden.troquelado_alto} cm` : null} />
                  <Field label="Envase" value={orden.troquelado_envase} />
                  <Field label="Máquina" value={orden.troquelado_maquina} />
                  <Field label="Operador" value={orden.operador_troquelado} />
                  <FullRow label="Observaciones" value={orden.troquelado_observaciones} />
                </Section>
              )}
            </div>
            </div>

            {(orden.control_calidad || orden.total_final != null || orden.observaciones) && (
            <div className="grid gap-5 md:grid-cols-2">
              {/* Control de Calidad (observaciones de la orden) */}
              {orden.control_calidad && (
                <Section icon={ClipboardCheck} title="Observaciones de calidad" className={hayTotales ? "" : "md:col-span-2"}>
                  <FullRow label="Observaciones" value={orden.control_calidad} />
                </Section>
              )}

              {/* Totales */}
              {hayTotales && (
                <Section icon={Receipt} title="Totales" className={orden.control_calidad ? "" : "md:col-span-2"}>
                  {/* CU-04: lo que se contó al cerrar, y por qué no es lo pedido. */}
                  <Field label="Etiquetas hechas" value={orden.cantidad_producida?.toLocaleString("es-AR")} />
                  <FullRow label="Por qué no son las pedidas" value={orden.diferencia_constancia} />
                  <Field label="Total final" value={orden.total_final?.toLocaleString("es-AR", { style: "currency", currency: "ARS" })} />
                  <FullRow label="Observaciones" value={orden.observaciones} />
                </Section>
              )}
            </div>
            )}

            {/* Control de calidad — registros QC */}
            <QcControlesSection ordenId={orden.id} />
          </div>

          {/* ── Columna lateral ── */}
          <div className="flex min-w-0 flex-col gap-5">
            <Section icon={Users} title="Datos generales" uno>
              <Field
                label="Cliente"
                value={orden.cliente_nombre
                  ? (orden.cliente_numero != null ? `#${orden.cliente_numero} · ${orden.cliente_nombre}` : orden.cliente_nombre)
                  : `#${orden.cliente_id}`}
              />
              <Field label="Fecha" value={fmtFecha(orden.fecha)} />
              <Field label="Responsable" value={orden.responsable_nombre} />
            </Section>

            {/* Plazo, verificación y retrabajo (RF-05 · RF-11 · RF-16).
                Va ARRIBA de las fechas a propósito: lo primero que se
                pregunta de una orden abierta es si sale en fecha. */}
            <OrdenPlazoPanel orden={orden} onCambio={onCambio} />

            {/* Fechas por etapa */}
            <Tarjeta icon={Clock} title="Fechas por etapa">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {[
                  ["Diseño",     orden.fecha_diseno],
                  ["Preprensa",  orden.fecha_preprensa],
                  ["Extrusión",  orden.fecha_extrusion],
                  ["Impresión",  orden.fecha_impresion],
                  ["Troquelado", orden.fecha_troquelado],
                  ["Entrega",    orden.fecha_entrega],
                ].map(([label, val]) => (
                  <div key={label as string} className="rounded-2xl bg-subtle px-3.5 py-3">
                    <small className="block text-sm text-muted-foreground">{label as string}</small>
                    <b className="mt-0.5 block text-[1.0625rem] font-bold text-foreground" title={val ? fechaCorta(val as string) : undefined}>
                      {val ? diaMes(val as string) : "—"}
                    </b>
                  </div>
                ))}
              </div>
            </Tarjeta>

            {/* Metadata */}
            <p className="text-center text-sm text-muted-foreground">
              {orden.created_at && <>Creada: {new Date(orden.created_at).toLocaleString("es-AR")}</>}
              {orden.created_at && orden.updated_at && " · "}
              {orden.updated_at && <>Modificada: {new Date(orden.updated_at).toLocaleString("es-AR")}</>}
            </p>
          </div>
        </div>

        <VolverPasoDialog
          orden={orden}
          inicial={eligiendo ?? undefined}
          conAdelante
          puedeCerrar={puedeCerrar}
          open={eligiendo !== null}
          onOpenChange={(abierto) => { if (!abierto) setEligiendo(null) }}
          onHecho={(_paso, advertencia) => {
            setCambiando(false)
            // Cerrar sin ningún pase de planta se permite, pero se avisa.
            if (advertencia) toast.warning(advertencia)
            onCambio?.()
          }}
        />
    </PageContainer>
  )
}
