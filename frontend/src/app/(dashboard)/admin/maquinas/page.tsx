"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from "@/components/ui/dialog"
import { PageHeader } from "@/components/ui/page-header"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { EmptyState } from "@/components/ui/empty-state"
import { Cog, Plus, Pencil, Trash2, Loader2, AlertTriangle, Droplet, Layers, Scissors, type LucideIcon } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { ParametrosProduccion } from "./_components/parametros-produccion"

type TipoMaquina = "impresion" | "extrusion" | "troquelado"

interface MaquinaRow {
  id: number
  nombre: string
  tipo: string
  activa: boolean
  /** Espacios de color de la hoja de papel de esta impresora. */
  ficha_colores: number | null
  /** Cuál de las dos hojas de papel imprime. `null` = la de film. */
  ficha_tipo: FichaTipo
}

type FichaTipo = "film" | "autoadhesiva" | null

const TIPOS: { value: TipoMaquina; label: string }[] = [
  { value: "impresion", label: "Impresión" },
  { value: "extrusion", label: "Extrusión" },
  { value: "troquelado", label: "Troquelado" },
]

/**
 * Las dos hojas de papel.
 *
 * NO es «cuántos colores»: es QUÉ HOJA, porque el proceso no es el mismo.
 * Venus y ReinaFlex extruden el film acá adentro, así que su hoja arranca por
 * EXTRUSIÓN. La autoadhesiva compra el material en bobina —OPP blanco, papel—
 * y no tiene nada que extrudar: su hoja arranca por MATERIAL, suma barniz y
 * laminación, y termina pidiendo el troquel en alto×largo y hacia dónde se
 * bobina.
 */
const HOJAS: { value: Exclude<FichaTipo, null>; label: string; ayuda: string }[] = [
  { value: "film", label: "Film (extrusión)",
    ayuda: "Arranca por extrusión: ancho, color, espesor y kilos por bobina. Es la de Venus y ReinaFlex." },
  { value: "autoadhesiva", label: "Autoadhesiva",
    ayuda: "Arranca por material comprado (OPP, papel). Suma barniz y laminación, y el troquel va en alto × largo." },
]

const ICONO_TIPO: Record<string, LucideIcon> = {
  impresion: Droplet,
  extrusion: Layers,
  troquelado: Scissors,
}

/** Etiqueta de campo de los diálogos: 14px+ y en negrita para lectura cómoda. */
const LABEL_CLASS = "mb-1.5 block text-sm font-bold text-foreground"

function labelTipo(t: string) {
  return TIPOS.find((x) => x.value === t)?.label ?? t
}

