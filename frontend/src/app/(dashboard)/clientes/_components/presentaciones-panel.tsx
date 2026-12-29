"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { nombreYaDiceElVolumen, tamanioCorto, volumenLegible } from "@/lib/producto"
import type { ClienteProducto, Maquina } from "@/types/database"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, type CambioSelect } from "@/components/ui/select"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FotosEtiqueta } from "./fotos-etiqueta"
import {
  Pencil, Check, Loader2, AlertCircle, Plus, Trash2, MapPin, Printer,
  ChevronRight, ChevronLeft, ClipboardList,
} from "lucide-react"

// Presentaciones del cliente: tarjetas arriba + detalle de la elegida abajo
// (desktop) o lista primero y detalle a pantalla completa (mobile).

// ─── Formulario ───────────────────────────────────────────────────────────────
type ProdForm = {
  nombre: string; envase: string; envase_codificado: string; ubicacion: string
  volumen_cantidad: string; volumen_unidad: string
  lamina: string; muestra: string; alto: string; cilindro: string; cierre: string
  maquina_impresora_id: string
}
const EMPTY: ProdForm = { nombre:"", envase:"", envase_codificado:"", ubicacion:"", volumen_cantidad:"", volumen_unidad:"", lamina:"", muestra:"", alto:"", cilindro:"", cierre:"", maquina_impresora_id:"" }
const toForm = (p: ClienteProducto): ProdForm => ({
  nombre: p.nombre ?? "", envase: p.envase ?? "",
  envase_codificado: p.envase_codificado ?? "",
  ubicacion: p.ubicacion ?? "",
  volumen_cantidad: p.volumen_cantidad != null ? String(p.volumen_cantidad) : "",
  volumen_unidad: p.volumen_unidad ?? "", lamina: p.lamina ?? "", muestra: p.muestra ?? "",
  alto: p.alto != null ? String(p.alto) : "",
  cilindro: p.cilindro != null ? String(p.cilindro) : "",
  cierre: p.cierre != null ? String(p.cierre) : "",
  maquina_impresora_id: p.maquina_impresora_id != null ? String(p.maquina_impresora_id) : "",
})
const toBody = (f: ProdForm) => ({
  nombre: f.nombre || null, envase: f.envase || null,
  envase_codificado: f.envase_codificado || null,
  ubicacion: f.ubicacion || null,
  volumen_cantidad: f.volumen_cantidad ? Number(f.volumen_cantidad) : null,
  volumen_unidad: f.volumen_unidad || null, lamina: f.lamina || null, muestra: f.muestra || null,
  alto: f.alto ? Number(f.alto) : null,
  cilindro: f.cilindro ? Number(f.cilindro) : null,
  cierre: f.cierre ? Number(f.cierre) : null,
  maquina_impresora_id: f.maquina_impresora_id ? Number(f.maquina_impresora_id) : null,
})

/** El código "P-01" de la presentación, para nombrarla en los diálogos. */
function codigoDe(productos: ClienteProducto[], producto: ClienteProducto) {
  const idx = productos.findIndex((p) => p.id === producto.id)
  return `P-${String((idx < 0 ? 0 : idx) + 1).padStart(2, "0")}`
}

/** Unidades aceptadas de acá en adelante. La base tiene 11 variantes para 4
 *  conceptos ("lts", "lt", " lts", "cc", "ml"…) justamente por haber sido texto
 *  libre; se cierra a dos y se normaliza el volumen a ml o lt. */
const UNIDADES = ["ml", "lt"]

/** Etiqueta + control. */
function Campo({ label, children, className = "" }: {
  label: string; children: React.ReactNode; className?: string
}) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-sm font-semibold text-foreground-2">{label}</label>
      {children}
    </div>
  )
}

