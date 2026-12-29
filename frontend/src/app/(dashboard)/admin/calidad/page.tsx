"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { QcPlantilla } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Select } from "@/components/ui/select"
import { PageHeader } from "@/components/ui/page-header"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { EmptyState } from "@/components/ui/empty-state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  ClipboardCheck, Plus, Pencil, Trash2, Loader2,
  ArrowUp, ArrowDown, X, AlertCircle, RefreshCw,
  Layers, Droplet, Scissors, type LucideIcon,
} from "lucide-react"

// ─── Etapas ───────────────────────────────────────────────────────────────────
const ETAPAS = [
  { value: "extrusion",  label: "Extrusión" },
  { value: "impresion",  label: "Impresión" },
  { value: "troquelado", label: "Troquelado" },
] as const

const ETAPA_ICONO: Record<string, LucideIcon> = {
  extrusion: Layers,
  impresion: Droplet,
  troquelado: Scissors,
}

const etapaLabel = (etapa: string) =>
  ETAPAS.find((e) => e.value === etapa)?.label ?? etapa

/** Etiqueta de campo de los diálogos: 14px+ y en negrita para lectura cómoda. */
const LABEL_CLASS = "block text-sm font-bold text-foreground"

// ─── Crear / Editar: panel lateral ────────────────────────────────────────────
type ItemDraft = { descripcion: string }

