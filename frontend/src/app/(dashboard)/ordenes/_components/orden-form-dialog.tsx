"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { nombreDeProducto } from "@/lib/producto"
import type { Bobina, Cliente, ClienteProducto, EstadoOrden, Maquina, OrdenTrabajo, UserAdmin } from "@/lib/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Selector } from "@/components/ui/selector"
import {
  Loader2, Search, ChevronDown, Check, ChevronLeft, ChevronRight,
  ClipboardList, Layers, Printer, Scissors, PackageCheck, CalendarDays,
  RefreshCw,
  type LucideIcon,
} from "lucide-react"
import { SkeletonLista } from "@/components/ui/skeleton"
import {
  ElegirMaquina, armarOpciones, opcionDeMaquina,
  type MaquinaElegida, type Opcion as OpcionMaquina,
} from "./elegir-maquina"
import type { OrderPrefill } from "@/types/orden-prefill"
import { llenarLoQueEspera, registrarOrden, type LlenarOrden } from "@/lib/orden-en-pantalla"
import { useSinGuardar } from "@/lib/sin-guardar"
import {
  MARGEN_METROS, altoEnMetros, calcularMetrosExtrusion,
  fechaLegible, formatoAr, leerLamina, metrosCrudos,
} from "./venus"

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Bobina con n° de lote (el tipo base aún no lo expone) */
type BobinaForm = Bobina & { numero_lote?: string | null }

/**
 * El nombre de una impresora, envuelto como elección.
 *
 * El `valor` es lo único que le importa al backend —tiene que ser el nombre o
 * el código de una máquina ACTIVA del catálogo, o devuelve 400— y acá siempre
 * viene de ahí: o de `cliente_productos.maquina_impresora_nombre`, que es una
 * FK al catálogo, o de una orden que ya pasó por esa validación. El `label` es
 * el mismo texto porque es como la nombra la planta.
 */
function maquinaDesdeNombre(nombre?: string | null): MaquinaElegida | null {
  const texto = nombre?.trim()
  if (!texto) return null
  return { id: texto, label: texto, valor: texto }
}

/** Rótulo de campo del formulario (el `.ce` de la maqueta). */
const ROTULO = "mb-1.5 block text-[0.9375rem] font-semibold text-foreground-2"

const STEPS: { id: number; label: string; icon: LucideIcon }[] = [
  { id: 1, label: "General",      icon: ClipboardList },
  { id: 2, label: "Extrusión",    icon: Layers        },
  { id: 3, label: "Impresión",    icon: Printer       },
  { id: 4, label: "Troquelado",   icon: Scissors      },
  { id: 5, label: "Finalización", icon: PackageCheck  },
]

/** En qué pasos está cada casillero que puede llenar el asistente. */
const PASOS_DE: Record<string, number[]> = {
  cliente_id: [1], cliente_producto_id: [1], cantidad: [1, 5], fecha_comprometida: [1], estado: [1], troquelado_alto: [1, 4],
  extrusion_ancho: [2], extrusion_espesor: [2], extrusion_color: [2],
  impresion_maquina: [3], impresion_cilindro: [3], impresion_retroverso: [3],
  troquelado_cierre: [4], troquelado_envase: [4],
  control_calidad: [5], observaciones: [5],
}

/**
 * Un dato ya cargado, de sólo lectura, para el resumen del último paso.
 *
 * Cuando el dato falta dice «—» en gris en vez de dejar el renglón vacío: un
 * hueco en blanco se lee como «eso está bien así», y no es lo mismo que «esto
 * quedó sin cargar». El que firma la orden tiene que poder distinguirlos.
 */
function DatoResumen({ label, valor, sufijo }: { label: string; valor?: string | number | null; sufijo?: string }) {
  const vacio = valor == null || valor === ""
  return (
    <div className="min-w-0">
      <span className={ROTULO}>{label}</span>
      <p className={`break-words text-[1.0625rem] font-bold leading-tight ${vacio ? "text-muted-foreground" : "text-foreground"}`}>
        {vacio ? "—" : valor}
        {!vacio && sufijo && <span className="ml-1 text-[0.875rem] font-semibold text-foreground-2">{sufijo}</span>}
      </p>
    </div>
  )
}

/** Un paso del alta dentro del resumen: su título y los datos que se cargaron ahí. */
function BloqueResumen({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-3 border-b border-border pb-1.5 text-[0.875rem] font-extrabold uppercase tracking-[0.22em] text-foreground">
        {titulo}
      </p>
      <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">{children}</div>
    </div>
  )
}

/**
 * `useLayoutEffect` en el navegador y `useEffect` en el servidor.
 *
 * El cursor hay que reubicarlo ANTES de que se pinte la pantalla, o se ve
 * saltar; pero `useLayoutEffect` a secas tira un warning cuando Next renderiza
 * en el servidor, donde no existe el layout.
 */
const useEfectoDeLayout = typeof window !== "undefined" ? useLayoutEffect : useEffect

/**
 * Campo de cantidad que va poniendo los puntos de miles mientras se escribe:
 * 10000 → 10.000, 1000000 → 1.000.000.
 *
 * ES `type="text"` Y NO `type="number"` A PROPÓSITO: un input numérico no
 * acepta el punto como separador de miles — el navegador lo considera un valor
 * inválido y devuelve cadena vacía, así que el campo se borraría solo al tipear
 * el cuarto dígito. `inputMode="numeric"` deja igual el teclado de números en
 * el celular, que es lo único que se perdía al dejar de ser `number`.
 */