function ProductInlineForm({ data, onChange, onSave, onCancel, saving, isNew, envases, impresoras, sugerencias }: {
  data: ProdForm; onChange: (d: ProdForm) => void
  onSave: () => void; onCancel: () => void; saving: boolean; isNew?: boolean
  envases: string[]
  impresoras: Maquina[]
  sugerencias: { laminas: string[]; ubicaciones: string[]; altos: number[]; cilindros: number[] }
}) {
  const set = (k: keyof ProdForm) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...data, [k]: e.target.value })
  const setSel = (k: keyof ProdForm) => (e: CambioSelect) => onChange({ ...data, [k]: e.target.value })
  const inp = "h-11 rounded-xl bg-input border-border text-base focus-visible:border-lila/50 focus-visible:ring-lila/20"
  const sel = `${inp} w-full px-3 py-1.5`

  return (
    <div>
      <p className="mb-4 font-display text-2xl font-bold text-foreground">
        {isNew ? "Nueva presentación" : "Editar presentación"}
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Campo label="Producto" className="col-span-2 md:col-span-4">
          <Input value={data.nombre} onChange={set("nombre")} placeholder="Agua, Lavandina, Gaseosa..." className={inp} />
        </Campo>
        <Campo label="Volumen">
          <Input type="number" value={data.volumen_cantidad} onChange={set("volumen_cantidad")} className={inp} />
        </Campo>

        <Campo label="Unidad">
          <Select value={data.volumen_unidad} onChange={setSel("volumen_unidad")} className={sel}>
            <option value="">—</option>
            {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
            {/* Una presentación vieja puede decir "lts" o "cc": se conserva como
                está para que editar otro campo no le cambie la unidad sola. */}
            {data.volumen_unidad && !UNIDADES.includes(data.volumen_unidad) && (
              <option value={data.volumen_unidad}>{data.volumen_unidad} (como estaba)</option>
            )}
          </Select>
        </Campo>

        <Campo label="Lámina">
          <Input list="laminas-list" value={data.lamina} onChange={set("lamina")} autoComplete="off" className={inp} />
          <datalist id="laminas-list">{sugerencias.laminas.map((v) => <option key={v} value={v} />)}</datalist>
        </Campo>

        <Campo label="Cód. Envase">
          <Input value={data.envase_codificado} onChange={set("envase_codificado")} className={inp} />
        </Campo>

        <Campo label="Ubicación">
          <Input list="ubicaciones-list" value={data.ubicacion} onChange={set("ubicacion")} autoComplete="off" className={inp} />
          <datalist id="ubicaciones-list">{sugerencias.ubicaciones.map((v) => <option key={v} value={v} />)}</datalist>
        </Campo>

        <Campo label="Alto">
          <Input type="number" list="altos-list" value={data.alto} onChange={set("alto")} autoComplete="off" className={inp} />
          <datalist id="altos-list">{sugerencias.altos.map((v) => <option key={v} value={v} />)}</datalist>
        </Campo>

        <Campo label="Cilindro (ø)">
          <Input type="number" list="cilindros-list" value={data.cilindro} onChange={set("cilindro")} autoComplete="off" className={inp} />
          <datalist id="cilindros-list">{sugerencias.cilindros.map((v) => <option key={v} value={v} />)}</datalist>
        </Campo>

        <Campo label="Cierre (int)">
          <Input type="number" value={data.cierre} onChange={set("cierre")} className={inp} />
        </Campo>
        <Campo label="Envase">
          <Input list="envases-inline-list" value={data.envase} onChange={set("envase")} autoComplete="off" className={inp} />
          <datalist id="envases-inline-list">
            {envases.map((e) => <option key={e} value={e} />)}
          </datalist>
        </Campo>
        <Campo label="Impresora" className="col-span-2">
          <Select
            value={data.maquina_impresora_id}
            onChange={(e) => onChange({ ...data, maquina_impresora_id: e.target.value })}
            className={sel}
          >
            <option value="">Sin asignar</option>
            {data.maquina_impresora_id
              && !impresoras.some((m) => String(m.id) === data.maquina_impresora_id) && (
              <option value={data.maquina_impresora_id}>
                Impresora guardada (id {data.maquina_impresora_id})
              </option>
            )}
            {impresoras.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.nombre}{m.activa ? "" : " (inactiva)"}
              </option>
            ))}
          </Select>
        </Campo>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}
          className="h-12 rounded-full border-border bg-transparent px-6 text-base font-semibold">Cancelar</Button>
        <Button onClick={onSave} disabled={saving}
          className="h-12 gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Guardar
        </Button>
      </div>
    </div>
  )
}

// ─── Etiquetas de ubicación (amarillo y negro, iguales en claro y oscuro) ────
const AMARILLO = "#F5EB4A"
const NEGRO = "#111111"

function UbicacionChip({ valor }: { valor: string }) {
  return (
    <span
      className="inline-flex h-8 shrink-0 items-center rounded-[0.625rem] px-3 font-mono text-base font-bold tracking-[0.02em]"
      style={{ background: AMARILLO, color: NEGRO, boxShadow: `inset 0 0 0 1.5px ${NEGRO}` }}
    >
      {valor}
    </span>
  )
}