// ─── Crear / Editar: panel lateral ────────────────────────────────────────────
function MaquinaFormPanel({
  maquina,
  onClose,
  onSaved,
}: {
  maquina: MaquinaRow | null
  onClose: () => void
  onSaved: () => void
}) {
  const isEdit = !!maquina
  const [nombre, setNombre] = useState(maquina?.nombre ?? "")
  const [tipo, setTipo] = useState<TipoMaquina>((maquina?.tipo as TipoMaquina) || "impresion")
  const [activa, setActiva] = useState(maquina?.activa ?? true)
  /* Texto y no number: vacío tiene que poder distinguirse de 0, y un `number`
     controlado convierte "" en NaN apenas se borra el último dígito. */
  const [colores, setColores] = useState(
    maquina?.ficha_colores != null ? String(maquina.ficha_colores) : "",
  )
  /* `null` en la base significa «la de film», que es la que el sistema venía
     imprimiendo para todas. Acá se muestra elegida para que el que edita VEA
     cuál le va a salir, en vez de un desplegable en blanco que no dice nada. */
  const [hoja, setHoja] = useState<Exclude<FichaTipo, null>>(
    maquina?.ficha_tipo ?? "film",
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const panelRef = useRef<HTMLElement>(null)

  // En celular el panel queda debajo de la lista: se lo trae a la vista.
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) return
    panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = nombre.trim()
    if (!n) return
    setLoading(true)
    setError("")
    try {
      /* LA HOJA Y LOS COLORES SÓLO VIAJAN SI LA MÁQUINA ES UNA IMPRESORA, y
         cuando no lo es la clave NO SE MANDA — que no es lo mismo que mandarla
         en null.

         Antes se mandaban en null, y eso BORRABA el dato sin avisar: bastaba
         que el select «Tipo» se moviera sin querer —una flecha del teclado con
         el foco puesto, la rueda del mouse— para que «Impresora Autoadhesiva»
         perdiera su hoja al guardar. El formulario no decía que había una hoja
         cargada, la fila dejaba de mostrarla, y al volver a poner Impresión el
         desplegable aparecía en «film». La autoadhesiva volvía a imprimir la
         hoja de film, con la sección de extrusión que esa máquina no hace, y
         no se autocuraba: la migración que siembra el valor ya está anotada y
         no vuelve a correr.

         El PUT usa `exclude_unset`, así que omitir la clave significa «no
         toques eso». Cambiar el tipo deja de ser una forma de perder datos. */
      const hojaYColores =
        tipo === "impresion"
          ? {
              ficha_colores: colores.trim() !== "" ? Number(colores) : null,
              ficha_tipo: hoja as FichaTipo,
            }
          : {}
      if (isEdit) {
        await api.admin.maquinas.update(maquina.id, {
          nombre: n, tipo, activa, ...hojaYColores,
        })
      } else {
        await api.admin.maquinas.create({ nombre: n, tipo, ...hojaYColores })
      }
      toast.success(isEdit ? "Máquina actualizada" : "Máquina creada")
      onSaved()
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al guardar"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section ref={panelRef} aria-label={isEdit ? "Editar máquina" : "Nueva máquina"} className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:sticky lg:top-6">
      <h2 className="font-display text-[1.375rem] font-bold text-foreground">{isEdit ? "Editar máquina" : "Nueva máquina"}</h2>
      <p className="mt-1 text-base text-foreground-2">
        {isEdit
          ? "Las máquinas de tipo Impresión aparecen al asignar productos de clientes."
          : "Las de tipo Impresión se usan en la pestaña Productos del cliente."}
      </p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className={LABEL_CLASS}>Nombre</label>
            <Input autoFocus placeholder="Ej. Flexo 6 colores" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div>
            <label className={LABEL_CLASS}>Tipo</label>
            <Select aria-label="Tipo de máquina" value={tipo} onChange={(e) => setTipo(e.target.value as TipoMaquina)}>
              {TIPOS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </Select>
          </div>
          {/* CUÁL de las dos hojas imprime. Va ANTES que los colores a
              propósito: es la pregunta grande —qué estructura tiene la ficha—
              y la de los colores es un detalle adentro de esa estructura. */}
          {tipo === "impresion" && (
            <div>
              <span id="hoja-label" className={LABEL_CLASS}>
                Hoja de la orden de trabajo
              </span>
              <div role="radiogroup" aria-labelledby="hoja-label" className="space-y-2">
                {HOJAS.map((h) => {
                  const activa = hoja === h.value
                  return (
                    <label
                      key={h.value}
                      className={`relative flex cursor-pointer items-start gap-3 rounded-2xl border-2 px-4 py-3 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring ${
                        activa ? "border-lila bg-subtle" : "border-transparent bg-subtle/60 hover:bg-subtle"
                      }`}
                    >
                      <input
                        type="radio"
                        name="hoja-ot"
                        checked={activa}
                        onChange={() => setHoja(h.value)}
                        className="sr-only"
                      />
                      <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 ${activa ? "border-lila" : "border-muted-foreground/60"}`}>
                        {activa && <span className="size-2.5 rounded-full bg-lila" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-base font-bold text-foreground">{h.label}</span>
                        <span className="mt-0.5 block text-sm leading-snug text-foreground-2">{h.ayuda}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
          {/* La hoja de papel. Sólo tiene sentido en una impresora: la orden de
              trabajo de ReinaFlex trae ocho espacios de color y la de las otras
              no son iguales, así que el número vive acá —lo carga la empresa— y
              la ficha impresa lo lee. Vacío = la ficha usa su valor por defecto. */}
          {tipo === "impresion" && (
            <div>
              <label className={LABEL_CLASS}>
                Colores de la hoja
              </label>
              <Input
                type="number" min={1} max={12} placeholder="Ej. 8"
                value={colores}
                onChange={(e) => setColores(e.target.value)}
              />
              <p className="mt-1.5 text-sm text-foreground-2">
                Cuántos espacios de color trae la orden de trabajo impresa de esta
                máquina. Si se deja vacío, la ficha usa 6.
              </p>
            </div>
          )}
          {isEdit && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base font-bold text-foreground">
              <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} className="size-5 accent-primary" />
              Activa
            </label>
          )}
          {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2.5 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
            <Button type="submit" disabled={loading || !nombre.trim()}>
              {loading && <Loader2 className="animate-spin" />}
              {isEdit ? "Guardar" : "Crear"}
            </Button>
          </div>
        </form>
    </section>
  )
}

// ─── Sacar del catálogo: el cartel ────────────────────────────────────────────
/**
 * EL CARTEL QUE NO ESTABA. Antes acá había un `ConfirmDialog` que decía «se
 * eliminará» y avisaba de una sola consecuencia: que los productos quedaban sin
 * impresora. Callaba la grave — `plan_produccion.maquina_id` es `ON DELETE
 * CASCADE`, así que borrar la máquina BORRABA los pases de producción, que son
 * el registro de por qué máquina pasó cada orden.
 *
 * Pasó en producción y no hay backup. Ahora el diálogo pregunta primero qué se
 * lleva puesto, lo dice con números, y obliga a decir a dónde pasan los
 * productos antes de dejar seguir.
 */
function EliminarMaquinaDialog({
  maquina,
  onClose,
  onDeleted,
}: {
  maquina: MaquinaRow
  onClose: () => void
  onDeleted: () => void
}) {
  const [uso, setUso] = useState<{
    productos: number
    pases: number
    destinos: { id: number; nombre: string }[]
  } | null>(null)
  const [destino, setDestino] = useState("")
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let vigente = true
    api.admin.maquinas
      .uso(maquina.id)
      .then((u) => { if (vigente) { setUso(u); setCargando(false) } })
      .catch((e) => {
        if (!vigente) return
        setError(e instanceof Error ? e.message : "No se pudo averiguar quién la usa")
        setCargando(false)
      })
    return () => { vigente = false }
  }, [maquina.id])

  const hayProductos = (uso?.productos ?? 0) > 0
  const hayPases     = (uso?.pases ?? 0) > 0
  // Con pases NO se borra: se da de baja. El botón tiene que decir lo que hace.
  const etiqueta     = hayPases ? "Dar de baja" : "Eliminar"
  const sinDestino   = hayProductos && !destino

  const confirmar = async () => {
    if (guardando || sinDestino) return
    setGuardando(true); setError("")
    try {
      const r = await api.admin.maquinas.delete(maquina.id, destino ? Number(destino) : null)
      toast.success(
        r.dada_de_baja
          ? `${maquina.nombre} quedó dada de baja (tiene ${r.pases} pases de producción)`
          : `${maquina.nombre} eliminada`,
      )
      onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo sacar del catálogo")
      setGuardando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !guardando) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sacar {maquina.nombre} del catálogo</DialogTitle>
          <DialogDescription>
            {cargando ? "Viendo quién la usa…" : "Esto es lo que se lleva puesto."}
          </DialogDescription>
        </DialogHeader>

        {cargando ? (
          <div className="flex flex-col gap-4 py-1">
            <div className="space-y-3 rounded-2xl bg-subtle p-4">
              <Skeleton className="h-4 w-3/5 rounded-full" />
              <Skeleton className="h-3.5 w-full rounded-full" />
              <Skeleton className="h-3.5 w-4/5 rounded-full" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 py-1">
            {/* Lo que NO se puede reasignar, y por qué. Va primero: es lo que
                de verdad se pierde si alguien insiste en borrar. */}
            {hayPases && (
              <div className="flex gap-3 rounded-2xl bg-warn-soft p-4">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" strokeWidth={2.2} />
                <div className="text-sm">
                  <p className="font-bold text-foreground">
                    Esta máquina NO se puede eliminar.
                  </p>
                  <p className="mt-1 text-foreground-2">
                    Tiene <span className="font-bold text-foreground">{uso?.pases} pase(s) de producción</span>:
                    órdenes que ya pasaron por ella. Borrarla los borraría, y ése es el
                    registro de por dónde pasó cada pedido. Se va a <span className="font-bold text-foreground">dar de baja</span>:
                    deja de aparecer para elegir y el historial queda intacto.
                  </p>
                </div>
              </div>
            )}

            {hayProductos ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-foreground-2">
                  <span className="font-bold text-foreground">{uso?.productos} producto(s)</span> se
                  imprimen en {maquina.nombre}. No quedan sin impresora: decí a cuál pasan.
                </p>
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
                  Pasan a
                  <Select value={destino} onChange={(e) => setDestino(e.target.value)}>
                    <option value="">Elegí una máquina…</option>
                    {uso?.destinos.map((d) => (
                      <option key={d.id} value={d.id}>{d.nombre}</option>
                    ))}
                  </Select>
                </label>
                {uso?.destinos.length === 0 && (
                  <p className="text-sm font-semibold text-warn">
                    No hay otra máquina activa del mismo tipo para pasarlos. Creá una primero.
                  </p>
                )}
              </div>
            ) : (
              !hayPases && (
                <p className="text-sm text-foreground-2">
                  No la usa ningún producto ni tiene pases de producción. Se elimina y listo.
                </p>
              )
            )}

            {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant={hayPases ? "default" : "destructive"}
            onClick={confirmar}
            disabled={cargando || guardando || sinDestino}
          >
            {guardando && <Loader2 className="animate-spin" />}
            {etiqueta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function AdminMaquinasPage() {
  const [maquinas, setMaquinas] = useState<MaquinaRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [filtroTipo, setFiltroTipo] = useState<"" | TipoMaquina>("")
  const [formMaquina, setFormMaquina] = useState<MaquinaRow | null | undefined>(undefined)
  const [deleteMaquina, setDeleteMaquina] = useState<MaquinaRow | null>(null)

  const fetchMaquinas = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const data = await api.admin.maquinas.list(filtroTipo || undefined)
      setMaquinas(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar máquinas")
    } finally {
      setLoading(false)
    }
  }, [filtroTipo])

  useEffect(() => { fetchMaquinas() }, [fetchMaquinas])

  const columns: ColumnDef<MaquinaRow>[] = [
    {
      key: "nombre", movil: "titulo",
      header: "Nombre",
      cell: (r) => {
        const Icono = ICONO_TIPO[r.tipo] ?? Cog
        return (
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila">
              <Icono className="size-5" />
            </span>
            <span className="text-base font-semibold text-foreground">{r.nombre}</span>
          </div>
        )
      },
    },
    {
      key: "tipo", movil: "sub",
      header: "Tipo",
      /* En las impresoras se dice también QUÉ HOJA sale, porque es el dato que
         alguien viene a verificar acá: la ficha impresa cambia de estructura
         según esto y, sin verlo en la lista, hay que abrir cada máquina de a
         una para saber cuál quedó con cuál. */
      cell: (r) => (
        <span className="text-[0.9375rem] font-semibold text-foreground-2 md:text-base md:font-bold md:text-foreground">
          {labelTipo(r.tipo)}
          {r.tipo === "impresion" && (
            <span className="text-sm font-medium text-foreground-2 max-md:before:mx-1.5 max-md:before:content-['·'] md:block">
              Hoja {r.ficha_tipo === "autoadhesiva" ? "autoadhesiva" : "de film"}
              {r.ficha_colores != null && ` · ${r.ficha_colores} colores`}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "activa", movil: "aparte",
      header: "Estado",
      cell: (r) => <Badge variant={r.activa ? "ok" : "neutral"}>{r.activa ? "Activa" : "Inactiva"}</Badge>,
    },
    {
      key: "acciones",
      header: "",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex justify-end gap-2">
          <Button
            size="icon-sm"
            variant="outline"
            className="shadow-none"
            aria-label="Editar máquina"
            onClick={() => setFormMaquina(r)}
          >
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            className="text-bad shadow-none"
            aria-label="Eliminar máquina"
            onClick={() => setDeleteMaquina(r)}
          >
            <Trash2 />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <PageContainer>
      <PageHeader
        title="Máquinas"
        subtitle={`${maquinas.length} registro${maquinas.length === 1 ? "" : "s"}${filtroTipo ? ` · ${labelTipo(filtroTipo)}` : ""}`}
        cargando={loading && maquinas.length === 0}
        actions={
          <Button onClick={() => setFormMaquina(null)}>
            <Plus />
            Nueva máquina
          </Button>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_min(28.75rem,36%)]">
        {/* ── Columna principal: filtro, lista y, abajo, los parámetros ── */}
        <div className="flex min-w-0 flex-col gap-5">
          <div className="sin-barra max-w-full self-start overflow-x-auto rounded-full">
            <div role="tablist" aria-label="Filtrar por tipo" className="inline-flex gap-1 rounded-full bg-card p-[0.3125rem] shadow-card">
              {[{ value: "" as const, label: "Todas" }, ...TIPOS].map((t) => {
                const activo = filtroTipo === t.value
                return (
                  <button
                    key={t.value || "todas"}
                    type="button"
                    role="tab"
                    aria-selected={activo}
                    onClick={() => setFiltroTipo(t.value)}
                    className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-5 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      activo ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:text-foreground"
                    }`}
                  >
                    {activo && <span aria-hidden className="size-2 rounded-full bg-nav-dot" />}
                    {t.label}
                  </button>
                )
              })}
            </div>
          </div>

          {error ? (
            <EmptyState
              icon={<AlertTriangle className="w-8 h-8" strokeWidth={1.5} />}
              title="No se pudieron cargar las máquinas"
              description={error}
              action={<Button variant="outline" size="sm" onClick={fetchMaquinas}>Reintentar</Button>}
            />
          ) : (
            <DataTable
              columns={columns}
              data={maquinas}
              loading={loading}
              keyExtractor={(r) => r.id}
              emptyIcon={<Cog className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />}
              emptyTitle="Sin máquinas"
              emptyDescription={
                filtroTipo
                  ? `No hay máquinas de tipo ${labelTipo(filtroTipo)}. Creá una con "Nueva máquina".`
                  : 'No hay máquinas cargadas. Creá una con "Nueva máquina".'
              }
            />
          )}

          <ParametrosProduccion />
        </div>

        {/* ── Columna lateral: el formulario (en celular queda debajo de la lista) ── */}
        {formMaquina !== undefined ? (
          <MaquinaFormPanel
            key={formMaquina?.id ?? "nueva"}
            maquina={formMaquina}
            onClose={() => setFormMaquina(undefined)}
            onSaved={fetchMaquinas}
          />
        ) : (
          <section className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card">
            <h2 className="font-display text-[1.375rem] font-bold text-foreground">Editar máquina</h2>
            <p className="mt-1 text-base text-foreground-2">
              Tocá el lápiz de una máquina para editarla, o creá una con «Nueva máquina».
            </p>
          </section>
        )}
      </div>

      {deleteMaquina && (
        <EliminarMaquinaDialog
          maquina={deleteMaquina}
          onClose={() => setDeleteMaquina(null)}
          onDeleted={fetchMaquinas}
        />
      )}
    </PageContainer>
  )
}
