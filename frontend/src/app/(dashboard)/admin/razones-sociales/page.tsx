"use client"

import React, { useEffect, useState, useCallback, useRef } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { ApiError } from "@/lib/api/client"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { AvisoCuit } from "@/components/aviso-cuit"
import { Badge } from "@/components/ui/badge"
import { Pagination } from "@/components/ui/pagination"
import { PageHeader } from "@/components/ui/page-header"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ClienteNuevoDialog } from "@/app/(dashboard)/clientes/_components/cliente-nuevo-dialog"
import { RazonSocialSelector, claveNombre } from "@/components/razon-social-selector"
import type { Filtros, RazonSocialSimilar } from "@/types/database"
import Link from "next/link"
import { tamanioDesdeNombre } from "@/components/presentacion-card"
import { EmptyState } from "@/components/ui/empty-state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from "@/components/ui/dialog"
import {
  Building2, Plus, Pencil, Loader2,
  Search, Boxes, AlertCircle, Trash2,
  ChevronLeft, ArrowUpRight, Tag, RefreshCw,
} from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

const PER_PAGE = 30
const FILTROS_VACIOS: Filtros = {
  rubros: [], provincias: [], envases: [], razones_sociales: [],
  laminas: [], ubicaciones: [], altos: [], cilindros: [],
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface RazonSocialRow {
  id: number
  numero: number | null
  razon_social: string
  cuit: string | null
  domicilio: string | null
  localidad: string | null
  provincia: string | null
  pais: string | null
  telefono: string | null
  transporte: string | null
  transporte_domicilio: string | null
  transporte_localidad: string | null
  cantidad_marcas: number
  created_at: string | null
}

interface Producto {
  id: number
  nombre: string | null
  volumen_cantidad: number | null
  volumen_unidad: string | null
  lamina: string | null
  alto: number | null
  cilindro: number | null
  cierre: number | null
  envase: string | null
}

interface MarcaDetalle {
  id: number
  id_cliente: number | null
  marca: string | null
  rubro: string | null
  productos: Producto[]
}

interface RazonSocialDetalle extends RazonSocialRow {
  marcas: MarcaDetalle[]
}

// ─── Rubro → variante del Badge ──────────────────────────────────────────────
const RUBRO_VARIANT: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  Agua: "info",
  "Jugos-Gaseosas": "warn",
  Limpieza: "ok",
  Agroquimicos: "bad",
  Aceite: "warn",
}
const rubroVariant = (r?: string | null) => RUBRO_VARIANT[r ?? ""] ?? "neutral"

/** El tamaño es lo que identifica una presentación de un vistazo:
 *  "Agua x 500 ml" → "500 ml". Sin " x " se muestra el nombre entero. */
function resumenPresentacion(p: Producto) {
  const delNombre = tamanioDesdeNombre(p.nombre)
  const delVolumen = p.volumen_cantidad != null
    ? `${p.volumen_cantidad}${p.volumen_unidad ? ` ${p.volumen_unidad}` : ""}`
    : null
  return delNombre ?? delVolumen ?? p.nombre ?? "—"
}

/** Campo del bloque "Datos de la empresa". */
function CampoRS({ label, value, onChange, full = false }: {
  label: string
  value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  full?: boolean
}) {
  return (
    <div className={`space-y-1.5 ${full ? "sm:col-span-2" : ""}`}>
      <label className="block text-sm font-bold text-foreground">{label}</label>
      <Input value={value} onChange={onChange} />
    </div>
  )
}

// ─── Panel de detalle (columna lateral) ──────────────────────────────────────
/** Lo que responde «¿qué marcas hace esta empresa?». La ficha técnica completa
 *  vive en el cliente: desde cada marca se salta a ella. En celular ocupa toda
 *  la pantalla (lista → detalle en 2 pasos) y «Volver» regresa a la lista. */