function UbicacionTag({ valor }: { valor: string }) {
  return (
    <span
      className="inline-flex items-center gap-3 rounded-[1.125rem] py-2.5 pl-4 pr-5"
      style={{ background: AMARILLO, color: NEGRO, boxShadow: `inset 0 0 0 2px ${NEGRO}` }}
    >
      <MapPin className="h-[1.625rem] w-[1.625rem] shrink-0" style={{ color: NEGRO }} aria-hidden="true" />
      <span className="flex flex-col leading-[1.1]">
        <small className="text-[0.8125rem] font-bold" style={{ color: NEGRO }}>Ubicación del envase</small>
        <b className="font-mono text-[1.875rem] font-bold tracking-[0.02em]">{valor}</b>
      </span>
    </span>
  )
}

// ─── Detalle ──────────────────────────────────────────────────────────────────
const vacio = <span className="font-normal text-muted-foreground">—</span>
const tiene = (v: string | number | null | undefined) =>
  v != null && String(v).trim() !== ""

function Medida({ label, valor }: { label: string; valor: number | null }) {
  return (
    <div className="min-w-0 rounded-[1.125rem] bg-subtle p-3 sm:rounded-[1.375rem] sm:px-5 sm:py-[1.125rem]">
      <p className="text-sm font-semibold leading-tight text-foreground-2 sm:text-[0.9375rem] xl:text-[1.0625rem]">{label}</p>
      <p className="mt-1 text-[1.75rem] font-bold leading-none tabular-nums text-foreground sm:mt-2 sm:text-[2.375rem]">
        {valor != null ? valor : vacio}
      </p>
    </div>
  )
}

// Casillero de la ficha técnica: nombre arriba, dato grande abajo. Las líneas
// entre casilleros salen del `gap-px` sobre fondo de borde, como una planilla.
function Dato({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 bg-card px-4 py-3.5 sm:px-5 sm:py-4">
      <dt className="text-[0.9375rem] font-semibold leading-tight text-foreground-2 xl:text-[1.0625rem]">{label}</dt>
      <dd className="mt-1.5 break-words text-[1.375rem] font-bold leading-tight text-foreground xl:text-[1.625rem]">
        {children}
      </dd>
    </div>
  )
}

/** El volumen, primero y grande: es lo que distingue dos presentaciones que se
 *  llaman igual («Agua» de 500 ml y «Agua» de 6 lt). Va con los colores dados
 *  vuelta —blanco en oscuro, azul en claro— para que sea lo primero que se ve. */
function Volumen({ producto }: { producto: ClienteProducto }) {
  const [numero, ...unidad] = (tamanioCorto(producto) || volumenLegible(producto)).split(" ")
  const caja = "flex min-h-14 w-20 shrink-0 items-center justify-center rounded-[0.875rem] sm:min-h-[3.75rem] sm:w-24"
  if (!numero) {
    return (
      <span className={`${caja} border-2 border-dashed border-border text-center text-sm font-semibold leading-tight text-foreground-2`}>
        Sin<br />volumen
      </span>
    )
  }
  return (
    <span className={`${caja} whitespace-nowrap bg-nav-on text-nav-on-foreground`}>
      <span>
        <b className={`font-bold leading-none tracking-[-0.02em] tabular-nums ${numero.length > 3 ? "text-xl sm:text-2xl" : "text-2xl sm:text-[1.75rem]"}`}>{numero}</b>
        {unidad.length > 0 && <span className="ml-1 text-base font-semibold">{unidad.join(" ")}</span>}
      </span>
    </span>
  )
}

