"use client"

import { useEffect, useState, useCallback, type ReactNode } from "react"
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { AvisoCargando, Skeleton, SkeletonTexto } from "@/components/ui/skeleton"
import { Plus, Pencil, Trash2, Loader2, AlertTriangle } from "lucide-react"

interface Rubro {
  id: number
  nombre: string
  cantidad_clientes: number
}

interface Envase {
  id: number
  nombre: string
  cantidad_productos: number
}

// ─── Color badge (variantes del Badge, con tokens) ────────────────────────────
const RUBRO_VARIANT: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  Agua: "info",
  "Jugos-Gaseosas": "bad",
  Limpieza: "ok",
  Agroquimicos: "neutral",
  Aceite: "warn",
}
const rubroVariant = (nombre: string) => RUBRO_VARIANT[nombre] ?? "neutral"

// ─── Crear / Renombrar dialog ─────────────────────────────────────────────────
function RubroFormDialog({
  rubro,
  onClose,
  onSaved,
}: {
  rubro: Rubro | null   // null = crear nuevo
  onClose: () => void
  onSaved: () => void
}) {
  const [nombre, setNombre] = useState(rubro?.nombre ?? "")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = nombre.trim()
    if (!n) return
    setLoading(true)
    setError("")
    try {
      if (rubro) {
        await api.admin.rubros.rename(rubro.id, n)
      } else {
        await api.admin.rubros.create(n)
      }
      toast.success(rubro ? "Rubro actualizado" : "Rubro creado")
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
    <Dialog open onOpenChange={(open) => { if (!open && !loading) onClose() }}>
      <DialogContent showCloseButton={!loading} className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{rubro ? "Renombrar rubro" : "Nuevo rubro"}</DialogTitle>
          <DialogDescription>
            {rubro ? `Renombrando "${rubro.nombre}"` : "Ingresá el nombre del nuevo rubro."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            autoFocus
            placeholder="Nombre del rubro"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
          {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
            <Button type="submit" disabled={loading || !nombre.trim()}>
              {loading && <Loader2 className="animate-spin" />}
              {rubro ? "Guardar" : "Crear"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Eliminar dialog (custom: soporta reasignación mover_a) ───────────────────
function EliminarRubroDialog({
  rubro,
  rubros,
  onClose,
  onDeleted,
}: {
  rubro: Rubro
  rubros: Rubro[]
  onClose: () => void
  onDeleted: () => void
}) {
  const [moverA, setMoverA] = useState<number | "">("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const tieneClientes = rubro.cantidad_clientes > 0
  const opciones = rubros.filter((r) => r.id !== rubro.id)

  const handleDelete = async () => {
    setLoading(true)
    setError("")
    try {
      await api.admin.rubros.delete(rubro.id, moverA !== "" ? moverA : undefined)
      toast.success("Rubro eliminado")
      onDeleted()
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error al eliminar"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !loading) onClose() }}>
      <DialogContent showCloseButton={!loading} className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-bad">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bad-soft"><AlertTriangle className="size-5" /></span>
            Eliminar rubro
          </DialogTitle>
          <DialogDescription>
            Estás por eliminar <span className="font-semibold text-foreground">"{rubro.nombre}"</span>
            {tieneClientes && (
              <> que tiene <span className="font-semibold text-foreground">{rubro.cantidad_clientes} cliente(s)</span></>
            )}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {tieneClientes && (
            <div className="space-y-2">
              <p className="text-base text-foreground-2">
                Mover los clientes a otro rubro antes de eliminar:
              </p>
              <Select
                aria-label="Rubro destino"
                value={moverA}
                onChange={(e) => setMoverA(e.target.value === "" ? "" : Number(e.target.value))}
              >
                <option value="">— Seleccionar rubro destino —</option>
                {opciones.map((r) => (
                  <option key={r.id} value={r.id}>{r.nombre}</option>
                ))}
              </Select>
            </div>
          )}
          {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={loading || (tieneClientes && moverA === "")}
          >
            {loading && <Loader2 className="animate-spin" />}
            Eliminar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Crear / Renombrar dialog ─────────────────────────────────────────────────
function EnvaseFormDialog({
  envase,
  onClose,
  onSaved,
}: {
  envase: Envase | null
  onClose: () => void
  onSaved: () => void
}) {
  const [nombre, setNombre] = useState(envase?.nombre ?? "")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = nombre.trim()
    if (!n) return
    setLoading(true)
    setError("")
    try {
      if (envase) {
        await api.admin.envases.rename(envase.id, n)
      } else {
        await api.admin.envases.create(n)
      }
      toast.success(envase ? "Envase actualizado" : "Envase creado")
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
    <Dialog open onOpenChange={(open) => { if (!open && !loading) onClose() }}>
      <DialogContent showCloseButton={!loading} className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{envase ? "Renombrar envase" : "Nuevo envase"}</DialogTitle>
          <DialogDescription>
            {envase ? `Renombrando "${envase.nombre}"` : "Ingresá el nombre del nuevo tipo de envase."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            autoFocus
            placeholder="Nombre del envase"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
          {error && <p role="alert" className="text-sm font-semibold text-bad">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancelar</Button>
            <Button type="submit" disabled={loading || !nombre.trim()}>
              {loading && <Loader2 className="animate-spin" />}
              {envase ? "Guardar" : "Crear"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Eliminar dialog ──────────────────────────────────────────────────────────
function EliminarEnvaseDialog({
  envase,
  onClose,
  onDeleted,
}: {
  envase: Envase
  onClose: () => void
  onDeleted: () => void
}) {
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => { if (!open) onClose() }}
      title="Eliminar envase"
      description={
        <>
          Estás por eliminar <span className="font-semibold text-foreground">"{envase.nombre}"</span>
          {envase.cantidad_productos > 0 && (
            <> — está asociado a <span className="font-semibold text-foreground">{envase.cantidad_productos} producto(s)</span>. Solo se elimina del catálogo, no afecta los productos existentes.</>
          )}.
        </>
      }
      confirmLabel="Eliminar"
      variant="destructive"
      onConfirm={async () => {
        await api.admin.envases.delete(envase.id)
        toast.success("Envase eliminado")
        onDeleted()
      }}
    />
  )
}


// ─── Tarjeta de catálogo (mockup «Catálogos»): título, alta y lista compacta ──

/** Una fila: nombre a la izquierda, cantidad en uso y los dos botones redondos. */
function FilaCatalogo({ nombre, uso, aria, onEditar, onEliminar }: {
  nombre: ReactNode
  uso: number
  aria: string
  onEditar: () => void
  onEliminar: () => void
}) {
  return (
    <li className="flex min-h-[3.75rem] items-center gap-3 border-t border-border py-2">
      <div className="min-w-0 flex-1 text-base font-semibold text-foreground">{nombre}</div>
      <span className="w-8 shrink-0 text-right text-base font-bold tabular-nums text-foreground">{uso}</span>
      <div className="flex shrink-0 gap-1.5">
        <Button size="icon-sm" variant="outline" className="shadow-none" aria-label={`Renombrar ${aria}`} onClick={onEditar}>
          <Pencil />
        </Button>
        <Button size="icon-sm" variant="outline" className="text-bad shadow-none" aria-label={`Eliminar ${aria}`} onClick={onEliminar}>
          <Trash2 />
        </Button>
      </div>
    </li>
  )
}

function TarjetaCatalogo({ titulo, subtitulo, nuevo, onNuevo, columna, loading, error, onReintentar, vacio, children }: {
  titulo: string
  subtitulo: string
  nuevo: string
  onNuevo: () => void
  /** Rótulo de la columna con la cantidad en uso («Clientes», «Productos»). */
  columna: string
  loading: boolean
  error: string
  onReintentar: () => void
  vacio: string
  children: ReactNode
}) {
  const hayFilas = Array.isArray(children) ? children.length > 0 : !!children
  return (
    <section className="min-w-0 rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[1.375rem] font-bold text-foreground">{titulo}</h2>
          <p className="mt-0.5 text-[0.9375rem] text-foreground-2">{loading && !hayFilas ? <SkeletonTexto className="w-36" /> : subtitulo}</p>
        </div>
        <Button onClick={onNuevo}>
          <Plus />
          {nuevo}
        </Button>
      </div>

      {error ? (
        <EmptyState
          icon={<AlertTriangle className="w-8 h-8" strokeWidth={1.5} />}
          title={`No se pudo cargar ${titulo.toLowerCase()}`}
          description={error}
          action={<Button variant="outline" size="sm" onClick={onReintentar}>Reintentar</Button>}
        />
      ) : (
        <>
          <div className="mt-4 flex items-center gap-3 pb-2 text-sm font-semibold text-muted-foreground">
            <span className="flex-1">Nombre</span>
            <span className="w-16 shrink-0 text-right">{columna}</span>
            <span className="w-[5.375rem] shrink-0" aria-hidden />
          </div>
          {loading ? (
            <div className="divide-y divide-border border-t border-border">
              <AvisoCargando>Cargando {titulo.toLowerCase()}…</AvisoCargando>
              {["w-2/5", "w-3/5", "w-1/2", "w-2/5", "w-3/5"].map((ancho, i) => (
                <div key={i} className="flex min-h-[3.75rem] items-center gap-3">
                  <div className="flex-1"><Skeleton className={`h-4 ${ancho} rounded-full`} /></div>
                  <Skeleton className="h-4 w-8 shrink-0 rounded-full" />
                  <Skeleton className="h-8 w-[5.375rem] shrink-0 rounded-full" />
                </div>
              ))}
            </div>
          ) : !hayFilas ? (
            <p className="border-t border-border py-8 text-center text-base text-foreground-2">{vacio}</p>
          ) : (
            <ul>{children}</ul>
          )}
        </>
      )}
    </section>
  )
}

function RubrosCard() {
  const [rubros, setRubros] = useState<Rubro[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [formRubro, setFormRubro] = useState<Rubro | null | undefined>(undefined) // undefined=cerrado, null=nuevo, Rubro=editar
  const [deleteRubro, setDeleteRubro] = useState<Rubro | null>(null)

  const fetchRubros = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      setRubros(await api.admin.rubros.list())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar rubros")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchRubros() }, [fetchRubros])

  return (
    <>
      <TarjetaCatalogo
        titulo="Rubros"
        subtitulo={`${rubros.length} rubros en el sistema`}
        nuevo="Nuevo rubro"
        onNuevo={() => setFormRubro(null)}
        columna="Clientes"
        loading={loading}
        error={error}
        onReintentar={fetchRubros}
        vacio='No hay rubros cargados. Creá el primero con "Nuevo rubro".'
      >
        {rubros.map((r) => (
          <FilaCatalogo
            key={r.id}
            nombre={<Badge variant={rubroVariant(r.nombre)} className="h-auto min-h-9 max-w-full whitespace-normal px-4 py-1 text-left text-base font-bold leading-tight">{r.nombre}</Badge>}
            uso={r.cantidad_clientes}
            aria="rubro"
            onEditar={() => setFormRubro(r)}
            onEliminar={() => setDeleteRubro(r)}
          />
        ))}
      </TarjetaCatalogo>

      {formRubro !== undefined && (
        <RubroFormDialog rubro={formRubro} onClose={() => setFormRubro(undefined)} onSaved={fetchRubros} />
      )}
      {deleteRubro && (
        <EliminarRubroDialog rubro={deleteRubro} rubros={rubros} onClose={() => setDeleteRubro(null)} onDeleted={fetchRubros} />
      )}
    </>
  )
}

function EnvasesCard() {
  const [envases, setEnvases] = useState<Envase[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [formEnvase, setFormEnvase] = useState<Envase | null | undefined>(undefined)
  const [deleteEnvase, setDeleteEnvase] = useState<Envase | null>(null)

  const fetchEnvases = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      setEnvases(await api.admin.envases.list())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar envases")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchEnvases() }, [fetchEnvases])

  return (
    <>
      <TarjetaCatalogo
        titulo="Envases"
        subtitulo={`${envases.length} tipos de envase`}
        nuevo="Nuevo envase"
        onNuevo={() => setFormEnvase(null)}
        columna="Productos"
        loading={loading}
        error={error}
        onReintentar={fetchEnvases}
        vacio='No hay envases cargados. Creá el primero con "Nuevo envase".'
      >
        {envases.map((r) => (
          <FilaCatalogo
            key={r.id}
            nombre={r.nombre}
            uso={r.cantidad_productos}
            aria="envase"
            onEditar={() => setFormEnvase(r)}
            onEliminar={() => setDeleteEnvase(r)}
          />
        ))}
      </TarjetaCatalogo>

      {formEnvase !== undefined && (
        <EnvaseFormDialog envase={formEnvase} onClose={() => setFormEnvase(undefined)} onSaved={fetchEnvases} />
      )}
      {deleteEnvase && (
        <EliminarEnvaseDialog envase={deleteEnvase} onClose={() => setDeleteEnvase(null)} onDeleted={fetchEnvases} />
      )}
    </>
  )
}

/** Las listas chicas que el administrador mantiene, una al lado de la otra.
 *  Rubros y Envases comparten pantalla (la ruta /admin/rubros y /admin/envases
 *  muestran lo mismo). */
export function CatalogosVista() {
  return (
    <div className="grid items-start gap-5 md:grid-cols-2">
      <RubrosCard />
      <EnvasesCard />
    </div>
  )
}