function PlantillaFormPanel({
  plantilla,
  onClose,
  onSaved,
}: {
  plantilla: QcPlantilla | null   // null = crear nueva
  onClose: () => void
  onSaved: () => void
}) {
  const [nombre, setNombre] = useState(plantilla?.nombre ?? "")
  const [etapa, setEtapa] = useState(plantilla?.etapa ?? "extrusion")
  const [activa, setActiva] = useState(plantilla?.activa ?? true)
  const [items, setItems] = useState<ItemDraft[]>(
    plantilla?.items.map((i) => ({ descripcion: i.descripcion })) ?? [{ descripcion: "" }]
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const panelRef = useRef<HTMLElement>(null)

  // En celular el panel queda debajo de la lista: se lo trae a la vista.
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) return
    panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [])

  const moverItem = (idx: number, dir: -1 | 1) => {
    const destino = idx + dir
    if (destino < 0 || destino >= items.length) return
    const copia = [...items]
    ;[copia[idx], copia[destino]] = [copia[destino], copia[idx]]
    setItems(copia)
  }

  const setDescripcion = (idx: number, value: string) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { descripcion: value } : it)))
  }

  const quitarItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx))
  }

  const itemsValidos = items.map((i) => i.descripcion.trim()).filter(Boolean)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = nombre.trim()
    if (!n || itemsValidos.length === 0) return
    setLoading(true)
    setError("")
    const payload = {
      etapa,
      nombre: n,
      activa,
      items: itemsValidos.map((descripcion, i) => ({ descripcion, orden: i + 1 })),
    }
    try {
      if (plantilla) {
        await api.calidad.plantillas.update(plantilla.id, payload)
      } else {
        await api.calidad.plantillas.create(payload)
      }
      onSaved()
      toast.success(plantilla ? "Plantilla actualizada" : "Plantilla creada")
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
    <section ref={panelRef} aria-label={plantilla ? "Editar plantilla" : "Nueva plantilla"} className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:sticky lg:top-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[1.375rem] font-bold text-foreground">{plantilla ? "Editar plantilla" : "Nueva plantilla"}</h2>
          <p className="mt-1 text-base text-foreground-2">
            {plantilla
              ? `Editando "${plantilla.nombre}"`
              : "Definí el checklist de control de calidad para una etapa."}
          </p>
        </div>
        <Button type="button" size="icon-sm" variant="outline" className="shrink-0 shadow-none" onClick={onClose} disabled={loading} aria-label="Cerrar el panel">
          <X />
        </Button>
      </div>
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Etapa</label>
              <Select value={etapa} onChange={(e) => setEtapa(e.target.value)}>
                {ETAPAS.map((e) => (
                  <option key={e.value} value={e.value}>{e.label}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>Estado</span>
              <button
                type="button"
                role="switch"
                aria-checked={activa}
                onClick={() => setActiva((a) => !a)}
                className="flex h-12 items-center gap-3 rounded-2xl bg-subtle px-4 text-base font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden
                  className={`relative inline-flex h-[1.625rem] w-[2.875rem] shrink-0 items-center rounded-full transition-colors ${
                    activa ? "bg-primary" : "bg-neutral-soft ring-1 ring-inset ring-border"
                  }`}
                >
                  <span className={`absolute size-5 rounded-full shadow-sm transition-all ${activa ? "left-[1.4375rem] bg-white" : "left-[0.1875rem] bg-muted-foreground"}`} />
                </span>
                {activa ? "Activa" : "Inactiva"}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>Nombre</label>
            <Input
              autoFocus
              placeholder="Nombre de la plantilla"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>

          {/* Items dinámicos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL_CLASS}>
                Ítems del checklist ({itemsValidos.length})
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setItems((prev) => [...prev, { descripcion: "" }])}
              >
                <Plus />
                Agregar ítem
              </Button>
            </div>
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-center font-mono text-sm font-bold text-foreground-2">
                    {idx + 1}
                  </span>
                  <Input
                    placeholder="Descripción del control"
                    value={item.descripcion}
                    onChange={(e) => setDescripcion(idx, e.target.value)}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="button" size="icon-sm" variant="outline"
                    className="shrink-0 shadow-none"
                    disabled={idx === 0}
                    onClick={() => moverItem(idx, -1)}
                    aria-label={`Mover ítem ${idx + 1} hacia arriba`}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button" size="icon-sm" variant="outline"
                    className="shrink-0 shadow-none"
                    disabled={idx === items.length - 1}
                    onClick={() => moverItem(idx, 1)}
                    aria-label={`Mover ítem ${idx + 1} hacia abajo`}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button" size="icon-sm" variant="outline"
                    className="shrink-0 text-bad shadow-none"
                    disabled={items.length === 1}
                    onClick={() => quitarItem(idx)}
                    aria-label={`Quitar ítem ${idx + 1}`}
                  >
                    <X />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2.5 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
            <Button type="submit" disabled={loading || !nombre.trim() || itemsValidos.length === 0}>
              {loading && <Loader2 className="animate-spin" />}
              {plantilla ? "Guardar" : "Crear"}
            </Button>
          </div>
        </form>
    </section>
  )
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function CalidadPage() {
  const [plantillas, setPlantillas] = useState<QcPlantilla[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [formPlantilla, setFormPlantilla] = useState<QcPlantilla | null | undefined>(undefined) // undefined=cerrado, null=nueva
  const [deletePlantilla, setDeletePlantilla] = useState<QcPlantilla | null>(null)

  const fetchPlantillas = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const data = await api.calidad.plantillas.list()
      setPlantillas(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar plantillas")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchPlantillas() }, [fetchPlantillas])

  const columns: ColumnDef<QcPlantilla>[] = [
    {
      key: "etapa", movil: "titulo",
      header: "Etapa",
      cell: (p) => {
        const Icono = ETAPA_ICONO[p.etapa] ?? ClipboardCheck
        return (
          <span className="inline-flex items-center gap-2.5 text-base font-semibold text-foreground">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila">
              <Icono className="size-5" />
            </span>
            {etapaLabel(p.etapa)}
          </span>
        )
      },
    },
    {
      key: "nombre", movil: "sub",
      header: "Nombre",
      cell: (p) => <span className="text-base font-semibold text-foreground">{p.nombre}</span>,
    },
    {
      key: "items",
      header: "Ítems",
      cell: (p) => (
        <span className="text-base font-semibold tabular-nums text-foreground-2">{p.items.length}</span>
      ),
    },
    {
      key: "estado", movil: "aparte",
      header: "Estado",
      cell: (p) => <Badge variant={p.activa ? "ok" : "neutral"}>{p.activa ? "Activa" : "Inactiva"}</Badge>,
    },
    {
      key: "acciones",
      header: "",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (p) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            size="icon-sm"
            variant="outline"
            className="shadow-none"
            onClick={() => setFormPlantilla(p)}
            aria-label={`Editar plantilla ${p.nombre}`}
          >
            <Pencil />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            className="text-bad shadow-none"
            onClick={() => setDeletePlantilla(p)}
            aria-label={`Eliminar plantilla ${p.nombre}`}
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
        title="Control de Calidad"
        subtitle={`${plantillas.length} plantilla${plantillas.length === 1 ? "" : "s"} de checklist por etapa`}
        cargando={loading && plantillas.length === 0}
        actions={
          <Button onClick={() => setFormPlantilla(null)}>
            <Plus />
            Nueva plantilla
          </Button>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_min(31.25rem,38%)]">
        {/* ── Lista de plantillas ── */}
        <div className="min-w-0">
          {error ? (
            <EmptyState
              icon={<AlertCircle className="w-8 h-8" strokeWidth={1.5} />}
              title="No se pudieron cargar las plantillas"
              description={error}
              action={
                <Button variant="outline" size="sm" onClick={fetchPlantillas}>
                  <RefreshCw />
                  Reintentar
                </Button>
              }
            />
          ) : (
            <DataTable
              columns={columns}
              data={plantillas}
              loading={loading}
              keyExtractor={(p) => p.id}
              emptyIcon={<ClipboardCheck className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />}
              emptyTitle="Sin plantillas"
              emptyDescription="Todavía no se cargaron plantillas de checklist."
            />
          )}
        </div>

        {/* ── Columna lateral: el formulario (en celular queda debajo de la lista) ── */}
        {formPlantilla !== undefined ? (
          <PlantillaFormPanel
            key={formPlantilla?.id ?? "nueva"}
            plantilla={formPlantilla}
            onClose={() => setFormPlantilla(undefined)}
            onSaved={fetchPlantillas}
          />
        ) : (
          <section className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card">
            <h2 className="font-display text-[1.375rem] font-bold text-foreground">Editar plantilla</h2>
            <p className="mt-1 text-base text-foreground-2">
              Tocá el lápiz de una plantilla para editarla, o creá una con «Nueva plantilla».
            </p>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={!!deletePlantilla}
        onOpenChange={(o) => { if (!o) setDeletePlantilla(null) }}
        title="Eliminar plantilla"
        description={
          deletePlantilla && (
            <>
              Estás por eliminar <span className="font-semibold text-foreground">&quot;{deletePlantilla.nombre}&quot;</span>.
              Si tiene controles registrados, se desactiva en lugar de eliminarse.
            </>
          )
        }
        confirmLabel="Eliminar"
        variant="destructive"
        onConfirm={async () => {
          if (!deletePlantilla) return
          await api.calidad.plantillas.delete(deletePlantilla.id)
          toast.success("Plantilla eliminada")
          fetchPlantillas()
        }}
      />
    </PageContainer>
  )
}