function DetallePresentacion({ producto, idx, total, onEdit, onDelete, deleting, disabled }: {
  producto: ClienteProducto; idx: number; total: number
  onEdit: () => void; onDelete: () => void; deleting: boolean; disabled: boolean
}) {
  const volumen = volumenLegible(producto) || null
  const ubicacion = tiene(producto.ubicacion) ? String(producto.ubicacion).trim() : null

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-[15rem]">
          <p className="text-sm font-semibold text-muted-foreground">Presentación {idx + 1} de {total}</p>
          <h3 className="mt-1 break-words font-display text-[1.75rem] font-bold leading-tight text-foreground sm:text-[2rem]">
            {producto.nombre || "Sin nombre"}
            {volumen && !nombreYaDiceElVolumen(producto.nombre ?? "", producto) && (
              <span className="whitespace-nowrap text-lila"> {tamanioCorto(producto) ?? volumen}</span>
            )}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {ubicacion ? (
            <UbicacionTag valor={ubicacion} />
          ) : (
            <span className="inline-flex h-10 items-center rounded-full bg-neutral-soft px-4 text-[0.9375rem] font-semibold text-neutral">
              Sin ubicación cargada
            </span>
          )}
          <Button variant="outline" onClick={onEdit} disabled={disabled}
            className="h-12 gap-2 rounded-full border-border bg-transparent px-5 text-base font-semibold">
            <Pencil className="h-4 w-4" />Editar
          </Button>
          <button type="button" onClick={onDelete} disabled={disabled || deleting}
            aria-label="Eliminar presentación"
            className="grid h-12 w-12 place-items-center rounded-full border border-border text-bad transition-colors hover:bg-bad-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila disabled:opacity-40">
            {deleting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Trash2 className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Ficha técnica: la foto (dice de un vistazo qué etiqueta es) y, en
          pantalla ancha, a su lado las medidas y los datos (estirados al alto de la
          foto). En celular, todo apilado. */}
      <div className="mt-6 grid gap-2.5 sm:gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)]">
        <FotosEtiqueta
          key={producto.id}
          clienteId={producto.cliente_id}
          productoId={producto.id}
          nombre={producto.nombre || "esta presentación"}
          disabled={disabled}
        />
        <div className="flex min-w-0 flex-col gap-2.5 sm:gap-3.5">
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
            <Medida label="Alto" valor={producto.alto} />
            <Medida label="Cilindro ø" valor={producto.cilindro} />
            <Medida label="Cierre (int)" valor={producto.cierre} />
          </div>

          <section
            aria-labelledby={`ficha-${producto.id}`}
            className="flex flex-col rounded-[1.125rem] bg-subtle p-3 sm:rounded-[1.375rem] sm:p-4 xl:flex-1"
          >
            <h4 id={`ficha-${producto.id}`}
              className="flex min-h-11 items-center gap-2 pl-1 font-display text-[1.125rem] font-bold text-foreground xl:text-[1.25rem]">
              <ClipboardList className="h-5 w-5 text-foreground-2" aria-hidden="true" />Ficha técnica
            </h4>
            <dl className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-[1rem] bg-border sm:grid-cols-3 xl:flex-1 xl:auto-rows-fr xl:grid-cols-2 2xl:grid-cols-3">
              <Dato label="Envase">{tiene(producto.envase) ? producto.envase : vacio}</Dato>
              <Dato label="Código del envase">
                {tiene(producto.envase_codificado)
                  ? <span className="font-mono text-lila">{producto.envase_codificado}</span>
                  : vacio}
              </Dato>
              <Dato label="Volumen">{volumen ?? vacio}</Dato>
              <Dato label="Lámina">{tiene(producto.lamina) ? producto.lamina : vacio}</Dato>
              <Dato label="Muestra">{tiene(producto.muestra) ? producto.muestra : vacio}</Dato>
              <Dato label="Impresora">
                {tiene(producto.maquina_impresora_nombre)
                  ? <span className="inline-flex items-center gap-2"><Printer className="h-5 w-5 shrink-0 text-foreground-2" aria-hidden="true" />{producto.maquina_impresora_nombre}</span>
                  : vacio}
              </Dato>
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}