function DetalleMarcasPanel({
  rs, onClose, onEdit, onAgregarMarca,
}: {
  rs: RazonSocialRow
  onClose: () => void
  onEdit: () => void
  onAgregarMarca: () => void
}) {
  const [data, setData] = useState<RazonSocialDetalle | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState("")

  const fetchDetalle = useCallback(() => {
    setLoading(true)
    setFetchError("")
    api.razonessociales.get(rs.id)
      .then((d) => setData(d as RazonSocialDetalle))
      .catch((e) => setFetchError(e instanceof Error ? e.message : "Error al cargar"))
      .finally(() => setLoading(false))
  }, [rs.id])

  useEffect(() => { fetchDetalle() }, [fetchDetalle])

  return (
    <section
      aria-label={`Detalle de ${rs.razon_social}`}
      className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:sticky lg:top-6"
    >
      <Button variant="ghost" size="sm" onClick={onClose} className="-ml-2 mb-2 lg:hidden">
        <ChevronLeft />Volver a la lista
      </Button>

      <p className="text-[0.9375rem] font-semibold text-foreground-2">Entidad legal</p>
      <h2 className="mt-1 font-display text-[1.75rem] leading-[1.05] font-bold tracking-tight text-foreground">
        {rs.razon_social}
      </h2>

      <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3 rounded-[1.25rem] bg-subtle px-5 py-4">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">CUIT</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-foreground">{rs.cuit || "—"}</p>
        </div>
        <div>
          <p className="text-sm font-semibold text-muted-foreground">N° Cliente</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-foreground">{rs.numero ?? "—"}</p>
        </div>
      </div>

      {/* Sin «Agregar marca» el usuario terminaba creando otra razón social
          con el mismo N° de cliente, porque era el único camino visible. */}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button onClick={onAgregarMarca}>
          <Plus />Agregar marca
        </Button>
        <Button variant="outline" onClick={onEdit} className="shadow-none">
          <Pencil />Editar
        </Button>
      </div>

      <h3 className="mt-6 font-display text-[1.1875rem] font-bold text-foreground">
        Marcas vinculadas
        <sup className="ml-1 text-sm font-semibold text-muted-foreground">{data ? data.marcas.length : rs.cantidad_marcas}</sup>
      </h3>

      <div className="mt-3 space-y-3">
        {loading ? (
          <>
            <AvisoCargando>Cargando marcas…</AvisoCargando>
            {Array.from({ length: Math.min(Math.max(rs.cantidad_marcas ?? 1, 1), 3) }, (_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-[1.25rem] bg-subtle p-4">
                <Skeleton className="size-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2.5">
                  <Skeleton className="h-5 w-3/5 rounded-full" />
                  <Skeleton className="h-3.5 w-2/5 rounded-full" />
                </div>
                <Skeleton className="size-11 shrink-0 rounded-full" />
              </div>
            ))}
          </>
        ) : fetchError ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <div className="flex items-center gap-2 rounded-2xl bg-bad-soft p-3 text-sm font-semibold text-bad">
              <AlertCircle className="size-4 shrink-0" />{fetchError}
            </div>
            <Button variant="outline" size="sm" onClick={fetchDetalle}>
              <RefreshCw />Reintentar
            </Button>
          </div>
        ) : !data || data.marcas.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-subtle">
              <Boxes className="size-7 text-muted-foreground" strokeWidth={1.5} />
            </div>
            <p className="text-base font-bold text-foreground">Sin marcas vinculadas</p>
            <p className="text-sm text-foreground-2">Las marcas se vinculan desde la ficha del cliente</p>
          </div>
        ) : (
          data.marcas.map((marca) => (
            <div key={marca.id} className="rounded-[1.25rem] bg-subtle p-4">
              <div className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila">
                  <Tag className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="truncate font-display text-lg font-bold leading-tight text-foreground">
                    {marca.marca || <span className="italic text-muted-foreground">Sin nombre</span>}
                  </h4>
                  {marca.productos.length === 0 && (
                    <p className="text-sm font-semibold text-foreground-2">sin presentaciones</p>
                  )}
                </div>
                <Link
                  href={`/clientes/${marca.id}`}
                  aria-label={`Ver la ficha de ${marca.marca || "la marca"}`}
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-card text-foreground transition-colors hover:bg-lila-soft hover:text-lila focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowUpRight className="size-5" />
                </Link>
              </div>

              {/* Los tamaños alcanzan para saber qué le hacemos a esta marca. */}
              {(marca.rubro || marca.productos.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {marca.rubro && <Badge variant={rubroVariant(marca.rubro)}>{marca.rubro}</Badge>}
                  {marca.productos.map((prod) => (
                    <span
                      key={prod.id}
                      className="rounded-full bg-card px-3.5 py-1.5 text-sm font-semibold text-foreground"
                    >
                      {resumenPresentacion(prod)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  )
}

// ─── Borrar ───────────────────────────────────────────────────────────────────
/** Destino de las marcas: una razón social existente, o una nueva que el backend
 *  crea recién al confirmar (así no queda suelta si se cancela, y se queda con el
 *  N° y los datos de la que se borra). */
type DestinoMarcas =
  | { tipo: "existente"; id: number; razon_social: string; numero: number | null }
  | { tipo: "nueva"; razon_social: string }

/** Qué pasa con las marcas de la razón social que se borra. */
type OpcionMarcas = "desvincular" | "mover" | "borrar"

type Historial = { ordenes: number; remitos: number; facturas: number; presupuestos: number }

const cuenta = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`

/** Una opción grande y clara. Es un radio de verdad (oculto a la vista): las
 *  flechas cambian de opción y el grupo es una sola parada del tabulador. */
function OpcionCard({ nombre, activa, peligro = false, titulo, detalle, onElegir }: {
  nombre: string
  activa: boolean
  peligro?: boolean
  titulo: string
  detalle: React.ReactNode
  onElegir: () => void
}) {
  const borde = activa
    ? peligro ? "border-bad bg-bad-soft" : "border-lila bg-lila-soft"
    : "border-transparent bg-subtle hover:bg-subtle/70"
  return (
    <label
      // relative: el radio oculto queda dentro de la tarjeta y, al elegir con las
      // flechas, la tarjeta se desplaza a la vista.
      className={`relative flex w-full cursor-pointer items-start gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring ${borde}`}
    >
      <input type="radio" name={nombre} checked={activa} onChange={onElegir} className="sr-only" />
      <span aria-hidden className={`mt-1 grid size-[1.125rem] shrink-0 place-items-center rounded-full border-2 ${
        activa ? (peligro ? "border-bad" : "border-lila") : "border-muted-foreground/60"}`}>
        {activa && <span className={`size-2 rounded-full ${peligro ? "bg-bad" : "bg-lila"}`} />}
      </span>
      <span className="min-w-0">
        <span className={`block text-base font-bold ${peligro && activa ? "text-bad" : "text-foreground"}`}>{titulo}</span>
        <span className="mt-0.5 block text-sm leading-snug text-foreground-2">{detalle}</span>
      </span>
    </label>
  )
}

/** Si tiene marcas, alguien tiene que decidir qué pasa con ellas antes de borrarla:
 *  quedan sin razón social (lo más seguro, viene elegido), pasan a otra, o se borran. */
function BorrarRazonSocialDialog({ rs, onClose, onBorrada }: {
  rs: RazonSocialRow
  onClose: () => void
  onBorrada: () => void
}) {
  // Las marcas se consultan al abrir: el conteo de la fila puede estar viejo si
  // alguien sumó o movió una marca desde que se cargó la lista. Si la consulta
  // falla no se adivina: sin saber si tiene marcas no se puede borrar.
  const [marcas, setMarcas]         = useState<{ id: number; marca: string }[] | null>(null)
  const [historial, setHistorial]   = useState<Historial | null>(null)
  const [errorCarga, setErrorCarga] = useState(false)
  const [intento, setIntento]       = useState(0)
  const [opcion, setOpcion]         = useState<OpcionMarcas>("desvincular")
  const [destino, setDestino]       = useState<DestinoMarcas | null>(null)
  const [entiendo, setEntiendo]     = useState(false)

  useEffect(() => {
    api.razonessociales.get(rs.id)
      .then((d) => {
        setMarcas(d.marcas.map((m) => ({ id: m.id, marca: m.marca || "Sin nombre" })))
        setHistorial(d.historial ?? null)
        setErrorCarga(false)
      })
      .catch(() => setErrorCarga(true))
  }, [rs.id, intento])

  // Al recargar se desmonta todo el bloque de opciones: se suelta lo elegido para
  // que no quede un destino o un «Entiendo» que ya no se ven en pantalla.
  const recargar = () => {
    setMarcas(null); setErrorCarga(false); setDestino(null); setEntiendo(false)
    setIntento((n) => n + 1)
  }
  // Al salir de «pasar a otra» se suelta el destino: el buscador se desmonta y al
  // volver aparece vacío, así que no puede quedar elegida una que no se ve.
  const elegir = (o: OpcionMarcas) => {
    setOpcion(o)
    setEntiendo(false)
    if (o !== "mover") setDestino(null)
  }

  const cargando    = marcas === null && !errorCarga
  const cantidad    = marcas?.length ?? 0
  const tieneMarcas = cantidad > 0
  const plural      = cantidad !== 1
  const nombres     = (marcas ?? []).map((m) => m.marca)

  // El N° es de la razón social: las marcas toman el del destino, salvo que no
  // tenga (una nueva nunca tiene): ahí heredan el de la que se borra.
  const numeroFinal = !destino ? null
    : destino.tipo === "existente" ? (destino.numero ?? rs.numero)
    : rs.numero

  const confirmLabel = marcas === null ? "Borrar"
    : !tieneMarcas ? "Sí, borrar"
    : opcion === "mover" ? `Pasar ${plural ? "marcas" : "marca"} y borrar`
    : opcion === "borrar" ? "Borrar todo"
    : "Borrar razón social"

  const confirmDisabled = marcas === null || (tieneMarcas && (
    (opcion === "mover" && !destino) || (opcion === "borrar" && (!entiendo || !historial))))

  // Lo que el aviso mostró. El servidor sólo borra si sigue siendo exactamente eso:
  // si mientras tanto cambió una marca (por id) o se cargó una orden, lo rechaza.
  const confirmado = historial && marcas
    ? [
        marcas.map((m) => m.id).sort((a, b) => a - b).join("-"),
        historial.ordenes, historial.remitos, historial.facturas, historial.presupuestos,
      ].join(",")
    : undefined

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => { if (!o) onClose() }}
      onOpenAutoFocus={(e) => e.preventDefault()}
      title="¿Borrar esta razón social?"
      description={
        <>
          Vas a borrar <span className="font-semibold text-foreground">«{rs.razon_social}»</span>
          {rs.numero != null && <> (N° {rs.numero})</>}.
          {marcas?.length === 0 && <> No tiene marcas asociadas.</>}
          {" "}Deja de verse en el sistema, pero queda guardada.
        </>
      }
      confirmLabel={confirmLabel}
      cancelLabel="No, volver"
      confirmDisabled={confirmDisabled}
      onConfirm={async () => {
        try {
          const res = await api.razonessociales.delete(rs.id,
            !tieneMarcas ? undefined
            : opcion === "desvincular" ? { marcas: "desvincular" }
            : opcion === "borrar" ? { marcas: "borrar", confirmado }
            : destino?.tipo === "existente" ? { moverA: destino.id }
            : { nueva: destino?.razon_social })
          // El aviso cuenta lo que hizo el servidor, no lo que se vio al abrir.
          const n = res?.marcas ?? 0
          const marcasTxt = cuenta(n, "marca", "marcas")
          toast.success(
            n > 0 && res?.accion === "mover" && res.destino
              ? `«${rs.razon_social}» borrada · ${marcasTxt} ${n === 1 ? "pasó" : "pasaron"} a «${res.destino.razon_social}»`
            : n > 0 && res?.accion === "desvincular"
              ? `«${rs.razon_social}» borrada · ${marcasTxt} ${n === 1 ? "quedó" : "quedaron"} sin razón social`
            : n > 0 && res?.accion === "borrar"
              ? `«${rs.razon_social}» borrada junto con ${marcasTxt}`
            : `«${rs.razon_social}» borrada`)
          onBorrada()
        } catch (e) {
          // Si alguien le sumó marcas mientras tanto, el servidor lo rechaza:
          // se vuelven a traer para que aparezca qué hacer con ellas.
          recargar()
          throw e
        }
      }}
    >
      {cargando && (
        <div className="space-y-3 rounded-2xl bg-subtle px-4 py-4">
          <AvisoCargando>Revisando sus marcas…</AvisoCargando>
          <Skeleton className="h-4 w-4/5 rounded-full" />
          <Skeleton className="h-4 w-3/5 rounded-full" />
        </div>
      )}
      {errorCarga && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-bad-soft px-4 py-3">
          <p className="text-sm font-semibold text-foreground">No se pudieron revisar sus marcas.</p>
          <Button variant="outline" size="sm" onClick={recargar}>
            <RefreshCw />Reintentar
          </Button>
        </div>
      )}
      {tieneMarcas && (
        <div className="space-y-3">
          <div className="rounded-2xl bg-subtle px-4 py-3">
            <p className="text-sm font-bold text-foreground-2">
              Tiene {cuenta(cantidad, "marca", "marcas")}
            </p>
            {nombres.length > 0 && (
              <p className="mt-1 text-[0.9375rem] font-semibold text-foreground">{nombres.join(" · ")}</p>
            )}
          </div>

          <p className="text-[0.9375rem] font-semibold text-foreground">¿Qué hacemos con {plural ? "sus marcas" : "su marca"}?</p>
          <div role="radiogroup" aria-label="Qué hacer con las marcas" className="space-y-2">
            <OpcionCard
              nombre={`marcas-${rs.id}`}
              activa={opcion === "desvincular"}
              onElegir={() => elegir("desvincular")}
              titulo={plural ? "Dejarlas sin razón social" : "Dejarla sin razón social"}
              detalle={<>
                {plural ? "Siguen" : "Sigue"} igual{rs.numero != null && <>, con el N° {rs.numero}</>} y con sus datos.
                Después {plural ? "les" : "le"} podés asignar una desde la ficha del cliente.
              </>}
            />
            <OpcionCard
              nombre={`marcas-${rs.id}`}
              activa={opcion === "mover"}
              onElegir={() => elegir("mover")}
              titulo={plural ? "Pasarlas a otra razón social" : "Pasarla a otra razón social"}
              detalle={<>{plural ? "Toman" : "Toma"} el N° de la empresa que elijas.</>}
            />
            <OpcionCard
              nombre={`marcas-${rs.id}`}
              activa={opcion === "borrar"}
              peligro
              onElegir={() => elegir("borrar")}
              titulo={plural ? "Borrar las marcas también" : "Borrar la marca también"}
              detalle={<>Se {plural ? "borran" : "borra"} {plural ? "las marcas" : "la marca"} con su historial.</>}
            />
          </div>

          {opcion === "mover" && (
            <div>
              <RazonSocialSelector
                value=""
                excluirId={rs.id}
                listaEnLinea
                onChange={(id, razonSocial, _cuit, numero) =>
                  setDestino(id == null ? null : { tipo: "existente", id, razon_social: razonSocial, numero: numero ?? null })}
                onCrear={(nombre) => setDestino({ tipo: "nueva", razon_social: nombre })}
              />
              {/* El destino se nombra siempre: es lo que se confirma, y no puede
                  depender de lo que haya quedado escrito en el buscador. */}
              {destino && (
                <p className="mt-2 text-[0.875rem] leading-relaxed text-muted-foreground">
                  {plural ? "Pasan" : "Pasa"} a{" "}
                  <span className="font-bold text-foreground">«{destino.razon_social}»</span>
                  {destino.tipo === "nueva" && <> (se crea al confirmar)</>}
                  {numeroFinal != null && (
                    <> con el <span className="font-bold text-foreground">N° {numeroFinal}</span></>
                  )}
                  {numeroFinal != null && (destino.tipo === "nueva" || destino.numero == null) && (
                    <>, el de «{rs.razon_social}»</>
                  )}
                  .{" "}
                  {destino.tipo === "nueva"
                    ? <>Se lleva también el CUIT, la dirección y el teléfono de «{rs.razon_social}».</>
                    : <>Si a «{destino.razon_social}» le falta el CUIT, la dirección o el teléfono, los toma de «{rs.razon_social}».</>}
                </p>
              )}
            </div>
          )}

          {opcion === "borrar" && (
            <div className="space-y-2 rounded-2xl bg-bad-soft px-4 py-3">
              <p className="text-[0.875rem] font-bold text-foreground">Esto deja de verse en el sistema:</p>
              <ul className="list-disc space-y-0.5 pl-5 text-[0.875rem] text-foreground">
                <li>{cuenta(cantidad, "marca", "marcas")}, con sus presentaciones</li>
                {historial && historial.ordenes > 0 && <li>{cuenta(historial.ordenes, "orden de trabajo", "órdenes de trabajo")}</li>}
                {historial && historial.remitos > 0 && <li>{cuenta(historial.remitos, "remito", "remitos")}</li>}
                {historial && historial.presupuestos > 0 && <li>{cuenta(historial.presupuestos, "presupuesto", "presupuestos")}</li>}
              </ul>
              {historial && historial.facturas > 0 && (
                <p className="text-[0.875rem] text-foreground">
                  {historial.facturas === 1
                    ? "La factura no se borra: sigue diciendo de quién era."
                    : `Las ${historial.facturas} facturas no se borran: siguen diciendo de quién eran.`}
                </p>
              )}
              <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-[0.875rem] font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={entiendo}
                  onChange={(e) => setEntiendo(e.target.checked)}
                  className="size-5 accent-bad"
                />
                Entiendo que se borra todo esto
              </label>
            </div>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function RazonesSocialesPage() {
  const [rows, setRows]           = useState<RazonSocialRow[]>([])
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState("")
  const [search, setSearch]       = useState("")
  const [page, setPage]           = useState(1)
  const [total, setTotal]         = useState(0)
  const [viewRS, setViewRS]       = useState<RazonSocialRow | null>(null)
  const [nuevoOpen, setNuevoOpen] = useState(false)
  const [editRS, setEditRS]       = useState<RazonSocialRow | null>(null)
  // Alta de cliente con la razón social ya elegida, desde su propia ficha.
  const [marcaPara, setMarcaPara]  = useState<RazonSocialRow | null>(null)
  // Sube al agregar una marca: obliga al panel de detalle a volver a pedir las suyas.
  const [panelV, setPanelV]        = useState(0)
  const [borrarRS, setBorrarRS]    = useState<RazonSocialRow | null>(null)
  const [filtros, setFiltros]      = useState<Filtros>(FILTROS_VACIOS)

  useEffect(() => {
    api.dashboard.filtros().then(setFiltros).catch(() => {})
  }, [])
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchRows = useCallback(async (q: string, p: number) => {
    setLoading(true); setError("")
    try {
      const res = await api.razonessociales.list({ search: q || undefined, page: p, per_page: PER_PAGE })
      setRows(res.data as RazonSocialRow[])
      setTotal(res.total)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchRows(search, page) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearch = (v: string) => {
    setSearch(v)
    setPage(1)
    if (debounce.current) clearTimeout(debounce.current)
    debounce.current = setTimeout(() => fetchRows(v, 1), 350)
  }

  const goToPage = (p: number) => {
    setPage(p)
    fetchRows(search, p)
  }

  const retry = () => fetchRows(search, page)

  const handleCreated = () => {
    setNuevoOpen(false)
    fetchRows(search, 1)
    setPage(1)
  }

  const handleUpdated = (rs: RazonSocialRow) => {
    setRows((prev) => prev.map((r) => (r.id === rs.id ? rs : r)))
    setEditRS(null)
    if (viewRS?.id === rs.id) setViewRS(rs)
  }

  /** En el alta dijo que la empresa que quería crear es una que ya está cargada:
   *  se cierra el alta y se le abre esa, así no tiene que ir a buscarla a mano
   *  (que es justo lo que no encontraba, y por eso estaba creando otra). */
  const abrirExistente = async (s: RazonSocialSimilar) => {
    setNuevoOpen(false)
    const enLaTabla = rows.find((r) => r.id === s.id)
    if (enLaTabla) { setViewRS(enLaTabla); return }
    try {
      const detalle = await api.razonessociales.get(s.id)
      setViewRS(detalle as RazonSocialDetalle)
    } catch {
      // Sin la ficha no hay qué abrir: al menos se deja la tabla filtrada por su
      // nombre, que es donde tiene que seguir.
      toast.info(`«${s.razon_social}»${s.numero != null ? ` (N° ${s.numero})` : ""} ya está cargada. La buscamos en la lista.`)
      handleSearch(s.razon_social)
    }
  }

  const columns: ColumnDef<RazonSocialRow>[] = [
    {
      key: "numero", movil: "aparte",
      header: "N°",
      cellClassName: "whitespace-nowrap font-mono text-[0.9375rem] text-foreground-2",
      cell: (rs) => rs.numero ?? <span className="text-muted-foreground">—</span>,
    },
    {
      key: "razon_social", movil: "titulo",
      header: "Razón Social",
      cell: (rs) => (
        <span className="text-base font-semibold text-foreground">{rs.razon_social}</span>
      ),
    },
    {
      key: "cuit", movil: "sub",
      header: "CUIT",
      cellClassName: "font-mono text-[0.9375rem] text-lila",
      cell: (rs) => rs.cuit || <span className="text-muted-foreground">—</span>,
    },
    {
      key: "marcas",
      header: "Marcas",
      cell: (rs) => (
        <Badge variant={rs.cantidad_marcas > 0 ? "info" : "neutral"}>{rs.cantidad_marcas}</Badge>
      ),
    },
    {
      key: "acciones", movil: "acciones",
      header: "Acciones",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (rs) => (
        <div className="flex items-center justify-end gap-2 md:flex-wrap md:gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="outline" size="sm" className="shadow-none max-md:h-11 max-md:flex-1" onClick={() => setViewRS(rs)}>
            Ver marcas
          </Button>
          <Button variant="outline" size="sm" className="shadow-none max-md:h-11 max-md:flex-1" onClick={() => setEditRS(rs)}>
            Editar
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            className="text-bad shadow-none max-md:size-11"
            onClick={() => setBorrarRS(rs)}
            title="Borrar razón social"
            aria-label="Borrar razón social"
          >
            <Trash2 />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <PageContainer>

      {/* Header */}
      <PageHeader
        title="Razones Sociales"
        subtitle={`${total.toLocaleString("es-AR")} entidades legales`}
        cargando={loading && total === 0}
        actions={
          <Button onClick={() => setNuevoOpen(true)}>
            <Plus />Nueva razón social
          </Button>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_min(26.25rem,32%)]">
        {/* ── Buscador + lista (en celular se esconden mientras se ve el detalle) ── */}
        <div className={`flex min-w-0 flex-col gap-5 ${viewRS ? "max-lg:hidden" : ""}`}>
          {/* Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-foreground-2" />
            <Input
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Buscar por nombre, CUIT o número…"
              aria-label="Buscar razón social"
              className="h-[3.25rem] rounded-full border-0 bg-card pl-12 shadow-card"
            />
          </div>

          {/* Tabla / Error */}
          {error ? (
            <EmptyState
              icon={<AlertCircle className="w-8 h-8" strokeWidth={1.5} />}
              title="No se pudieron cargar las razones sociales"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={retry}>
                  <RefreshCw />
                  Reintentar
                </Button>
              }
            />
          ) : (
            <DataTable
              columns={columns}
              data={rows}
              loading={loading}
              skeletonRows={PER_PAGE}
              keyExtractor={(r) => r.id}
              onRowClick={(r) => setViewRS(r)}
              emptyIcon={<Building2 className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />}
              emptyTitle={search ? "Sin resultados para esa búsqueda" : "Sin razones sociales registradas"}
              emptyDescription={search ? "Probá con otro nombre, CUIT o número." : "Todavía no se registraron razones sociales."}
            >
              {!loading && (
                <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={goToPage} />
              )}
            </DataTable>
          )}
        </div>

        {/* ── Columna lateral: detalle de la razón social elegida ── */}
        {viewRS ? (
          <DetalleMarcasPanel
            key={`${viewRS.id}-${panelV}`}
            rs={viewRS}
            onClose={() => setViewRS(null)}
            onEdit={() => setEditRS(viewRS)}
            onAgregarMarca={() => setMarcaPara(viewRS)}
          />
        ) : (
          <section className="hidden rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:block">
            <p className="text-[0.9375rem] font-semibold text-foreground-2">Entidad legal</p>
            <p className="mt-1 text-base text-foreground-2">
              Elegí una razón social de la lista para ver sus marcas vinculadas.
            </p>
          </section>
        )}
      </div>

      {/* Borrar: se confirma nombrando la razón social */}
      {borrarRS && (
        <BorrarRazonSocialDialog
          rs={borrarRS}
          onClose={() => setBorrarRS(null)}
          onBorrada={() => {
            // Si era la única fila de la última página, se vuelve a la anterior:
            // si no, quedaba «Página 3 de 2» con la tabla vacía.
            const destinoPagina = rows.length === 1 && page > 1 ? page - 1 : page
            setPage(destinoPagina)
            fetchRows(search, destinoPagina)
          }}
        />
      )}

      {/* Alta de marca con la razón social preseleccionada */}
      {marcaPara && (
        <ClienteNuevoDialog
          open
          filtros={filtros}
          razonSocialInicial={{
            id: marcaPara.id,
            razon_social: marcaPara.razon_social,
            cuit: marcaPara.cuit,
            numero: marcaPara.numero,
          }}
          onClose={() => setMarcaPara(null)}
          onCreated={() => {
            toast.success(`Marca agregada a ${marcaPara.razon_social}`)
            setMarcaPara(null)
            setPanelV((n) => n + 1)
            fetchRows(search, page)   // el contador de marcas quedó viejo
          }}
        />
      )}

      {/* Create / Edit dialog */}
      <RSDialog
        open={nuevoOpen}
        onClose={() => setNuevoOpen(false)}
        onSaved={handleCreated}
        onElegirExistente={abrirExistente}
      />
      {editRS && (
        <RSDialog
          open
          rs={editRS}
          onClose={() => setEditRS(null)}
          onSaved={handleUpdated}
        />
      )}
    </PageContainer>
  )
}

// ─── Create / Edit dialog ─────────────────────────────────────────────────────
function RSDialog({
  open, rs, onClose, onSaved, onElegirExistente,
}: {
  open: boolean
  rs?: RazonSocialRow
  onClose: () => void
  onSaved: (rs: RazonSocialRow) => void
  /** Sólo en el alta: el usuario dijo que la empresa que quería crear ya estaba
   *  cargada. La pantalla cierra el alta y le abre esa. */
  onElegirExistente?: (rs: RazonSocialSimilar) => void
}) {
  const isEdit = !!rs
  const desde = (r?: RazonSocialRow) => ({
    razon_social: r?.razon_social ?? "", cuit: r?.cuit ?? "",
    numero: r?.numero != null ? String(r.numero) : "",
    domicilio: r?.domicilio ?? "", localidad: r?.localidad ?? "", provincia: r?.provincia ?? "", pais: r?.pais ?? "", telefono: r?.telefono ?? "", transporte: r?.transporte ?? "", transporte_domicilio: r?.transporte_domicilio ?? "", transporte_localidad: r?.transporte_localidad ?? "",
  })
  const [form, setForm] = useState(desde(rs))
  const [saving, setSaving] = useState(false)
  const [consultando, setConsultando] = useState(false)
  const [error, setError] = useState("")
  // Las que pueden ser la misma empresa, preguntadas al tocar «Crear». Van con el
  // nombre que se preguntó: si lo cambia, dejan de tener que ver.
  const [similares, setSimilares] = useState<{ de: string; cuit: string; items: RazonSocialSimilar[] } | null>(null)

  useEffect(() => {
    setForm(desde(rs))
    setError("")
    setSimilares(null)
  }, [rs?.id, open])

  // La pregunta sale arriba del formulario y «Crear» está al pie: en el celular
  // quedaba fuera de la vista y parecía que el botón no hacía nada.
  const preguntaRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (similares) preguntaRef.current?.scrollIntoView({ block: "center" })
  }, [similares])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const nombre = form.razon_social.trim()
  // Lo preguntado sigue en pie mientras no cambie el nombre escrito.
  const solo = (t: string) => t.replace(/\D/g, "")
  const pregunta = similares && claveNombre(similares.de) === claveNombre(nombre)
    && solo(similares.cuit) === solo(form.cuit) ? similares : null
  // Alguna de las preguntadas tiene el mismo CUIT: es la misma empresa legal.
  const mismoCuit = !!pregunta?.items.some((s) => s.coincide_cuit)
  // Con el MISMO nombre exacto el servidor no crea otra ni confirmando: nadie
  // podría distinguirlas en la lista. Ahí no se ofrece «crearla igual».
  const yaExisteIgual = !!pregunta?.items.some((s) => claveNombre(s.razon_social) === claveNombre(nombre))
  const ocupado = saving || consultando

  /** Las que pueden ser la misma empresa. `null` = no se pudo preguntar; ahí se
   *  crea igual, que trabar el alta por no poder preguntar es peor que un
   *  duplicado, que al menos después se arregla. */
  const pedirSimilares = async (n: string, cuit: string): Promise<RazonSocialSimilar[] | null> => {
    setConsultando(true)
    try {
      return await api.razonessociales.similares(n, cuit)
    } catch {
      return null
    } finally {
      setConsultando(false)
    }
  }

  const guardar = async (crearIgual: boolean) => {
    setSaving(true); setError("")
    try {
      // numero vacío = "sin número" (null), no "no lo toques": la pantalla
      // muestra el valor actual, así que lo que se ve es lo que se guarda.
      const numero = form.numero.trim() ? Number(form.numero) : null
      const body = {
        razon_social: nombre,
        cuit: form.cuit.trim() || undefined,
        numero,
        domicilio: form.domicilio.trim() || null, localidad: form.localidad.trim() || null, provincia: form.provincia.trim() || null, pais: form.pais.trim() || null, telefono: form.telefono.trim() || null, transporte: form.transporte.trim() || null, transporte_domicilio: form.transporte_domicilio.trim() || null, transporte_localidad: form.transporte_localidad.trim() || null,
      }
      const saved = isEdit
        ? await api.razonessociales.update(rs!.id, body)
        : await api.razonessociales.create({ ...body, ...(crearIgual ? { crear_igual: true } : {}) })
      toast.success(isEdit ? "Razón social actualizada" : "Razón social creada")
      setSimilares(null)
      onSaved(saved as RazonSocialRow)
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : "No se pudo guardar la razón social"
      // 409 del alta: el servidor dice que ya hay una que puede ser la misma
      // empresa. Puede pasar aunque se haya preguntado (alguien la cargó en el
      // medio, o la consulta falló): se pregunta acá en vez de dejar un error que
      // pide confirmar algo que la pantalla no tendría dónde confirmar.
      if (!isEdit && !crearIgual && err instanceof ApiError && err.status === 409) {
        const parecidas = await pedirSimilares(nombre, form.cuit)
        // Si entre ellas está la del nombre exacto, no hay nada que confirmar:
        // vale el aviso del servidor, que dice que la elija de la lista.
        const hayIgual = (parecidas ?? []).some((s) => claveNombre(s.razon_social) === claveNombre(nombre))
        if (parecidas?.length && !hayIgual) {
          setSimilares({ de: nombre, cuit: form.cuit, items: parecidas })
          setError("")
          return
        }
      }
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre) { setError("La razón social es requerida"); return }
    if (ocupado || pregunta) return
    // En el alta se pregunta ANTES de crear: el buscador de arriba filtra por
    // texto, así que escribiendo «Aguas del Sur SRL» la «Aguas del Sur SA» que ya
    // está no aparece y el único camino visible es crear otra. Por ahí entraron
    // los duplicados de producción.
    if (!isEdit) {
      const parecidas = await pedirSimilares(nombre, form.cuit)
      if (parecidas?.length) {
        setSimilares({ de: nombre, cuit: form.cuit, items: parecidas })
        setError("")
        return
      }
    }
    await guardar(false)
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !ocupado) onClose() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila"><Building2 className="size-5" /></span>
            {isEdit ? "Editar razón social" : "Nueva razón social"}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? `Editando: ${rs!.razon_social}` : "Completá los datos de la entidad legal."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">{error}</div>
          )}

          {/* Antes de crear: lo que ya está cargado y puede ser la misma empresa.
              Es la misma pregunta que hace el buscador de razón social; sin ella
              esta pantalla chocaba contra el 409 del servidor sin forma de
              contestarlo, y «Aguas del Sur SRL» no se podía dar de alta. */}
          {pregunta && (
            <div ref={preguntaRef} className="space-y-2.5 rounded-2xl bg-warn-soft px-4 py-3.5">
              <p className="text-base font-bold text-foreground">¿Es alguna de estas?</p>
              <p className="text-sm leading-snug text-foreground-2">
                {mismoCuit
                  ? "Ya hay una razón social cargada con ese mismo CUIT: es casi seguro la misma empresa."
                  : pregunta.items.length === 1
                    ? "Ya hay una razón social cargada que puede ser la misma empresa."
                    : "Ya hay razones sociales cargadas que pueden ser la misma empresa."}
                {" "}Si es esa, elegila y te abrimos su ficha.
              </p>
              <div className="space-y-1.5">
                {pregunta.items.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onElegirExistente?.(s)}
                    disabled={ocupado}
                    className="flex w-full flex-col gap-0.5 rounded-2xl bg-card px-4 py-3 text-left transition-colors hover:ring-2 hover:ring-lila disabled:opacity-50"
                  >
                    <span className="text-[0.9375rem] font-semibold text-foreground">{s.razon_social}</span>
                    <span className="text-sm text-foreground-2">
                      {s.numero != null ? `N° ${s.numero}` : "Sin N°"}
                      {" · "}
                      {s.cantidad_marcas === 1 ? "1 marca" : `${s.cantidad_marcas} marcas`}
                      {s.cuit ? ` · ${s.cuit}` : ""}
                    </span>
                  </button>
                ))}
              </div>
              {yaExisteIgual ? (
                <p className="text-[0.875rem] font-semibold leading-snug text-foreground">
                  Con ese mismo nombre no se puede crear otra: nadie podría distinguirlas en la lista.
                  Elegila de arriba, o cambiale el nombre.
                </p>
              ) : (
                <Button
                  type="button"
                  variant="soft"
                  onClick={() => guardar(true)}
                  disabled={ocupado}
                  className="h-auto min-h-11 w-full whitespace-normal py-2.5"
                >
                  {saving ? <Loader2 className="animate-spin" /> : <Plus />}
                  No, es otra empresa: crearla igual
                </Button>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-foreground">
              Razón Social <span className="text-bad">*</span>
            </label>
            <Input autoFocus value={form.razon_social} onChange={set("razon_social")} placeholder="Aguas del Sur SA" />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-foreground">N° de Cliente</label>
            <Input value={form.numero} onChange={set("numero")} inputMode="numeric" placeholder="226"
              className="font-mono tabular-nums" />
            <p className="text-sm leading-snug text-foreground-2">
              Lo comparten todas las marcas de esta razón social y es el número con el que se las busca.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-foreground">CUIT</label>
            <Input value={form.cuit} onChange={set("cuit")} placeholder="30-12345678-9"
              className="font-mono" />
            {/* En el alta se pregunta al tocar «Crear»; al editar, se avisa acá. */}
            {isEdit && <AvisoCuit cuit={form.cuit} propiaId={rs!.id} />}
          </div>

          {/* Datos de la empresa: los heredan todas sus marcas, salvo las que
              tengan el suyo propio cargado. */}
          <div className="space-y-3 rounded-2xl bg-subtle p-4">
            <p className="text-base font-bold text-foreground">
              Datos de la empresa
              <span className="ml-1.5 text-sm font-medium text-foreground-2">
                · los heredan sus marcas
              </span>
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <CampoRS label="Domicilio" value={form.domicilio} onChange={set("domicilio")} full />
              <CampoRS label="Localidad" value={form.localidad} onChange={set("localidad")} />
              <CampoRS label="Provincia" value={form.provincia} onChange={set("provincia")} />
              <CampoRS label="País" value={form.pais} onChange={set("pais")} />
              <CampoRS label="Teléfono" value={form.telefono} onChange={set("telefono")} />
              <CampoRS label="Transporte" value={form.transporte} onChange={set("transporte")} full />
              <CampoRS label="Dom. transporte" value={form.transporte_domicilio} onChange={set("transporte_domicilio")} />
              <CampoRS label="Loc. transporte" value={form.transporte_localidad} onChange={set("transporte_localidad")} />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={ocupado}>Cancelar</Button>
            {/* Con la pregunta en pantalla se contesta ahí: este botón volvería a
                preguntar lo mismo. Cambiar el nombre la saca y lo reactiva. */}
            <Button type="submit" disabled={ocupado || !nombre || !!pregunta}>
              {ocupado && <Loader2 className="animate-spin" />}
              {consultando ? "Revisando…" : isEdit ? "Guardar cambios" : "Crear"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