function CampoCantidad({ value, onChange, className, placeholder }: {
  value: number | null
  onChange: (v: number | null) => void
  className?: string
  placeholder?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  /** Cuántos DÍGITOS quedaban a la derecha del cursor cuando se tipeó. */
  const digitosALaDerecha = useRef<number | null>(null)

  const texto = value == null ? "" : formatoAr(value, 0)

  useEfectoDeLayout(() => {
    const el = ref.current
    const pendiente = digitosALaDerecha.current
    if (!el || pendiente == null) return
    digitosALaDerecha.current = null
    // Se cuenta en DÍGITOS y no en caracteres: al escribir, el texto pasa de
    // "10000" a "10.000" y el navegador deja el cursor en la misma posición
    // numérica, que ahora cae en el medio del número. Contando dígitos desde
    // el final, el cursor queda donde la persona lo dejó.
    let pos = el.value.length
    let vistos = 0
    while (pos > 0 && vistos < pendiente) {
      pos -= 1
      if (/\d/.test(el.value[pos])) vistos += 1
    }
    el.setSelectionRange(pos, pos)
  }, [texto])

  return (
    <Input
      ref={ref}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      className={className}
      value={texto}
      onChange={(e) => {
        const crudo = e.target.value
        const cursor = e.target.selectionStart ?? crudo.length
        digitosALaDerecha.current = crudo.slice(cursor).replace(/\D/g, "").length
        const digitos = crudo.replace(/\D/g, "")
        onChange(digitos === "" ? null : Number(digitos))
      }}
    />
  )
}

// ─── Selector de marca ────────────────────────────────────────────────────

function ClienteSelector({ value, onSelect, initialName }: { value: number | null; onSelect: (c: Cliente) => void; initialName?: string }) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Cliente[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedName, setSelectedName] = useState<string>(initialName ?? "")
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (initialName) setSelectedName(initialName)
  }, [initialName])

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  useEffect(() => {
    if (!query.trim()) { setResults([]); return }
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.clientes.list({ search: query, per_page: 10 })
        setResults((res.data as Cliente[]) ?? [])
      } catch { setResults([]) }
      finally { setLoading(false) }
    }, 250)
    return () => clearTimeout(t)
  }, [query])

  const displayName = selectedName || (value ? `Cliente #${value}` : "")

  return (
    <div ref={ref} className="relative">
      <div
        className="flex h-12 cursor-pointer items-center gap-2 rounded-2xl border border-border bg-subtle px-4 transition-colors hover:border-foreground/40"
        onClick={() => setOpen((o) => !o)}
      >
        {value
          ? <span className="flex-1 truncate text-base font-semibold">{displayName}</span>
          : <span className="flex-1 text-base text-muted-foreground">Seleccionar marca...</span>
        }
        <ChevronDown className="size-5 shrink-0 text-muted-foreground" />
      </div>
      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-2xl border border-border bg-card shadow-card">
          <div className="p-2 border-b border-border">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <input
                autoFocus type="text" value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por marca o razón social..."
                className="h-11 w-full rounded-xl border border-input bg-input pl-10 pr-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto">
            {loading ? (
              <SkeletonLista aviso="Buscando clientes…" />
            ) : results.length === 0 ? (
              <div className="text-center py-4 text-sm text-foreground-2">
                {query ? "Sin resultados" : "Escribí para buscar"}
              </div>
            ) : (() => {
              const groups = results.reduce<Record<string, Cliente[]>>((acc, c) => {
                const key = c.razon_social || "__sin__"
                if (!acc[key]) acc[key] = []
                acc[key].push(c)
                return acc
              }, {})
              const multiGroup = Object.keys(groups).length > 1
              return Object.entries(groups).map(([rs, clientes]) => (
                <div key={rs}>
                  {multiGroup && rs !== "__sin__" && (
                    <div className="px-4 py-2 text-sm font-semibold text-foreground-2 bg-subtle">
                      {rs}
                    </div>
                  )}
                  {clientes.map((c) => (
                    <button key={c.id} type="button"
                      onClick={() => { onSelect(c); setSelectedName(c.marca || c.razon_social || `#${c.id}`); setOpen(false); setQuery("") }}
                      className={`w-full min-h-12 text-left px-4 py-2.5 flex items-center gap-3 hover:bg-subtle transition-colors ${c.id === value ? "bg-lila-soft" : ""}`}
                    >
                      {c.id === value && <Check className="size-4 text-lila shrink-0" />}
                      <div>
                        <p className="text-base font-semibold text-foreground">{c.marca || c.razon_social}</p>
                        {c.productos?.length > 0 && (
                          <p className="text-sm text-foreground-2 mt-0.5">
                            {c.productos.length} producto{c.productos.length !== 1 ? "s" : ""}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              ))
            })()}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Selector de producto ─────────────────────────────────────────────────

/**
 * El nombre del producto para el desplegable. La lógica vive en
 * `lib/producto.ts` porque la ficha impresa —un componente de SERVIDOR— tiene
 * que nombrarlo exactamente igual, y no puede importar nada de acá.
 */
function etiquetaDeProducto(p: ClienteProducto): string {
  return nombreDeProducto(p.nombre, p, `Producto #${p.id}`)
}

function ProductoSelector({ productos, value, onSelect }: {
  productos: ClienteProducto[]
  value: number | null
  onSelect: (p: ClienteProducto | null) => void
}) {
  if (productos.length === 0) return null
  const opciones = [
    { valor: "", label: "Sin producto específico" },
    ...productos.map((p) => ({ valor: String(p.id), label: etiquetaDeProducto(p) })),
  ]
  return (
    <Selector
      etiqueta="Producto"
      opciones={opciones}
      valor={value != null ? String(value) : ""}
      onCambio={(v) => onSelect(v ? (productos.find((p) => String(p.id) === v) ?? null) : null)}
      placeholder="Sin producto específico"
    />
  )
}

function EnvaseSelector({ catalogo, value, onChange, className = "", clasePanel }: {
  catalogo: string[]
  value: string
  onChange: (v: string) => void
  className?: string
  /** Ver `Selector`: la lista vive afuera del contenedor y se viste aparte. */
  clasePanel?: string
}) {
  // Se conserva lo guardado aunque no esté en el catálogo: hay 4 envases en uso
  // que nunca se dieron de alta ("CONSULTAR", "Estin A"…), y sin esto abrir una
  // orden vieja se lo cambiaría solo.
  const fuera = value && !catalogo.includes(value)
  // El desplegable propio, no el `<select>` nativo: en Windows el nativo delega
  // la lista al sistema operativo y sale blanca, chica y ajena al tema del ERP.
  // La planta trabaja en Windows. Ver `components/ui/selector.tsx`.
  const opciones = [
    { valor: "", label: "Sin envase" },
    ...(fuera ? [{ valor: value, label: `${value} (fuera del catálogo)` }] : []),
    ...catalogo.map((n) => ({ valor: n, label: n })),
  ]
  return (
    <Selector
      etiqueta="Envase"
      opciones={opciones}
      valor={value}
      onCambio={onChange}
      placeholder="Sin envase"
      className={className}
      clasePanel={clasePanel}
    />
  )
}

// ─── Estado inicial del formulario ─────────────────────────────────────────

/**
 * La fecha de HOY según el reloj de la planta (`yyyy-mm-dd`).
 *
 * `new Date().toISOString()` devuelve la fecha en UTC: en Argentina (-3), del
 * turno tarde en adelante ya marca la de mañana, y la orden nacería fechada un
 * día después de que se cargó.
 */
function hoyIso(): string {
  const d = new Date()
  const mes = String(d.getMonth() + 1).padStart(2, "0")
  const dia = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${mes}-${dia}`
}

/**
 * @param estadoInicial en qué estado nace la orden. Venus arranca «En proceso»
 *   (el borrador es un check aparte); el resto sigue naciendo en borrador.
 */
function emptyForm(estadoInicial: EstadoOrden = "borrador") {
  return {
    cliente_id: 0 as number,
    cliente_producto_id: null as number | null,
    fecha: hoyIso(),
    estado: estadoInicial as EstadoOrden,
    responsable_id: null as number | null,
    operador: "",
    extrusion_ancho: null as number | null,
    extrusion_color: "Blanco",
    extrusion_trat: "Con",
    // Sin número fijo: lo completa el parámetro `micronaje_por_defecto`
    // cuando llega del backend (ver `micronajeDefecto`).
    extrusion_espesor: null as number | null,
    extrusion_cant_bob: null as number | null,
    extrusion_formulacion: "2045/208",
    extrusion_maquina: "",
    extrusion_observaciones: "",
    operador_extrusion: "",
    /** Metros de film calculados (Venus). Se recalcula al guardar, no se tipea. */
    extrusion_metros: null as number | null,
    bobinas: [{ metros: null, kg_bob: null, numero_lote: "" }] as BobinaForm[],
    impresion_frente: "",
    impresion_retroverso: "",
    impresion_observaciones: "",
    impresion_cilindro: null as number | null,
    impresion_colores: ["", "", "", "", "", ""],
    operador_impresion: "",
    impresion_maquina: "",
    troquelado_ancho: null as number | null,
    troquelado_cierre: null as number | null,
    troquelado_alto: null as number | null,
    troquelado_envase: "",
    troquelado_maquina: "",
    troquelado_observaciones: "",
    operador_troquelado: "",
    control_calidad: "",
    // El plazo que se le promete al cliente (RF-05). Vacío por defecto y NUNCA
    // con un default calculado: el plazo lo pacta la empresa con el cliente, y
    // poner «hoy + 10» lo haría parecer acordado cuando nadie lo acordó. Sobre
    // este dato se mide después el cumplimiento de plazos.
    fecha_comprometida: "",
    fecha_diseno: "",
    fecha_preprensa: "",
    fecha_extrusion: "",
    fecha_impresion: "",
    fecha_troquelado: "",
    fecha_entrega: "",
    cantidad: null as number | null,
    total_final: null as number | null,
    observaciones: "",
  }
}

function ordenToForm(orden: OrdenTrabajo): ReturnType<typeof emptyForm> {
  const colores = [...(orden.impresion_colores ?? [])]
  while (colores.length < 6) colores.push("")
  const bobinas: BobinaForm[] = orden.bobinas && orden.bobinas.length > 0
    ? (orden.bobinas as BobinaForm[])
    : [{ metros: null, kg_bob: null, numero_lote: "" }]
  return {
    cliente_id: orden.cliente_id,
    cliente_producto_id: orden.cliente_producto_id,
    fecha: orden.fecha ?? hoyIso(),
    estado: orden.estado,
    responsable_id: orden.responsable_id ?? null,
    operador: orden.operador ?? "",
    extrusion_ancho: orden.extrusion_ancho,
    extrusion_color: orden.extrusion_color ?? "Blanco",
    extrusion_trat: orden.extrusion_trat ?? "Con",
    // Una orden ya cargada muestra el micronaje que TIENE. Si no tiene, queda
    // vacío: completarle el de hoy sería inventarle historia.
    extrusion_espesor: orden.extrusion_espesor ?? null,
    extrusion_cant_bob: orden.extrusion_cant_bob,
    extrusion_formulacion: orden.extrusion_formulacion ?? "2045/208",
    extrusion_maquina: orden.extrusion_maquina ?? "",
    extrusion_observaciones: orden.extrusion_observaciones ?? "",
    operador_extrusion: orden.operador_extrusion ?? "",
    extrusion_metros: orden.extrusion_metros ?? null,
    bobinas,
    impresion_frente: orden.impresion_frente ?? "",
    impresion_retroverso: orden.impresion_retroverso ?? "",
    impresion_observaciones: orden.impresion_observaciones ?? "",
    impresion_cilindro: orden.impresion_cilindro,
    impresion_colores: colores,
    operador_impresion: orden.operador_impresion ?? "",
    impresion_maquina: orden.impresion_maquina ?? "",
    troquelado_ancho: orden.troquelado_ancho,
    troquelado_cierre: orden.troquelado_cierre,
    troquelado_alto: orden.troquelado_alto,
    troquelado_envase: orden.troquelado_envase ?? "",
    troquelado_maquina: orden.troquelado_maquina ?? "",
    troquelado_observaciones: orden.troquelado_observaciones ?? "",
    operador_troquelado: orden.operador_troquelado ?? "",
    control_calidad: orden.control_calidad ?? "",
    fecha_comprometida: orden.fecha_comprometida ?? "",
    fecha_diseno: orden.fecha_diseno ?? "",
    fecha_preprensa: orden.fecha_preprensa ?? "",
    fecha_extrusion: orden.fecha_extrusion ?? "",
    fecha_impresion: orden.fecha_impresion ?? "",
    fecha_troquelado: orden.fecha_troquelado ?? "",
    fecha_entrega: orden.fecha_entrega ?? "",
    cantidad: orden.cantidad,
    total_final: orden.total_final,
    observaciones: orden.observaciones ?? "",
  }
}

// ─── Componente principal ──────────────────────────────────────────────────

interface Props {
  /** Orden a editar (null/ausente = alta nueva). */
  orden?: OrdenTrabajo | null
  prefill?: OrderPrefill | null
  /**
   * Impresora elegida en el paso 0 (nombre del catálogo). Viaja tal cual al
   * backend en `impresion_maquina`; si no viene, el alta sigue como siempre.
   */
  impresionMaquina?: string | null
  /** Volver al listado (saved=true si se guardó; el listado refresca al montar). */
  onDone: (saved?: boolean) => void
}

/** Vista de página completa del wizard de orden de trabajo (ya no es dialog). */
export function OrdenFormVista({ orden = null, prefill, impresionMaquina = null, onDone }: Props) {
  // El paso 0 dice con qué impresora se hace. Editar una orden vieja no pasa
  // por ahí, así que puede llegar vacío; el formulario es el MISMO para todas.
  // Las órdenes arrancan En proceso y el que carga las pasa a borrador con el
  // check, en vez de elegir entre cinco estados que casi siempre son dos.
  const estadoInicial: EstadoOrden = "en_proceso"
  // Por ref y no en las dependencias del efecto que arma el formulario: si
  // fuera dependencia, cambiar de máquina a mitad de carga vaciaría todo lo
  // que el operario ya cargó, y el paso 0 justamente está pensado para volver.
  const estadoInicialRef = useRef(estadoInicial)
  estadoInicialRef.current = estadoInicial
  const [form, setForm]                         = useState(emptyForm(estadoInicial))
  /**
   * Con qué impresora se hace esta orden.
   *
   * ANTES SE PREGUNTABA PRIMERO, en un paso 0 antes del formulario. El
   * comentario que lo justificaba decía que «el formulario cambia según la
   * marca», y no es cierto: `impresionMaquina` se usaba en tres lugares —el
   * payload, un campo de sólo lectura y el resumen— y en ninguno cambia la
   * estructura de la ficha.
   *
   * Ahora la pregunta llega DESPUÉS del producto, y sólo cuando hace falta: si
   * el producto ya tiene impresora guardada se toma esa y no se pregunta nada.
   * Si no la tiene, se abre el selector y lo que se elija queda grabado en el
   * producto al guardar la orden (lo hace el backend), así la próxima ya la
   * sabe. Es la forma de recuperar el dato que se perdió al borrar máquinas
   * del catálogo: se repuebla trabajando, sin que nadie cargue una planilla.
   */
  const [maquinaElegida, setMaquinaElegida]     = useState<MaquinaElegida | null>(null)
  /**
   * De dónde salió la impresora que está puesta.
   *
   * Importa por una sola razón: si vino del PRODUCTO y se cambia a otro
   * producto que no tiene impresora cargada, hay que soltarla. Si no, el
   * segundo producto se queda con la impresora del primero, y al guardar el
   * backend se la graba como propia (`_aprender_maquina_del_producto`): un
   * dato inventado con autoridad sobre todas las órdenes que vengan. Una que
   * eligió la persona a mano, o la que ya traía la orden, no se suelta sola.
   */
  const [maquinaDelProducto, setMaquinaDelProducto] = useState(false)
  /* CERRADO DE ENTRADA, también en un alta. Hasta que los productos tuvieron
     su impresora cargada, la orden arrancaba preguntándola. Desde que la
     tienen (1.140 de 1.148, cargados desde la planilla de la empresa), la
     pregunta sobra: la impresora SALE DEL PRODUCTO al elegirlo y la barra de
     arriba la muestra. El selector se abre sólo si lo piden con «Elegir» o
     «Cambiar», y la falta la frena el guardado. */
  const [eligiendoMaquina, setEligiendoMaquina] = useState(false)
  /**
   * El guardado se frenó por falta de impresora. Hace aparecer el bloque de la
   * impresora en la barra aunque no haya producto elegido —una orden «sin
   * producto específico», o de un cliente sin productos—: el aviso dice
   * «elegila con Elegir» y ese botón tiene que estar a la vista.
   */
  const [faltaMaquina, setFaltaMaquina] = useState(false)
  /**
   * La impresora que vale, en orden de prioridad: la elegida, la que vino por
   * prop (alta desde el agente de voz), o lo que haya quedado en el campo.
   *
   * UN SOLO OBJETO, no un string acá y un flag allá. Antes el selector decidía
   * su botón de salida mirando `maquinaElegida` —«Volver al formulario» si
   * había, «Volver a órdenes» si no, y lo segundo ABANDONA la orden— mientras
   * la barra de arriba mostraba `maquinaValor`, que incluye lo que vino en el
   * campo. Con una impresora que no salió del selector, la barra decía que
   * había máquina y el botón de volver te sacaba perdiendo todo lo cargado.
   */
  const maquinaActual = maquinaElegida
    ?? maquinaDesdeNombre(impresionMaquina)
    ?? maquinaDesdeNombre(form.impresion_maquina)
  const maquinaValor = maquinaActual?.valor ?? ""
  const [step, setStep]                         = useState(1)
  // Dirección del último movimiento (avanzar = entra desde la derecha).
  const [dir, setDir]                           = useState<1 | -1>(1)
  const [clienteName, setClienteName]           = useState("")
  const [clienteProductos, setClienteProductos] = useState<ClienteProducto[]>([])
  // Catálogo de envases desde /dashboard/filtros: /admin/envases exige rol admin
  // y a este formulario entra producción, que se quedaría sin opciones.
  const [envases, setEnvases] = useState<string[]>([])
  /**
   * Con qué micronaje arranca una orden nueva. Antes era un 60 escrito acá;
   * ahora lo fija el administrador (`/api/parametros`) y lo cambia sin tocar
   * código. `null` mientras no llegó.
   */
  const [micronajeDefecto, setMicronajeDefecto] = useState<number | null>(null)
  /** El micronaje que está en el campo lo puso el sistema (no una persona). */
  const micronajeAutomatico = useRef(false)
  useEffect(() => {
    let vigente = true
    api.parametros.list()
      .then((ps) => {
        const p = ps.find((x) => x.clave === "micronaje_por_defecto")
        if (vigente && p) setMicronajeDefecto(p.valor)
      })
      // Sin el parámetro el campo queda vacío y el backend pone el suyo al
      // guardar: no se traba el alta por esto.
      .catch(() => {})
    return () => { vigente = false }
  }, [])

  useEffect(() => {
    api.dashboard.filtros().then((f) => setEnvases(f.envases ?? [])).catch(() => {})
  }, [])

  // Las impresoras para el campo «Máquina»: las MISMAS opciones que las
  // tarjetas del selector (Taurus y la autoadhesiva son una sola). Sin
  // catálogo, las tres de siempre: el alta no se traba por eso.
  const [opcionesMaquina, setOpcionesMaquina] = useState<OpcionMaquina[]>([])
  // Las filas crudas del catálogo: de acá sale QUÉ HOJA usa cada impresora
  // (`ficha_tipo`), que es lo que dice si la orden lleva film o no.
  const [catalogoMaquinas, setCatalogoMaquinas] = useState<Maquina[]>([])
  useEffect(() => {
    let vigente = true
    api.maquinas.list()
      .then((ms) => {
        if (!vigente) return
        setOpcionesMaquina(armarOpciones(ms))
        setCatalogoMaquinas(ms)
      })
      .catch(() => { if (vigente) setOpcionesMaquina(armarOpciones([], true)) })
    return () => { vigente = false }
  }, [])

  /**
   * ¿Esta orden va en la autoadhesiva? Esa máquina COMPRA el material en
   * bobina: no se extruye film, así que el micronaje no es suyo y el parámetro
   * no se le aplica. Lo decide la configuración de la máquina (`ficha_tipo`),
   * la misma que elige qué hoja se imprime; el nombre es sólo el respaldo si
   * el catálogo no se pudo leer.
   */
  const esAutoadhesiva = (() => {
    if (!maquinaValor) return false
    const buscado = maquinaValor.trim().toLowerCase()
    const fila = catalogoMaquinas.find((m) => m.nombre?.trim().toLowerCase() === buscado)
    if (fila) return fila.ficha_tipo === "autoadhesiva"
    return opcionDeMaquina(opcionesMaquina, maquinaValor)?.id === "autoadhesiva"
  })()

  /** Una impresora puesta que el catálogo ya no ofrece (dada de baja, en una
   *  orden vieja) se muestra igual, como está: no se la cambia sola. */
  const FUERA_DEL_CATALOGO = "__fuera-del-catalogo"
  const opcionPuesta = maquinaValor ? opcionDeMaquina(opcionesMaquina, maquinaValor) : undefined
  const opcionesDelCampoMaquina = [
    ...(maquinaValor && !opcionPuesta ? [{ valor: FUERA_DEL_CATALOGO, label: maquinaValor }] : []),
    ...opcionesMaquina.map((o) => ({ valor: o.id, label: o.label })),
  ]
  const valorDelCampoMaquina = opcionPuesta?.id ?? (maquinaValor ? FUERA_DEL_CATALOGO : "")
  const elegirMaquinaEnElCampo = (id: string) => {
    const o = opcionesMaquina.find((x) => x.id === id)
    if (!o) return
    setTocado(true)
    setMaquinaElegida({ id: o.id, label: o.label, valor: o.valor })
    // La eligió la persona: ya no es «la del producto», y cambiar de producto
    // a uno sin impresora no se la saca.
    setMaquinaDelProducto(false)
  }
  const [usuarios, setUsuarios]                 = useState<UserAdmin[]>([])
  // Quién está con la sesión iniciada: es el responsable que viene puesto.
  const [usuarioActual, setUsuarioActual]       = useState<UserAdmin | null>(null)
  const [saving, setSaving]                     = useState(false)
  const [error, setError]                       = useState("")
  const [success, setSuccess]                   = useState(false)
  /** La persona ya cargó algo. Lo que el sistema completa solo (responsable, micronaje) no cuenta. */
  const [tocado, setTocado]                     = useState(!!prefill)
  useSinGuardar(!tocado || success ? null : orden ? "Tenés cambios sin guardar en esta orden." : "Tenés una orden sin guardar.")

  // ── Los metros de film salen SOLOS ────────────────────────────────────────
  // Antes había que apretar «Calcular», con una demora a propósito: el número
  // aparecía de golpe y grande, y esa pausa era lo que hacía que el operario lo
  // MIRARA en vez de pasarlo de largo. El argumento valía cuando el total vivía
  // abajo, cruzando una raya horizontal, lejos de los dos campos que lo
  // producen. Ahora está EN EL MISMO RENGLÓN, al lado: se lo ve cambiar
  // mientras se tipea, que es mejor que una pausa — y no queda un botón para
  // apretar entre el dato y su consecuencia.
  //
  // Sin estado: el total es una función de la cantidad y el alto, así que se
  // calcula en el render. El que estaba guardaba el resultado junto con los
  // datos para poder detectar que habían cambiado; derivándolo, eso no puede
  // pasar — nunca hay un total viejo al lado de datos nuevos.

  useEffect(() => {
    api.admin.listUsers().then((u) => setUsuarios(u.filter((u) => u.is_active))).catch(() => {})
  }, [])

  // El listado de usuarios es solo para admin: la gente de planta lo recibe
  // vacío. `/auth/me` lo contesta cualquiera, así que de acá sale el usuario
  // que va a figurar como responsable (y él mismo como opción del select).
  useEffect(() => {
    let vigente = true
    api.auth.me()
      .then((u) => { if (vigente) setUsuarioActual(u) })
      .catch(() => { /* si no se pudo saber quién es, queda «Sin asignar» */ })
    return () => { vigente = false }
  }, [])

  // Se pone de responsable solo si nadie lo eligió todavía: al editar manda el
  // que ya tiene la orden, y si el operario lo cambia a mano no se lo pisamos.
  useEffect(() => {
    if (!usuarioActual || orden) return
    setForm((f) => (f.responsable_id == null ? { ...f, responsable_id: usuarioActual.id } : f))
  }, [usuarioActual, orden])

  /** Usuarios elegibles como responsable, con el de la sesión siempre presente. */
  const opcionesResponsable = usuarioActual && !usuarios.some((u) => u.id === usuarioActual.id)
    ? [usuarioActual, ...usuarios]
    : usuarios

  useEffect(() => {
    setStep(1)
    setError("")
    if (orden) {
      setForm(ordenToForm(orden))
      setClienteName(orden.cliente_nombre ?? "")
      // Editar una orden vieja: la impresora que ya tiene guardada.
      setMaquinaElegida(maquinaDesdeNombre(orden.impresion_maquina))
      setMaquinaDelProducto(false)
      api.clientes.get(orden.cliente_id)
        .then((c) => setClienteProductos(c.productos ?? []))
        .catch(() => setClienteProductos([]))
    } else if (prefill) {
      // Prellenar desde el agente de voz
      const coloresPrefill = prefill.impresion_colores
        ? [...prefill.impresion_colores, "", "", "", "", ""].slice(0, 6)
        : ["", "", "", "", "", ""]
      setForm({
        ...emptyForm(estadoInicialRef.current),
        cliente_id:            prefill.cliente_id,
        cantidad:              prefill.cantidad ?? null,
        observaciones:         prefill.observaciones ?? "",
        fecha_entrega:         prefill.fecha_entrega ?? "",
        extrusion_color:       prefill.extrusion_color ?? "Blanco",
        extrusion_trat:        prefill.extrusion_trat ?? "Con",
        extrusion_espesor:     prefill.extrusion_espesor ?? null,
        extrusion_formulacion: prefill.extrusion_formulacion ?? "2045/208",
        extrusion_ancho:       prefill.extrusion_ancho ?? null,
        extrusion_cant_bob:    prefill.extrusion_cant_bob ?? null,
        troquelado_alto:       prefill.troquelado_alto ?? null,
        troquelado_ancho:      prefill.troquelado_ancho ?? null,
        troquelado_cierre:      prefill.troquelado_cierre ?? null,
        troquelado_envase:     prefill.troquelado_envase ?? "",
        impresion_colores:     coloresPrefill,
      })
      setClienteName(prefill.cliente_nombre ?? "")
      setMaquinaElegida(maquinaDesdeNombre(impresionMaquina))
      setMaquinaDelProducto(false)
      // Cargar productos del cliente si está disponible
      if (prefill.cliente_id) {
        api.clientes.get(prefill.cliente_id)
          .then((c) => setClienteProductos(c.productos ?? []))
          .catch(() => setClienteProductos([]))
      } else {
        setClienteProductos([])
      }
    } else {
      setForm(emptyForm(estadoInicialRef.current))
      setClienteName("")
      setClienteProductos([])
      setMaquinaElegida(maquinaDesdeNombre(impresionMaquina))
      setMaquinaDelProducto(false)
    }

  }, [orden, prefill, impresionMaquina])

  // El micronaje del parámetro, SÓLO en un alta y sólo si el campo está vacío.
  // Va DESPUÉS del efecto que arma el formulario: en el mismo render corren en
  // orden, así que se aplica sobre el formulario ya armado y no lo pisa nadie.
  // Una orden que se está editando no lo recibe: tiene el suyo, o no tiene.
  //
  // En la AUTOADHESIVA no va: no extruye film. Y si ya se había puesto solo
  // —se eligió un producto de Venus y después se pasó a la autoadhesiva— se
  // saca. Lo que tipeó la persona no se toca: `micronajeAutomatico` distingue
  // el número que puso el sistema del que puso alguien.
  useEffect(() => {
    if (orden) return
    if (esAutoadhesiva) {
      if (micronajeAutomatico.current) {
        micronajeAutomatico.current = false
        setForm((f) => ({ ...f, extrusion_espesor: null }))
      }
      return
    }
    if (micronajeDefecto == null) return
    setForm((f) => {
      if (f.extrusion_espesor != null) return f
      micronajeAutomatico.current = true
      return { ...f, extrusion_espesor: micronajeDefecto }
    })
  }, [orden, prefill, micronajeDefecto, esAutoadhesiva])

  type Form = ReturnType<typeof emptyForm>
  const set = (key: keyof Form, value: unknown) => { setTocado(true); setForm((f) => ({ ...f, [key]: value })) }
  const num = (v: string) => (v === "" ? null : Number(v))

  /**
   * El producto APORTA su impresora; nunca la pregunta.
   *
   * Si el producto tiene máquina cargada, ésa gana: es la autoridad sobre en
   * qué máquina va ese producto. Si no la tiene, la orden se queda con la que
   * ya venía, y el backend se la graba al producto al guardar
   * (`_aprender_maquina_del_producto`), así la próxima ya la sabe.
   *
   * Lo llaman los DOS caminos que asignan producto. Antes sólo lo hacía el
   * selector, así que un cliente con un solo producto —que se autoselecciona
   * en `handleSelectCliente`— no heredaba la máquina guardada ni aprendía
   * ninguna: se perdía justo la función que repuebla el dato que se borró.
   */
  const adoptarImpresoraDelProducto = (p: ClienteProducto | null) => {
    const guardada = p ? maquinaDesdeNombre(p.maquina_impresora_nombre) : null
    if (guardada) {
      setMaquinaElegida(guardada)
      setMaquinaDelProducto(true)
    } else if (maquinaDelProducto) {
      // La que estaba era del producto anterior: no es de éste.
      setMaquinaElegida(null)
      setMaquinaDelProducto(false)
    }
  }

  const handleSelectCliente = (c: Cliente) => {
    setTocado(true)
    const productos = c.productos ?? []
    setClienteName(c.marca || c.razon_social || "")
    setClienteProductos(productos)
    if (productos.length === 1) {
      const p = productos[0]
      setForm((f) => ({
        ...f, cliente_id: c.id, cliente_producto_id: p.id,
        ...(p.cilindro != null && { impresion_cilindro: p.cilindro }),
        ...(p.alto != null     && { troquelado_alto: p.alto }),
        ...(p.cierre != null   && { troquelado_cierre: p.cierre }),
        ...(p.envase           && { troquelado_envase: p.envase }),
        ...datosDeLamina(p.lamina),
      }))
      adoptarImpresoraDelProducto(p)
    } else {
      setForm((f) => ({ ...f, cliente_id: c.id, cliente_producto_id: null, impresion_cilindro: null, troquelado_alto: null, troquelado_envase: "", extrusion_formulacion: "2045/208" }))
      // Otro cliente, todavía sin producto: la impresora del anterior no va.
      adoptarImpresoraDelProducto(null)
    }
  }

  const handleSelectProducto = (p: ClienteProducto | null) => {
    setTocado(true)
    if (!p) { set("cliente_producto_id", null); adoptarImpresoraDelProducto(null); return }
    setForm((f) => ({
      ...f, cliente_producto_id: p.id,
      ...(p.cilindro != null && { impresion_cilindro: p.cilindro }),
      ...(p.alto != null     && { troquelado_alto: p.alto }),
      ...(p.cierre != null   && { troquelado_cierre: p.cierre }),
      ...(p.envase           && { troquelado_envase: p.envase }),
      ...datosDeLamina(p.lamina),
    }))

    // ACÁ SE DECIDE LA IMPRESORA, y el selector NO SE ABRE SOLO.
    //
    // Antes, si el producto elegido no tenía máquina cargada, esta línea
    // abría el selector a pantalla completa. Era un secuestro: preguntaba
    // «¿este producto la tiene cargada?» cuando lo que importa es «¿falta
    // impresora?», que son dos cosas distintas, y cambiar de producto tres
    // veces te comía la pantalla tres veces.
    //
    // Hoy casi todos los productos tienen su impresora cargada, así que lo
    // normal es que al elegirlo la barra de arriba ya la muestre. Que falte se
    // ve donde no estorba —la barra dice «sin impresora» y ofrece «Elegir»— y
    // lo frena el guardado, que es donde el dato hace falta de verdad.
    adoptarImpresoraDelProducto(p)
  }

  // ── Lo que llena el asistente ─────────────────────────────────────────────

  /** Casilleros recién llenados que todavía no se marcaron: los de otro paso se marcan al llegar. */
  const porMarcar = useRef(new Set<string>())
  const [llenados, setLlenados] = useState(0)

  /** Pone cada dato por el mismo camino que si lo cargara la persona. */
  const llenar = ({ datos, cliente, claves }: LlenarOrden) => {
    const otroCliente = !!cliente && cliente.id !== form.cliente_id
    if (otroCliente) handleSelectCliente(cliente)
    for (const [k, v] of Object.entries(datos)) {
      if (k === "cliente_id") continue
      if (k === "cliente_producto_id") {
        // El que ya estaba no se vuelve a elegir: pisaría lo que se corrigió a mano.
        const p = (cliente?.productos ?? clienteProductos).find((x) => x.id === v)
        if (p && (otroCliente || p.id !== form.cliente_producto_id)) handleSelectProducto(p)
      } else if (k === "impresion_maquina") {
        setTocado(true)
        setMaquinaElegida(maquinaDesdeNombre(String(v)))
        setMaquinaDelProducto(false)
        setEligiendoMaquina(false)
      } else {
        if (k === "extrusion_espesor") micronajeAutomatico.current = false
        set(k as keyof Form, v)
      }
    }
    // Que se vea lo que se llenó: si nada está en este paso, va al primero que lo tenga.
    const pasos = Object.keys(datos).flatMap((k) => PASOS_DE[k] ?? [])
    if (pasos.length && !pasos.includes(step) && (cliente || form.cliente_id)) {
      const destino = Math.min(...pasos)
      setDir(destino > step ? 1 : -1)
      setStep(destino)
    }
    setError("")
    claves.forEach((k) => porMarcar.current.add(k))
    setLlenados((n) => n + 1)
  }

  // Sin dependencias: el asistente tiene que hablar siempre con los datos de ahora.
  useEffect(() => {
    if (saving || success) return
    registrarOrden({
      leer: () => {
        const visibles = Object.keys(PASOS_DE).map((k) => [k, k === "impresion_maquina" ? maquinaValor : form[k as keyof Form]] as const)
        return {
          ...(orden && { orden_id: orden.id, numero: orden.numero }),
          ...(clienteName && { marca: clienteName }),
          ...Object.fromEntries(visibles.filter(([, v]) => v !== null && v !== "" && v !== 0)
            .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 300) : v])),
        }
      },
      llenar,
      revisar: () => { if (form.cliente_id) { setError(""); setDir(1); setStep(STEPS.length) } },
    })
    return () => registrarOrden(null)
  })

  // Un pedido hecho desde otra pantalla espera a que ésta termine de armarse.
  useEffect(() => {
    const t = setTimeout(llenarLoQueEspera, 0)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    for (const k of [...porMarcar.current]) {
      const caja = document.querySelector(`[data-campo="${k}"]`)
      if (!caja) continue
      porMarcar.current.delete(k)
      const borde = (color: string) => ({ outline: `3px solid ${color}`, outlineOffset: "4px", borderRadius: "1rem" })
      caja.animate([borde("var(--lila)"), { ...borde("var(--lila)"), offset: 0.7 }, borde("transparent")], { duration: 3500 })
    }
  }, [step, llenados])

  /**
   * De dónde salió un campo que la ficha del producto tendría que traer.
   *
   * Un campo vacío sin explicación mezcla tres causas distintas en la misma
   * pantalla en blanco: el sistema falló, el que carga se olvidó, o el dato no
   * existe. El rótulo las separa, y de paso le dice a la empresa dónde cargarlo.
   */
  const origenDelProducto = (valor: number | null) => {
    if (valor != null) return " · viene del producto"
    const hayProducto = clienteProductos.some((x) => x.id === form.cliente_producto_id)
    return hayProducto ? " · este producto no lo tiene cargado" : ""
  }

  /**
   * Lo que la lámina del producto le aporta al formulario.
   *
   * "Blco 54" no es un texto suelto: son el color y el ancho del film pegados.
   * Se reparten en sus campos para que nadie tenga que volver a tipear algo
   * que la empresa ya tiene cargado en la ficha del producto.
   *
   * El ancho sólo se completa cuando la lámina lo dice sin ambigüedad: con
   * "Blco" a secas, o con "Cristal Retrov. 31/T24" (dos números), el campo
   * queda vacío a propósito. Ver `leerLamina`.
   */
  const datosDeLamina = (lamina?: string | null) => {
    if (!lamina) return {}
    const { color, ancho } = leerLamina(lamina)
    return {
      extrusion_formulacion: lamina,
      ...(color != null && { extrusion_color: color }),
      ...(ancho != null && { extrusion_ancho: ancho }),
    }
  }

  const goNext = () => {
    if (step === 1 && !form.cliente_id) { setError("Seleccioná un cliente para continuar"); return }
    setError("")
    setDir(1)
    setStep((s) => Math.min(s + 1, STEPS.length))
  }
  const goPrev = () => { setError(""); setDir(-1); setStep((s) => Math.max(s - 1, 1)) }

  const handleSubmit = async () => {
    if (saving) return
    // SIN IMPRESORA NO SE GUARDA — PERO SÓLO EN UN ALTA EN FIRME.
    //
    // El backend la acepta vacía a propósito —hay un test que lo fija,
    // `test_crear_orden_sin_maquina_sigue_andando`— pero un alta la exige: es
    // el dato que se perdió cuando se borraron máquinas del catálogo
    // (`ON DELETE SET NULL`, sin backup) y la única forma de reponerlo es que
    // cada orden nueva lo traiga, porque al guardar se le graba al producto.
    //
    // NO APLICA AL EDITAR NI A UN BORRADOR, y no es una excepción cómoda: es la
    // misma regla que ya fijamos para el catálogo de máquinas. La configuración
    // se corrige; la historia no se inventa. Una orden vieja sin impresora es
    // un hecho. Exigirla para corregirle una fecha obliga a ADIVINAR en qué
    // máquina se hizo hace seis meses — y el PUT llama a
    // `_aprender_maquina_del_producto`, así que esa adivinanza queda grabada
    // como la impresora OFICIAL de ese producto, con autoridad sobre todas las
    // órdenes que vengan. Se envenenaría justo el dato que esto vino a reponer.
    // Y el check «Es borrador» promete que se guarda a medio cargar: exigirle
    // la impresora es romper esa promesa.
    //
    // Esto antes lo «garantizaba» el selector abriéndose solo. Garantizar un
    // dato tapando la pantalla no es validar: es tomar de rehén al que carga.
    // Acá es una validación, que es lo que tenía que haber sido siempre. No
    // abre el selector: el mensaje queda visible abajo y el botón está arriba.
    if (!orden && form.estado !== "borrador" && !maquinaValor) {
      const falta = "Falta la impresora: elegila con «Elegir», arriba a la derecha"
      setError(falta)
      setFaltaMaquina(true)
      // TAMBIÉN POR TOAST, y no es redundancia. El botón «Guardar» vive en una
      // barra fija abajo, pero el cartel de error se pinta al final del
      // formulario: medido, quedaba en y=1357 con una ventana de 531 px de
      // alto. Tocabas Guardar, no pasaba nada, y la explicación estaba a 800
      // px fuera de pantalla. Un aviso que no se ve no avisa.
      toast.error(falta)
      return
    }
    setSaving(true); setError("")
    try {
      const payload = {
        ...form,
        // La impresora elegida manda sobre lo que haya quedado en el campo.
        // Si no se eligió ninguna (orden vieja, o producto sin cargar) vale lo
        // que muestra el formulario, que es lo que había antes.
        ...(maquinaValor ? { impresion_maquina: maquinaValor } : {}),
        // Los metros de film salen de la cuenta, no de un campo que se tipea:
        // se recalculan al guardar con lo último que quedó en pantalla.
        extrusion_metros: calcularMetrosExtrusion(form.cantidad, form.troquelado_alto),
        impresion_colores: form.impresion_colores.filter(Boolean),
        bobinas: form.bobinas.filter((b) => b.metros != null || b.kg_bob != null || (b as BobinaForm).numero_lote?.trim()),
      }
      const saved = orden ? await api.ordenes.update(orden.id, payload) : await api.ordenes.create(payload)
      toast.success(orden ? `Orden ${saved.numero} actualizada` : `Orden ${saved.numero} creada`)
      setSuccess(true)
      setTimeout(() => onDone(true), 1500)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al guardar"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  // ── Paso «General» de VENUS ──────────────────────────────────────────────
  // Es una función normal y no un componente: si fuera `<PasoGeneralVenus />`
  // React lo trataría como un tipo nuevo en cada render y lo volvería a montar,
  // y el campo que se está tipeando perdería el foco tecla por tecla.
  const pasoGeneral = () => {
    const cantidad = form.cantidad
    const alto     = form.troquelado_alto
    const metros   = calcularMetrosExtrusion(cantidad, alto)
    const falta    = [
      cantidad == null || cantidad <= 0 ? "la cantidad de etiquetas" : null,
      alto == null || alto <= 0 ? "el alto de la etiqueta" : null,
    ].filter(Boolean)
    const esBorrador = form.estado === "borrador"

    // Los metros SIN redondear, para poder mostrar la cuenta entera abajo del
    // número. Derivados, igual que `metros`: no hay nada que disparar.
    const crudos = metrosCrudos(cantidad, alto)
    const hayTotal =
      metros != null && crudos != null && cantidad != null && alto != null

    return (
      <div className="flex flex-col gap-5">

        {/* ① El pedido */}
        <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
          <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">El pedido</h2>
          <div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div data-campo="cliente_id">
                <span className={ROTULO}>Marca</span>
                <ClienteSelector value={form.cliente_id || null} onSelect={handleSelectCliente}
                  initialName={clienteName} />
              </div>
              <div data-campo="cliente_producto_id">
                <span className={ROTULO}>Producto</span>
                {clienteProductos.length > 0 ? (
                  <ProductoSelector productos={clienteProductos} value={form.cliente_producto_id ?? null}
                    onSelect={handleSelectProducto} />
                ) : (
                  <p className="flex h-12 items-center rounded-2xl border border-border bg-subtle px-4 text-base text-muted-foreground">
                    {form.cliente_id ? "Esta marca no tiene productos" : "Elegí primero la marca"}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ② Cuánto se hace: alto y cantidad en dos columnas; el resultado
            —lo que el operario se lleva a la máquina— va debajo, en el
            recuadro azul suave de la maqueta, y se ve cambiar mientras se
            tipea. EL ALTO VA PRIMERO porque ya viene cargado del producto. */}
        <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
          <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Cuánto se hace</h2>
          <div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <label data-campo="troquelado_alto">
                <span className={ROTULO}>Alto de la etiqueta (cm) · viene del producto</span>
                <Input type="number" inputMode="decimal" min={0} step="0.01" placeholder="Ej: 11.5"
                  value={alto ?? ""} onChange={(e) => set("troquelado_alto", num(e.target.value))} />
              </label>
              <label data-campo="cantidad">
                <span className={ROTULO}>Cantidad de etiquetas</span>
                <CampoCantidad value={cantidad ?? null} onChange={(v) => set("cantidad", v)}
                  placeholder="Ej: 100.000" />
              </label>
            </div>

            <div className="mt-5 flex items-center gap-3.5 rounded-[1.25rem] bg-info-soft px-[1.125rem] py-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-card text-lila">
                <Layers className="size-[1.375rem]" strokeWidth={1.75} />
              </span>
              {!hayTotal ? (
                <p className="text-base font-semibold text-foreground-2">
                  Para saber los metros falta cargar {falta.join(" y ")}.
                </p>
              ) : (
                <div className="min-w-0">
                  <p className="text-xl font-bold text-foreground">
                    Hay que extrudir <span className="tabular-nums">{formatoAr(metros)}</span> m de film
                  </p>
                  <p className="mt-0.5 text-[0.9375rem] text-foreground-2">
                    {formatoAr(cantidad, 0)} etiquetas × {formatoAr(altoEnMetros(alto), 4)} m
                    {" "}+ {formatoAr(MARGEN_METROS)} de margen = {formatoAr(crudos)} m
                    {metros !== crudos && ", redondeado para arriba al metro"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ③ Quién la lleva */}
        <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
          <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Quién la lleva</h2>
          <div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <span className={ROTULO}>Responsable</span>
                <Selector
                  etiqueta="Responsable"
                  valor={form.responsable_id != null ? String(form.responsable_id) : ""}
                  onCambio={(v) => set("responsable_id", v === "" ? null : Number(v))}
                  placeholder="Sin asignar"
                  opciones={[
                    { valor: "", label: "Sin asignar" },
                    ...opcionesResponsable.map((u) => ({
                      valor: String(u.id),
                      label: `${u.nombre_completo || u.email}${u.id === usuarioActual?.id ? " (vos)" : ""}`,
                    })),
                  ]}
                />
              </div>

              {/* El plazo pactado con el cliente. Va acá, al lado del
                  responsable, porque es parte del compromiso de la orden y no
                  una fecha de producción: las `fecha_*` de etapa las llena el
                  escaneo, ésta la carga quien toma el pedido.

                  Se sacó el 18/11 (88f6ae3) y volvió el 8/12: es el ÚNICO
                  lugar donde se carga, y sin él el indicador de cumplimiento
                  y el índice de riesgo se quedan sin datos (RF-05 de la tesis).

                  Opcional a propósito: hay pedidos que entran sin plazo
                  acordado, y obligar a inventar uno arruinaría el indicador de
                  cumplimiento, que es justo para lo que existe el campo. */}
              <label data-campo="fecha_comprometida">
                <span className={ROTULO}>Fecha comprometida con el cliente</span>
                <Input
                  type="date"
                  value={form.fecha_comprometida}
                  min={form.fecha}
                  onChange={(e) => set("fecha_comprometida", e.target.value)}
                />
                <span className="mt-1.5 block text-[0.875rem] font-semibold text-foreground-2">
                  {form.fecha_comprometida
                    ? "Contra esta fecha se mide si el pedido salió en término."
                    : "Sin esta fecha no se puede avisar si el pedido viene atrasado."}
                </span>
              </label>
            </div>

            <div className="mt-5">
              <label className="flex cursor-pointer items-start gap-3" data-campo="estado">
                <input
                  type="checkbox" checked={esBorrador}
                  onChange={(e) => set("estado", e.target.checked ? "borrador" : "en_proceso")}
                  className="mt-0.5 size-[1.625rem] shrink-0 cursor-pointer accent-primary"
                />
                <span>
                  <span className="block text-base font-bold text-foreground">Es borrador</span>
                  <span className="mt-0.5 block text-[0.875rem] font-semibold text-foreground-2">
                    {esBorrador
                      ? "Se guarda a medio cargar: no entra a producción hasta que la completen."
                      : "Sin tildar entra a producción."}
                  </span>
                </span>
              </label>
            </div>
          </div>
        </section>
      </div>
    )
  }

  // ── Render de cada step ──────────────────────────────────────────────────

  const renderStep = () => {
    switch (step) {
      // ── Step 1: General — 2 bloques: el pedido / asignación ─────────────
      case 1:
        return pasoGeneral()

      // ── Step 2: Extrusión ─────────────────────────────────────────────
      // Con la cara de la ficha que después sale impresa (ver `.ficha` en
      // globals.css): el operario llena los mismos recuadros que va a leer en
      // el papel, y nada cambia de lugar al imprimir.
      case 2:
        return (
          <div className="flex flex-col gap-5">

            {/* ① El film */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">El film</h2>
              <div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                  <label data-campo="extrusion_ancho">
                    <span className={ROTULO}>Ancho (mm)</span>
                    <Input type="number" step="0.01" placeholder="0,00" value={form.extrusion_ancho ?? ""}
                      onChange={(e) => set("extrusion_ancho", num(e.target.value))} />
                  </label>
                  <label data-campo="extrusion_espesor">
                    <span className={ROTULO}>Micronaje (µ)</span>
                    <Input type="number" step="1"
                      placeholder={esAutoadhesiva ? "No lleva (autoadhesiva)" : micronajeDefecto != null ? String(micronajeDefecto) : ""}
                      value={form.extrusion_espesor ?? ""}
                      onChange={(e) => {
                        micronajeAutomatico.current = false
                        set("extrusion_espesor", num(e.target.value))
                      }}
                      />
                  </label>
                  <div data-campo="extrusion_color">
                    <span className={ROTULO}>Color</span>
                    <Selector
                      etiqueta="Color"
                      valor={form.extrusion_color ?? "Blanco"}
                      onCambio={(v) => set("extrusion_color", v)}
                      opciones={[
                        { valor: "Blanco", label: "Blanco" },
                        { valor: "Cristal", label: "Cristal" },
                      ]}
                    />
                  </div>
                </div>

                {/* El total de metros: el dato que el operario se lleva a la
                    máquina, así que va en su propio recuadro destacado. */}
                {(() => {
                  const metros = calcularMetrosExtrusion(form.cantidad, form.troquelado_alto)
                  if (metros == null) {
                    return (
                      <p className="mt-5 border-t border-border pt-4 text-[0.875rem] font-semibold text-foreground-2">
                        Falta la cantidad de etiquetas o el alto: se cargan en el paso General.
                      </p>
                    )
                  }
                  return (
                    <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-border pt-4">
                      <span className="text-[0.9375rem] font-semibold text-foreground-2">Hay que extrudir</span>
                      <span className="text-[2.125rem] font-extrabold leading-none tracking-[-0.02em] text-foreground tabular-nums">
                        {formatoAr(metros)}
                      </span>
                      <span className="text-[1rem] font-bold text-foreground-2">m de film</span>
                      <span className="w-full text-[0.875rem] font-semibold text-foreground-2">
                        {formatoAr(form.cantidad ?? 0, 0)} etiquetas × {formatoAr(altoEnMetros(form.troquelado_alto), 4)} m
                        {" "}+ {formatoAr(MARGEN_METROS)} de margen ={" "}
                        {formatoAr(metrosCrudos(form.cantidad, form.troquelado_alto) ?? 0)} m
                      </span>
                    </div>
                  )
                })()}
              </div>
            </section>

            {/* Las bobinas y la producción NO se cargan acá: salen impresas en
                blanco y las llena a mano el que está en la máquina. La ficha de
                papel ya trae la tabla con seis filas vacías y los recuadros de
                máquina, operador y observaciones.

                Los datos siguen existiendo y guardándose: una orden vieja que
                los tenga cargados no los pierde al editarla, y el agente de voz
                los puede seguir completando. */}
          </div>
        )
      // ── Step 3: Impresión ───────────────────────────────────────────────
      // En pantalla queda SÓLO lo que el sistema ya sabe: la máquina (la eligió
      // el paso 0) y el cilindro (viene cargado en la ficha del producto).
      //
      // ...más el RETROVERSO, que lo carga la oficina y no el operario, aunque
      // sea la excepción: sólo uno o dos clientes imprimen atrás, todo el resto
      // es impresión de frente.
      //
      // Lo demás de este paso lo escribe a mano el que está en la máquina
      // —colores, operario, fecha y observaciones—, así que sale impreso en
      // blanco en la ficha de papel en vez de pedirlo acá. Un campo que nadie
      // completa igual hay que leerlo en cada orden.
      case 3:
        return (
          <div className="flex flex-col gap-5">

            {/* ① Con qué se imprime */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Con qué se imprime</h2>
              <div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div data-campo="impresion_maquina">
                    <span className={ROTULO}>
                      Máquina{maquinaDelProducto ? " · viene del producto" : ""}
                    </span>
                    {/* VIENE PUESTA CON LA DEL PRODUCTO Y SE PUEDE CAMBIAR.
                        Es el mismo dato que la barra de arriba —`maquinaActual`—,
                        no una copia: cambiarla acá la cambia allá. Por eso es un
                        desplegable del catálogo y no un campo de texto: el
                        backend sólo acepta nombres de máquinas activas (400 con
                        cualquier otra cosa), y un campo tipeable ya terminó una
                        vez con nombres a medio escribir.

                        Cambiarla NO le cambia la impresora al producto: el
                        backend sólo se la graba a un producto que no tiene
                        ninguna (`_aprender_maquina_del_producto`). Una orden que
                        por única vez va en otra máquina no corrige la ficha. */}
                    <Selector
                      etiqueta="Máquina"
                      opciones={opcionesDelCampoMaquina}
                      valor={valorDelCampoMaquina}
                      onCambio={elegirMaquinaEnElCampo}
                      placeholder="Elegir impresora"
                    />
                  </div>
                  {/* Sale de la ficha del producto, pero hoy sólo 158 de 1.211
                      lo tienen cargado: por eso el rótulo avisa cuando falta. */}
                  <label data-campo="impresion_cilindro">
                    <span className={ROTULO}>
                      Cilindro (mm){origenDelProducto(form.impresion_cilindro)}
                    </span>
                    <Input type="number" step="0.01" placeholder="0,00" value={form.impresion_cilindro ?? ""}
                      onChange={(e) => set("impresion_cilindro", num(e.target.value))} />
                  </label>
                </div>
              </div>
            </section>

            {/* ② Retroverso: la excepción. Va en su propio recuadro y no mezclado
                con los campos de arriba, justamente para que se lea como lo que
                es: algo que la mayoría de las órdenes deja vacío. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Retroverso</h2>
              <div>
                <label className="block" data-campo="impresion_retroverso">
                  <span className={ROTULO}>Qué se imprime atrás · opcional</span>
                  <textarea
                    value={form.impresion_retroverso ?? ""}
                    onChange={(e) => set("impresion_retroverso", e.target.value)}
                    rows={2}
                    placeholder="Dejalo vacío si la etiqueta se imprime sólo de frente"
                    className="min-h-[5rem] w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40"
                  />
                </label>
                <p className="mt-2 text-[0.875rem] font-semibold text-foreground-2">
                  Lo llevan uno o dos clientes: casi todas las órdenes van sólo de frente.
                </p>
              </div>
            </section>

            {/* ③ Lo que se llena a mano: no son campos, es el aviso de qué
                recuadros van a salir vacíos en el papel. Si no se dice, el que
                carga la orden cree que falta algo. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Lo llena el operario en la máquina</h2>
              <div>
                <p className="text-[0.9375rem] font-semibold leading-relaxed text-foreground">
                  Colores · Operario · Fecha · Observaciones
                </p>
                <p className="mt-2 text-[0.875rem] font-semibold text-foreground-2">
                  Salen impresos en blanco en la ficha para completar a mano.
                </p>
              </div>
            </section>
          </div>
        )

      // ── Step 4: Troquelado ──────────────────────────────────────────────
      // En pantalla queda lo que el sistema ya sabe o la oficina tiene que
      // decidir: las medidas de la etiqueta y el envase. La máquina y las
      // observaciones las escribe el que troquela, así que salen impresas en
      // blanco igual que en Extrusión e Impresión.
      case 4:
        return (
          <div className="flex flex-col gap-5">

            {/* ① Las medidas: las dos vienen de la ficha del producto. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">La etiqueta</h2>
              <div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {/* CIERRE, no «Ancho»: es el diámetro de la tapa del envase
                      (13,4 · 24,9 · 27,6…) y la ficha del producto lo tiene en
                      1.143 de 1.211. El ancho se tipeaba a mano y no lo
                      completaba nadie. */}
                  <label data-campo="troquelado_cierre">
                    <span className={ROTULO}>
                      Cierre{origenDelProducto(form.troquelado_cierre)}
                    </span>
                    <Input type="number" step="0.01" placeholder="0,00" value={form.troquelado_cierre ?? ""}
                      onChange={(e) => set("troquelado_cierre", num(e.target.value))} />
                  </label>
                  {/* Centímetros, no milímetros: es el MISMO alto que usa la
                      cuenta de metros de extrusión, y los altos de la ficha de
                      producto (4 a 20) son centímetros de etiqueta. */}
                  <label data-campo="troquelado_alto">
                    <span className={ROTULO}>
                      Alto (cm){origenDelProducto(form.troquelado_alto)}
                    </span>
                    <Input type="number" step="0.01" placeholder="0,00" value={form.troquelado_alto ?? ""}
                      onChange={(e) => set("troquelado_alto", num(e.target.value))} />
                  </label>
                </div>
              </div>
            </section>

            {/* ② El envase vive acá, que es el paso donde se troquela, y no en
                el paso General: ahí sólo va el pedido (marca, producto y cuánto
                se hace). Vale para todas las impresoras. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">El envase</h2>
              <div>
                <div className="max-w-[420px]" data-campo="troquelado_envase">
                  <span className={ROTULO}>Cuál</span>
                  <EnvaseSelector catalogo={envases} value={form.troquelado_envase ?? ""}
                    onChange={(v) => set("troquelado_envase", v)}
                    />
                </div>
                {/* Código y ubicación salen de la ficha del producto: el que va a
                    buscar el envase al depósito necesita saber DÓNDE está. Sólo
                    aparecen si están cargados, que hoy es la minoría. */}
                {(() => {
                  const p = clienteProductos.find((x) => x.id === form.cliente_producto_id)
                  const partes = [
                    p?.envase_codificado ? `Código ${p.envase_codificado}` : null,
                    p?.ubicacion ? `Ubicación ${p.ubicacion}` : null,
                  ].filter(Boolean)
                  if (partes.length === 0) return null
                  return (
                    <p className="mt-3 text-[0.875rem] font-semibold text-foreground">
                      {partes.join(" · ")}
                    </p>
                  )
                })()}
              </div>
            </section>

            {/* ③ Lo que sale en blanco en el papel. Si no se dice, el que carga
                la orden cree que le falta completar algo. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Lo llena el operario en la máquina</h2>
              <div>
                <p className="text-[0.9375rem] font-semibold leading-relaxed text-foreground">
                  Máquina · Operario · Fecha · Observaciones
                </p>
                <p className="mt-2 text-[0.875rem] font-semibold text-foreground-2">
                  Salen impresos en blanco en la ficha para completar a mano.
                </p>
              </div>
            </section>
          </div>
        )

      // ── Step 5: Finalización ─────────────────────────────────────────────
      // Arranca con el resumen de los cuatro pasos anteriores. El alta son cinco
      // pantallas y la última es la que se firma: antes de guardar hay que poder
      // releer TODO lo cargado sin volver atrás paso por paso.
      //
      // Es de sólo lectura a propósito. Si acá también se pudiera editar habría
      // dos lugares para el mismo dato y ninguno sería el bueno; para corregir
      // algo se vuelve al paso donde vive, que además lo muestra con su contexto.
      case 5: {
        const producto    = clienteProductos.find((x) => x.id === form.cliente_producto_id)
        const responsable = opcionesResponsable.find((u) => u.id === form.responsable_id)
        // LOS MISMOS metros que muestran General y Extrusión, y los mismos que se
        // guardan al enviar (ver `handleSubmit`). Antes acá había otra cuenta
        // —`cantidad × alto × 1,20`— que para 200.000 etiquetas daba 1.440.000 m
        // contra los 1.600 reales: tres números distintos para el mismo dato en
        // el mismo formulario. Hay UNA sola fuente, `calcularMetrosExtrusion`.
        const metros      = calcularMetrosExtrusion(form.cantidad, form.troquelado_alto)
        const maquina     = maquinaValor
        const envaseExtra = [
          producto?.envase_codificado ? `Cód. ${producto.envase_codificado}` : null,
          producto?.ubicacion ? `Ubic. ${producto.ubicacion}` : null,
        ].filter(Boolean).join(" · ")

        return (
          <div className="flex flex-col gap-5">

            {/* ① El resumen de todo lo anterior */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Lo que cargaste</h2>
              <div className="flex flex-col gap-6">

                <BloqueResumen titulo="El pedido">
                  <DatoResumen label="Marca" valor={clienteName} />
                  <DatoResumen label="Producto" valor={producto ? etiquetaDeProducto(producto) : null} />
                  <DatoResumen
                    label="Cantidad"
                    valor={form.cantidad != null ? formatoAr(form.cantidad, 0) : null}
                    sufijo="etiquetas"
                  />
                  <DatoResumen label="Fecha" valor={fechaLegible(form.fecha)} />
                  <DatoResumen label="Comprometida con el cliente" valor={form.fecha_comprometida ? fechaLegible(form.fecha_comprometida) : null} />
                  <DatoResumen
                    label="Responsable"
                    valor={responsable ? (responsable.nombre_completo || responsable.email) : null}
                  />
                  <DatoResumen
                    label="Estado"
                    valor={form.estado === "borrador" ? "Borrador" : "Entra a producción"}
                  />
                </BloqueResumen>

                <BloqueResumen titulo="Extrusión">
                  <DatoResumen
                    label="Ancho"
                    valor={form.extrusion_ancho != null ? formatoAr(form.extrusion_ancho) : null}
                    sufijo="mm"
                  />
                  <DatoResumen
                    label="Micronaje"
                    valor={form.extrusion_espesor != null ? formatoAr(form.extrusion_espesor, 0) : null}
                    sufijo="µ"
                  />
                  <DatoResumen label="Color" valor={form.extrusion_color} />
                  <DatoResumen
                    label="Hay que extrudir"
                    valor={metros != null ? formatoAr(metros) : null}
                    sufijo="m de film"
                  />
                </BloqueResumen>

                <BloqueResumen titulo="Impresión">
                  <DatoResumen label="Máquina" valor={maquina} />
                  <DatoResumen
                    label="Cilindro"
                    valor={form.impresion_cilindro != null ? formatoAr(form.impresion_cilindro) : null}
                    sufijo="mm"
                  />
                  <DatoResumen
                    label="Retroverso"
                    valor={form.impresion_retroverso?.trim() || "Sólo frente"}
                  />
                </BloqueResumen>

                <BloqueResumen titulo="Troquelado">
                  <DatoResumen
                    label="Cierre"
                    valor={form.troquelado_cierre != null ? formatoAr(form.troquelado_cierre) : null}
                  />
                  <DatoResumen
                    label="Alto"
                    valor={form.troquelado_alto != null ? formatoAr(form.troquelado_alto) : null}
                    sufijo="cm"
                  />
                  <DatoResumen label="Envase" valor={form.troquelado_envase} />
                  <DatoResumen label="Dónde está" valor={envaseExtra || null} />
                </BloqueResumen>

                {/* Lo que NO está acá lo carga la planta al escanear el QR de la
                    ficha (bobinas en extrusión, colores en impresión). Decirlo
                    evita que el que firma crea que el resumen le está
                    escondiendo algo. */}
                <p className="border-t border-border pt-3 text-[0.875rem] font-semibold leading-relaxed text-foreground-2">
                  Bobinas, colores, operarios y observaciones de máquina no van acá:
                  la planta los carga al escanear el QR de la ficha, y salen
                  impresos si ya están cargados (si no, en blanco).
                </p>
              </div>
            </section>

            {/* ② Control de calidad */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Control de calidad</h2>
              <div>
                <label className="block" data-campo="control_calidad">
                  <span className={ROTULO}>Observaciones · opcional</span>
                  <textarea value={form.control_calidad ?? ""} rows={3}
                    placeholder="Notas de control de calidad…"
                    onChange={(e) => set("control_calidad", e.target.value)}
                    className="min-h-[5rem] w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40" />
                </label>
              </div>
            </section>

            {/* ③ Totales.
                Las fechas por etapa se fueron del formulario: las seis se
                cargaban a mano y ninguna se llenaba. Extrusión, impresión y
                troquelado las escribe el escaneo del QR —fecha real del paso por
                la máquina, no la que alguien recuerda al cerrar la orden— y las
                columnas siguen en la base: el formulario reenvía lo que ya
                tienen, así que editar una orden no pisa lo que marcó la planta. */}
            <section className="rounded-3xl bg-card p-5 shadow-card sm:px-[1.625rem] sm:py-6 dark:border dark:border-border">
              <h2 className="mb-4 font-display text-[1.3125rem] font-bold text-foreground">Totales</h2>
              <div className="flex flex-col gap-5">
                {/* El total en pesos se fue: la orden de trabajo es un papel de
                    planta y el precio no se decide acá. La columna sigue en la
                    base y el formulario reenvía lo que ya tenga cargado, así que
                    editar una orden vieja no le borra el total. */}
                <label className="block max-w-[420px]" data-campo="cantidad">
                  <span className={ROTULO}>Cantidad de etiquetas</span>
                  <CampoCantidad value={form.cantidad ?? null} onChange={(v) => set("cantidad", v)}
                    placeholder="Ej: 100.000" />
                </label>
                <label className="block" data-campo="observaciones">
                  <span className={ROTULO}>Observaciones generales · opcional</span>
                  <Input placeholder="Notas adicionales" value={form.observaciones ?? ""}
                    onChange={(e) => set("observaciones", e.target.value)} />
                </label>
              </div>
            </section>
          </div>
        )
      }
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="min-h-full w-full bg-background pb-0">

        {/* ── Elegir impresora ──────────────────────────────────────────────
            Sólo a pedido, con «Elegir» o «Cambiar» en la barra de arriba: la
            impresora sale del producto. El formulario NO se desmonta: se tapa,
            así no se pierde nada de lo ya cargado. */}
        {eligiendoMaquina && (
          /* `fixed inset-0` y no en el flujo: `ElegirMaquina` es una pantalla
             entera, pensada para cuando era el paso 0 y no había nada debajo.
             Puesta en el flujo del formulario se APILA arriba y abajo queda el
             formulario asomando, que es ruido justo cuando hay que elegir una
             sola cosa. Tapándolo, el formulario sigue montado —no se pierde
             nada de lo cargado— y la pantalla vuelve a ser una decisión sola. */
          <div className="fixed inset-0 z-40 overflow-y-auto bg-background">
            <ElegirMaquina
              actual={maquinaActual}
              onElegir={(m) => { setTocado(true); setMaquinaElegida(m); setMaquinaDelProducto(false); setEligiendoMaquina(false) }}
              /* SIEMPRE vuelve al formulario. Cuando el selector era el paso 0,
                 salir sin elegir era salir de la orden; ahora sólo se abre
                 desde adentro del formulario, y salir de la orden ahí tiraría
                 todo lo cargado. */
              onCancelar={() => setEligiendoMaquina(false)}
            />
          </div>
        )}

        {/* ── Overlay de éxito ────────────────────────────────────────────── */}
        {success && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background/95 backdrop-blur-sm gap-5 animate-in fade-in duration-300">
            <div className="flex size-20 items-center justify-center rounded-full bg-ok-soft ring-2 ring-ok animate-in zoom-in-50 duration-300">
              <Check className="size-10 text-ok stroke-[2.5]" />
            </div>
            <div className="text-center">
              <p className="font-display text-2xl font-bold text-foreground">{orden ? "Orden actualizada" : "¡Orden creada!"}</p>
              <p className="mt-1 text-base text-foreground-2">Los cambios fueron guardados correctamente</p>
            </div>
          </div>
        )}

        {/* ── Cuerpo de la página (maqueta «Nueva orden»): volver, título con la
            impresora a la derecha, stepper en pastilla con la fecha al lado,
            las tarjetas de cada paso y la barra de navegación en pastilla. ── */}
        <div className="mx-auto flex w-full max-w-[68.75rem] flex-col gap-5 px-4 pb-4 pt-5 sm:px-8 lg:px-12">

          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={() => onDone(false)}
              className="-ml-2 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full px-2 text-base font-semibold text-foreground-2 transition-colors hover:text-foreground"
            >
              <ChevronLeft className="size-5" /> Órdenes de trabajo
            </button>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <h1 className="min-w-0 font-display text-[1.75rem] font-bold leading-[1.05] tracking-tight text-foreground md:text-[2.5rem]">
                {orden ? `Editar ${orden.numero}` : "Nueva orden"}
                {clienteName && <span className="font-normal text-foreground-2"> · {clienteName}</span>}
              </h1>

              {/* La impresora, en una pastilla a la derecha. SÓLO CUANDO HAY ALGO
                  QUE DECIR: una impresora puesta, un producto elegido que no la
                  tiene, o un guardado que la frenó. Antes de elegir el producto
                  no se muestra nada: todavía no se sabe y no falta nada. */}
              {(maquinaValor || form.cliente_producto_id != null || faltaMaquina) && (
                <div className="flex shrink-0 items-center gap-3 rounded-full bg-card py-2 pl-2.5 pr-2 shadow-card dark:border dark:border-border">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-lila">
                    <Printer className="size-5" strokeWidth={1.75} />
                  </span>
                  <span className="leading-tight">
                    <small className="block text-sm text-muted-foreground">Impresora</small>
                    <b className="block text-base font-bold text-foreground">
                      {maquinaValor || <span className="font-semibold text-foreground-2">sin impresora</span>}
                    </b>
                  </span>
                  <button
                    type="button"
                    onClick={() => setEligiendoMaquina(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-4 text-[0.9375rem] font-semibold text-foreground transition-colors hover:bg-subtle"
                  >
                    <RefreshCw className="size-4" strokeWidth={2.2} />
                    {maquinaValor ? "Cambiar" : "Elegir"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Stepper: pastilla con círculo numerado + nombre (sólo los pasos ya
              visitados son clickeables). En celular sólo el paso actual dice su nombre. */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <ol className="sin-barra flex max-w-full gap-1 overflow-x-auto rounded-full bg-card p-1.5 shadow-card dark:border dark:border-border">
              {STEPS.map((s) => {
                const isDone    = s.id < step
                const isCurrent = s.id === step
                return (
                  <li key={s.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => { if (isDone) { setError(""); setDir(-1); setStep(s.id) } }}
                      disabled={!isDone}
                      aria-current={isCurrent ? "step" : undefined}
                      aria-label={`Paso ${s.id}: ${s.label}`}
                      className={`inline-flex h-[2.875rem] items-center gap-2.5 rounded-full pl-2 pr-2 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-[1.125rem] ${
                        isCurrent
                          ? "bg-nav-on pr-[1.125rem] text-nav-on-foreground"
                          : isDone
                            ? "cursor-pointer text-foreground-2 hover:text-foreground"
                            : "cursor-default text-muted-foreground"
                      }`}
                    >
                      <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${
                        isCurrent ? "bg-nav-dot text-nav-on" : "bg-subtle"
                      }`}>
                        {isDone ? <Check className="size-4" strokeWidth={3} /> : s.id}
                      </span>
                      <span className={isCurrent ? "" : "hidden sm:inline"}>{s.label}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
            {/* La fecha no es un campo: se informa y ya, donde no se confunde
                con algo que haya que completar. */}
            <span className="inline-flex items-center gap-2 text-base text-foreground-2">
              <CalendarDays className="size-[1.125rem] shrink-0" strokeWidth={2.2} />
              Fecha <b className="font-bold text-foreground">{fechaLegible(form.fecha)}</b>
            </span>
          </div>

          {/* Content (key={step} → anima la entrada en la dirección del movimiento) */}
          <div className="max-sm:-mx-4 max-sm:overflow-x-clip max-sm:px-4">
          <div key={step} className={`animate-in fade-in duration-300 ${dir === 1 ? "slide-in-from-right-8" : "slide-in-from-left-8"}`}>
            {renderStep()}
          </div>
          </div>
          {error && (
            <p role="alert" className="rounded-2xl bg-bad-soft px-5 py-4 text-base font-semibold text-bad">{error}</p>
          )}

          {/* Navegación sticky: siempre a la vista. El botón del asistente se corre
              arriba de esta barra (ver boton-asistente.tsx). */}
          <div className="sticky bottom-0 z-10 -mx-1 pb-1 pt-2">
            <div className="flex flex-wrap items-center gap-3 rounded-[2rem] bg-card px-3 py-3 shadow-card max-sm:[&>button]:flex-1 sm:px-5 dark:border dark:border-border">
              <span className="text-base font-semibold text-foreground-2 max-sm:sr-only">
                Paso <span className="text-foreground">{step}</span> de {STEPS.length}
              </span>
              <span className="flex-1 max-sm:hidden" />
              <Button
                type="button" variant="outline"
                onClick={step === 1 ? () => onDone(false) : goPrev}
                disabled={saving}
                className="gap-1.5"
              >
                {step > 1 && <ChevronLeft className="size-[1.125rem]" />}
                {step === 1 ? "Cancelar" : "Atrás"}
              </Button>
              {step < STEPS.length ? (
                <Button type="button" onClick={goNext} className="gap-2">
                  Continuar <ChevronRight className="size-5" />
                </Button>
              ) : (
                <Button type="button" onClick={handleSubmit} disabled={saving} className="gap-2">
                  {saving ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />}
                  {orden ? "Guardar cambios" : "Crear orden"}
                </Button>
              )}
            </div>
          </div>
        </div>

    </div>
  )
}