// ─── Panel ────────────────────────────────────────────────────────────────────
export function PresentacionesPanel({ clienteId, productos, onProductosChange }: {
  clienteId: number; productos: ClienteProducto[]
  onProductosChange: (p: ClienteProducto[]) => void
}) {
  const [selId, setSelId] = useState<number | null>(null)
  // Mobile: false = se ve la lista; true = se ve el detalle a pantalla completa.
  const [detalleMobile, setDetalleMobile] = useState(false)
  const [editingId, setEditingId] = useState<number | "new" | null>(null)
  const [form, setForm] = useState<ProdForm>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState<number | null>(null)
  // Presentación pendiente de confirmar el borrado (null = no hay diálogo abierto).
  const [aEliminar, setAEliminar] = useState<ClienteProducto | null>(null)
  const [error, setError] = useState("")
  const [envases, setEnvases] = useState<string[]>([])
  const [impresoras, setImpresoras] = useState<Maquina[]>([])
  // Valores ya usados, para ofrecerlos al cargar en vez de tipear a mano.
  const [sugerencias, setSugerencias] = useState({
    laminas: [] as string[], ubicaciones: [] as string[],
    altos: [] as number[], cilindros: [] as number[],
  })

  useEffect(() => {
    api.admin.envases.list().then((r) => setEnvases(r.map((e: { nombre: string }) => e.nombre))).catch(() => {})
    api.dashboard.filtros()
      .then((f) => setSugerencias({
        laminas: f.laminas ?? [], ubicaciones: f.ubicaciones ?? [],
        altos: f.altos ?? [], cilindros: f.cilindros ?? [],
      }))
      .catch(() => {})
  }, [])

  useEffect(() => {
    api.admin.maquinas.list("impresion").then(setImpresoras).catch(() => {})
  }, [])

  // La seleccionada; si ya no existe (o nunca se eligió) cae en la primera.
  const selIdx = Math.max(0, productos.findIndex((p) => p.id === selId))
  const sel = productos[selIdx] ?? null

  const startEdit = (p: ClienteProducto) => { setForm(toForm(p)); setSelId(p.id); setEditingId(p.id); setDetalleMobile(true); setError("") }
  const startNew  = () => { setForm(EMPTY); setEditingId("new"); setDetalleMobile(true); setError("") }
  const cancel    = () => { setEditingId(null); setForm(EMPTY); setError("") }
  const volverALista = () => { cancel(); setDetalleMobile(false) }

  const save = async () => {
    if (saving) return
    setSaving(true); setError("")
    try {
      const body = toBody(form)
      if (editingId === "new") {
        const n = await api.productos.create(clienteId, body)
        onProductosChange([...productos, n])
        setSelId(n.id)
        toast.success("Presentación agregada")
      } else {
        const u = await api.productos.update(clienteId, editingId as number, body)
        onProductosChange(productos.map((p) => p.id === editingId ? u : p))
        toast.success("Presentación actualizada")
      }
      cancel()
    } catch (e) {
      setError("Error al guardar la presentación")
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la presentación")
    }
    finally { setSaving(false) }
  }

  const remove = async (id: number) => {
    if (deleting != null) return
    setDeleting(id); setError("")
    try {
      await api.productos.delete(clienteId, id)
      const resto = productos.filter((p) => p.id !== id)
      // Queda seleccionada la vecina (la siguiente, o la anterior si era la última).
      const pos = productos.findIndex((p) => p.id === id)
      setSelId(resto[Math.min(pos, resto.length - 1)]?.id ?? null)
      setDetalleMobile(false)
      onProductosChange(resto)
      toast.success("Presentación eliminada")
    } catch (e) {
      setError("Error al eliminar")
      // Se relanza: el ConfirmDialog muestra el error y se queda abierto.
      throw e
    }
    finally { setDeleting(null) }
  }

  const formProps = {
    data: form, onChange: setForm, onSave: save, onCancel: cancel, saving,
    envases, impresoras, sugerencias,
  }
  const enDetalleMobile = detalleMobile || editingId !== null
  const vacia = productos.length === 0

  const botonAgregar = (
    <Button onClick={startNew} disabled={editingId !== null}
      className="h-12 gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground">
      <Plus className="h-5 w-5" />Agregar presentación
    </Button>
  )

  return (
    <section aria-labelledby="presentaciones-titulo" className="min-w-0">
      {/* Cabecera (en mobile se oculta mientras se mira un detalle) */}
      <div className={`mb-5 flex-wrap items-center gap-x-3 gap-y-3 ${enDetalleMobile ? "hidden lg:flex" : "flex"}`}>
        <h2 id="presentaciones-titulo" className="font-display text-[1.75rem] font-bold leading-none text-foreground">Presentaciones</h2>
        {productos.length > 0 && (
          <span className="rounded-full bg-info-soft px-3 py-1 text-[0.9375rem] font-bold text-info">{productos.length}</span>
        )}
        <span className="basis-full text-base text-foreground-2 sm:basis-auto">Lo que le producimos a este cliente</span>
        <div className="w-full sm:ml-auto sm:w-auto [&>button]:w-full sm:[&>button]:w-auto">{botonAgregar}</div>
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-center gap-2 rounded-2xl bg-bad-soft p-3 text-[0.9375rem] font-semibold text-bad">
          <AlertCircle className="h-5 w-5 shrink-0" />{error}
        </div>
      )}

      {vacia && editingId !== "new" && (
        <div className="flex flex-col items-center gap-4 rounded-3xl bg-card px-6 py-14 text-center shadow-card">
          <p className="text-lg font-semibold text-foreground">Este cliente todavía no tiene presentaciones.</p>
          {botonAgregar}
        </div>
      )}

      {vacia && editingId === "new" && (
        <div className="rounded-3xl bg-card p-5 shadow-card sm:p-7">
          <button type="button" onClick={volverALista}
            className="mb-3 inline-flex h-11 items-center gap-1 rounded-full pr-3 text-base font-semibold text-foreground-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila lg:hidden">
            <ChevronLeft className="h-5 w-5" />Presentaciones
          </button>
          <ProductInlineForm {...formProps} isNew />
        </div>
      )}

      {!vacia && (
        // `grid-cols-1`: sin eso, en el celular un envase largo estira la lista y se sale de la pantalla.
        <div className="grid grid-cols-1 gap-4">
          {/* Lista. Con una sola, en compu sobra: el detalle ya la muestra. Con muchas
              se desliza, así el detalle no queda perdido allá abajo. */}
          <div className={`${enDetalleMobile ? "hidden" : ""} ${productos.length === 1 ? "lg:hidden" : "lg:block"} ${
            productos.length > 9 ? "lg:max-h-[18.5rem] lg:overflow-y-auto lg:rounded-3xl lg:pr-2 lg:[&_button]:shadow-none" : ""}`}>
            {/* Desde tablet, a la izquierda y del ancho de su texto: estiradas quedaba un hueco
                enorme en el medio. Con muchas, todas del mismo ancho para leerlas en columnas. */}
            <ul className={`grid grid-cols-1 gap-3 ${productos.length > 9
              ? "sm:grid-cols-[repeat(auto-fill,minmax(0,31rem))]"
              : "sm:flex sm:flex-wrap"}`}>
              {productos.map((p, i) => {
                const activa = i === selIdx
                const ubi = tiene(p.ubicacion) ? String(p.ubicacion).trim() : null
                return (
                  <li key={p.id} className="min-w-0 sm:max-w-[34rem]">
                    <button
                      type="button"
                      onClick={() => { setSelId(p.id); setDetalleMobile(true) }}
                      disabled={editingId !== null}
                      aria-current={activa ? "true" : undefined}
                      className={`flex h-full min-h-[4.5rem] w-full items-center gap-3 rounded-3xl bg-card p-3 pr-4 text-left shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila disabled:cursor-not-allowed disabled:opacity-60 ${
                        activa ? "lg:shadow-[inset_0_0_0_2px_var(--lila)]!" : "hover:bg-subtle"
                      }`}
                    >
                      <Volumen producto={p} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-lg font-bold leading-snug text-foreground [overflow-wrap:anywhere]">{p.nombre || "Sin nombre"}</span>
                        {tiene(p.envase) && (
                          <span className="mt-0.5 block truncate text-[0.9375rem] text-foreground-2">{p.envase}</span>
                        )}
                      </span>
                      {ubi && <UbicacionChip valor={ubi} />}
                      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground lg:hidden" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Detalle / formulario */}
          <div className={`rounded-3xl bg-card p-5 shadow-card sm:p-7 ${enDetalleMobile ? "block" : "hidden lg:block"}`}>
            <button type="button" onClick={volverALista}
              className="mb-3 inline-flex h-11 items-center gap-1 rounded-full pr-3 text-base font-semibold text-foreground-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila lg:hidden">
              <ChevronLeft className="h-5 w-5" />Presentaciones
            </button>
            {editingId !== null ? (
              <ProductInlineForm {...formProps} isNew={editingId === "new"} />
            ) : sel && (
              <DetallePresentacion
                producto={sel}
                idx={selIdx}
                total={productos.length}
                onEdit={() => startEdit(sel)}
                onDelete={() => setAEliminar(sel)}
                deleting={deleting === sel.id}
                disabled={editingId !== null}
              />
            )}
          </div>
        </div>
      )}

      {/* Borrar una presentación la saca de la ficha: se confirma antes. */}
      {aEliminar && (
        <ConfirmDialog
          open
          onOpenChange={(o) => { if (!o) setAEliminar(null) }}
          title="¿Eliminar esta presentación?"
          description={
            <>
              Vas a eliminar{" "}
              <span className="font-semibold text-foreground">
                {codigoDe(productos, aEliminar)}
                {aEliminar.nombre ? ` · ${aEliminar.nombre}` : ""}
              </span>{" "}
              de este cliente. Deja de verse en el sistema, pero queda guardada con sus medidas y sus fotos.
            </>
          }
          confirmLabel="Sí, eliminar"
          cancelLabel="No, volver"
          onConfirm={() => remove(aEliminar.id)}
        />
      )}
    </section>
  )
}
