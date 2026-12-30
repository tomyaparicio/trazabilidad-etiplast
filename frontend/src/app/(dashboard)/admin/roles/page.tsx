"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import { api } from "@/lib/api"
import type { RoleCatalogo, RolePermisos, RoleInput } from "@/lib/api/types"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/ui/empty-state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog"
import {
  ShieldCheck, Plus, Check, Trash2, Loader2, Lock, AlertCircle, RefreshCw, Save, User,
} from "lucide-react"
import { RolesSkeleton } from "./_components/roles-skeleton"

// Vistas/módulos que pertenecen a la sección Administración del sistema. La UI
// las agrupa aparte y las marca como reservadas: su enforcement queda del lado
// del admin (backend `verify_admin`), no se delega por acción a otros roles.
const VISTAS_ADMIN = new Set(["usuarios", "roles", "razones_sociales", "rubros", "envases", "maquinas", "calidad", "auditoria"])
const MODULOS_ADMIN = new Set(["usuarios", "roles", "catalogos", "auditoria"])

// Lo que conviene saber antes de prender una vista.
const AVISO_VISTA: Record<string, string> = { panel_administrativo: "Muestra la facturación" }
// Las que se prenden solas al prender la de afuera: nunca la de la plata.
const DE_ENTRADA = ["panel_produccion", "panel_comercial"]

const ACCION_LABEL: Record<string, string> = {
  ver: "Ver", crear: "Crear", editar: "Editar", borrar: "Borrar", aprobar: "Aprobar",
}

function sameSet(a: Set<string>, b: string[]): boolean {
  if (a.size !== b.length) return false
  return b.every((x) => a.has(x))
}

export default function RolesPage() {
  const [catalogo, setCatalogo] = useState<RoleCatalogo | null>(null)
  const [roles, setRoles] = useState<RolePermisos[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [nuevoOpen, setNuevoOpen] = useState(false)
  const [toDelete, setToDelete] = useState<RolePermisos | null>(null)

  // Borrador editable del rol seleccionado.
  const [nombre, setNombre] = useState("")
  const [vistas, setVistas] = useState<Set<string>>(new Set())
  const [acciones, setAcciones] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const selected = roles.find((r) => r.id === selectedId) ?? null

  const fetchAll = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [cat, list] = await Promise.all([api.roles.catalogo(), api.admin.roles.list()])
      setCatalogo(cat)
      setRoles(list.data)
      setSelectedId((prev) => prev ?? list.data[0]?.id ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar los roles")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Cargar el borrador cada vez que cambia la selección (o llega data nueva).
  useEffect(() => {
    const r = roles.find((x) => x.id === selectedId)
    if (r) {
      setNombre(r.nombre)
      setVistas(new Set(r.vistas))
      setAcciones(new Set(r.acciones))
    }
  }, [selectedId, roles])

  const dirty = useMemo(() => {
    if (!selected || selected.protegido) return false
    return (
      nombre.trim() !== selected.nombre ||
      !sameSet(vistas, selected.vistas) ||
      !sameSet(acciones, selected.acciones)
    )
  }, [selected, nombre, vistas, acciones])

  const readOnly = !selected || selected.protegido || saving

  const toggleVista = (clave: string) =>
    setVistas((s) => {
      const n = new Set(s)
      n.has(clave) ? n.delete(clave) : n.add(clave)
      return n
    })

  // La vista de afuera y las de adentro van juntas: al apagar la última se apaga la de afuera.
  const toggleGrupo = (madre: string, hijas: string[], hija?: string) =>
    setVistas((s) => {
      const n = new Set(s)
      if (!hija) {
        const prender = !n.has(madre)
        hijas.forEach((h) => (prender && DE_ENTRADA.includes(h) ? n.add(h) : n.delete(h)))
      } else if (!n.delete(hija)) n.add(hija)
      if (hijas.some((h) => n.has(h))) n.add(madre)
      else n.delete(madre)
      return n
    })

  const toggleAccion = (key: string) =>
    setAcciones((s) => {
      const n = new Set(s)
      n.has(key) ? n.delete(key) : n.add(key)
      return n
    })

  const toggleModulo = (mod: RoleCatalogo["modulos"][number]) => {
    const keys = mod.acciones.map((a) => `${mod.clave}:${a}`)
    const allOn = keys.every((k) => acciones.has(k))
    setAcciones((s) => {
      const n = new Set(s)
      keys.forEach((k) => (allOn ? n.delete(k) : n.add(k)))
      return n
    })
  }

  const handleSave = async () => {
    if (!selected || selected.protegido) return
    setSaving(true)
    try {
      const payload: RoleInput = {
        nombre: nombre.trim() || selected.nombre,
        vistas: [...vistas],
        acciones: [...acciones],
      }
      const updated = await api.admin.roles.update(selected.id, payload)
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
      toast.success("Permisos guardados")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los permisos")
    } finally {
      setSaving(false)
    }
  }

  const handleCreated = (rol: RolePermisos) => {
    setRoles((prev) => [...prev, rol])
    setSelectedId(rol.id)
    setNuevoOpen(false)
  }

  const isOn = (clave: string) => !!selected?.protegido || vistas.has(clave)
  const deAdentro = catalogo?.vistas.filter((v) => v.de) ?? []
  const grupos = catalogo?.vistas
    .map((madre) => ({ madre, hijas: deAdentro.filter((v) => v.de === madre.clave) }))
    .filter((g) => g.hijas.length > 0) ?? []
  const sueltas = catalogo?.vistas.filter((v) => !v.de && !grupos.some((g) => g.madre.clave === v.clave)) ?? []

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Administración"
        title="Roles y permisos"
        subtitle="Definí qué secciones ve y qué acciones puede hacer cada rol."
        actions={
          <Button onClick={() => setNuevoOpen(true)}>
            <Plus />
            Nuevo rol
          </Button>
        }
      />

      {error ? (
        <EmptyState
          icon={<AlertCircle className="h-8 w-8" strokeWidth={1.5} />}
          title="No se pudieron cargar los roles"
          description={error}
          action={
            <Button variant="outline" size="sm" onClick={fetchAll}>
              <RefreshCw />
              Reintentar
            </Button>
          }
        />
      ) : loading ? (
        <RolesSkeleton />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[22.5rem_1fr]">
          {/* ── Lista de roles ── */}
          <aside className="rounded-3xl bg-card p-[1.125rem_1.25rem] shadow-card lg:sticky lg:top-6">
            <div className="mb-3 flex items-baseline gap-2">
              <h2 className="font-display text-[1.3125rem] font-bold">Roles</h2>
              <span className="text-sm font-medium text-muted-foreground">{roles.length} roles</span>
            </div>
            <div className="space-y-2">
              {roles.map((r) => {
                const active = r.id === selectedId
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    aria-pressed={active}
                    className={`flex w-full items-center gap-3.5 rounded-2xl p-3 text-left transition-colors ${
                      active ? "bg-subtle ring-2 ring-lila" : "hover:bg-subtle"
                    }`}
                  >
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila">
                      {r.protegido ? <ShieldCheck className="size-5" /> : <User className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[1.0625rem] font-semibold text-foreground">{r.nombre}</span>
                        {r.protegido && (
                          <Lock className="size-4 shrink-0 text-foreground-2" aria-label="Rol protegido" />
                        )}
                        <span className="truncate font-mono text-sm text-foreground-2">{r.clave}</span>
                      </span>
                      <span className="mt-0.5 block text-sm text-foreground-2">
                        {r.vistas.filter((c) => !deAdentro.some((v) => v.clave === c)).length} vistas · {r.acciones.length} acciones
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </aside>

          {/* ── Editor del rol seleccionado ── */}
          {selected && catalogo ? (
            <section className="min-w-0 space-y-6 rounded-3xl bg-card p-5 shadow-card sm:p-[1.625rem_1.875rem]">
              {/* Cabecera del editor */}
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-[13.75rem] flex-1">
                  <label htmlFor="rol-nombre" className="mb-1.5 block text-sm font-bold text-foreground">
                    Nombre del rol
                  </label>
                  <Input
                    id="rol-nombre"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    disabled={readOnly}
                    className="font-semibold"
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-sm font-bold text-foreground">Clave</span>
                  <span className="flex h-12 items-center rounded-2xl bg-subtle px-5 font-mono text-base font-bold text-lila">
                    {selected.clave}
                  </span>
                </div>

                {!selected.protegido && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={() => setToDelete(selected)} className="text-bad">
                      <Trash2 />
                      Eliminar
                    </Button>
                    <Button onClick={handleSave} disabled={!dirty || saving}>
                      {saving ? <Loader2 className="animate-spin" /> : <Save />}
                      Guardar cambios
                    </Button>
                  </div>
                )}
              </div>

              {selected.protegido && (
                <p className="flex items-start gap-3 rounded-2xl bg-lila-soft px-4 py-3 text-base text-foreground">
                  <Lock className="mt-0.5 size-5 shrink-0 text-lila" />
                  <span>
                    <strong>Protegido · acceso total.</strong> El rol <strong>Administrador</strong> no puede
                    modificarse: garantiza que el sistema nunca quede sin administrador.
                  </span>
                </p>
              )}

              {/* ── Vistas ── */}
              <PermSection
                titulo="Vistas"
                descripcion="Secciones que el rol ve en el menú."
              >
                {grupos.map(({ madre, hijas }) => {
                  const claves = hijas.map((h) => h.clave)
                  return (
                    <GrupoVistas
                      key={madre.clave} madre={madre} hijas={hijas} isOn={isOn} disabled={readOnly}
                      onToggle={(hija) => toggleGrupo(madre.clave, claves, hija)}
                    />
                  )
                })}
                <VistasGrid
                  vistas={sueltas.filter((v) => !VISTAS_ADMIN.has(v.clave))}
                  isOn={isOn}
                  onToggle={toggleVista}
                  disabled={readOnly}
                />
                <GrupoAdmin>
                  <VistasGrid
                    vistas={sueltas.filter((v) => VISTAS_ADMIN.has(v.clave))}
                    isOn={isOn}
                    onToggle={toggleVista}
                    disabled={readOnly}
                  />
                </GrupoAdmin>
              </PermSection>

              {/* ── Acciones ── */}
              <PermSection
                titulo="Acciones"
                descripcion="Qué puede hacer el rol dentro de cada módulo."
              >
                <MatrizAcciones
                  modulos={catalogo.modulos.filter((m) => !MODULOS_ADMIN.has(m.clave))}
                  acciones={acciones} protegido={selected.protegido} disabled={readOnly}
                  onToggleAccion={toggleAccion} onToggleModulo={toggleModulo}
                />
                <GrupoAdmin>
                  <MatrizAcciones
                    modulos={catalogo.modulos.filter((m) => MODULOS_ADMIN.has(m.clave))}
                    acciones={acciones} protegido={selected.protegido} disabled={readOnly}
                    onToggleAccion={toggleAccion} onToggleModulo={toggleModulo}
                  />
                </GrupoAdmin>
              </PermSection>
            </section>
          ) : (
            <section className="rounded-3xl bg-card p-10 shadow-card">
              <EmptyState
                icon={<ShieldCheck className="h-8 w-8 text-muted-foreground" strokeWidth={1.5} />}
                title="Elegí un rol"
                description="Seleccioná un rol de la lista para configurar sus permisos, o creá uno nuevo."
              />
            </section>
          )}
        </div>
      )}

      <CrearRolDialog open={nuevoOpen} onClose={() => setNuevoOpen(false)} onCreated={handleCreated} />

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => { if (!o) setToDelete(null) }}
        title={`Eliminar rol "${toDelete?.nombre ?? ""}"`}
        description="Se quitará el rol del sistema. Los usuarios que lo tengan asignado deberán reasignarse primero. Esta acción no se puede deshacer."
        confirmLabel="Eliminar rol"
        onConfirm={async () => {
          if (!toDelete) return
          await api.admin.roles.delete(toDelete.id)
          const rest = roles.filter((r) => r.id !== toDelete.id)
          setRoles(rest)
          if (selectedId === toDelete.id) setSelectedId(rest[0]?.id ?? null)
          toast.success("Rol eliminado")
        }}
      />
    </PageContainer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Subcomponentes de presentación
// ─────────────────────────────────────────────────────────────────────────────

function PermSection({ titulo, descripcion, children }: {
  titulo: string; descripcion: string; children: React.ReactNode
}) {
  return (
    <div className="space-y-3 border-t border-border pt-6">
      <div>
        <h3 className="font-display text-[1.3125rem] font-bold text-foreground">{titulo}</h3>
        <p className="text-base text-foreground-2">{descripcion}</p>
      </div>
      <div className="space-y-4 pt-1">{children}</div>
    </div>
  )
}

/** Envuelve el bloque "Administración (reservado)" con una etiqueta discreta. */
function GrupoAdmin({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-3 pt-2">
      <p className="flex items-center gap-2 text-base font-bold text-foreground-2">
        <Lock className="size-4" /> Administración (reservado)
      </p>
      {children}
    </div>
  )
}

type Vista = RoleCatalogo["vistas"][number]

/** Una sección con vistas adentro (Panel de control): se elige cuáles ve el rol. */
function GrupoVistas({ madre, hijas, isOn, onToggle, disabled }: {
  madre: Vista
  hijas: Vista[]
  isOn: (clave: string) => boolean
  /** Sin clave: toda la sección. */
  onToggle: (hija?: string) => void
  disabled: boolean
}) {
  return (
    <div role="group" aria-label={madre.nombre} className="rounded-3xl bg-subtle p-2.5">
      <button
        type="button"
        role="switch"
        aria-checked={isOn(madre.clave)}
        disabled={disabled}
        onClick={() => onToggle()}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
      >
        <span className="min-w-0">
          <span className="block text-base font-bold text-foreground">{madre.nombre}</span>
          <span className="block text-sm text-foreground-2">Elegí cuáles de sus vistas ve este rol</span>
        </span>
        <Switch on={isOn(madre.clave)} />
      </button>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {hijas.map((v) => (
          <button
            key={v.clave}
            type="button"
            role="switch"
            aria-checked={isOn(v.clave)}
            disabled={disabled}
            onClick={() => onToggle(v.clave)}
            className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-card px-4 py-2.5 text-left transition-colors hover:bg-card/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
          >
            <span className="min-w-0">
              <span className="block text-base font-bold text-foreground">{v.nombre}</span>
              {AVISO_VISTA[v.clave] && <span className="block text-sm text-foreground-2">{AVISO_VISTA[v.clave]}</span>}
            </span>
            <Switch on={isOn(v.clave)} />
          </button>
        ))}
      </div>
    </div>
  )
}

function VistasGrid({ vistas, isOn, onToggle, disabled }: {
  vistas: { clave: string; nombre: string }[]
  isOn: (clave: string) => boolean
  onToggle: (clave: string) => void
  disabled: boolean
}) {
  return (
    <div className="grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {vistas.map((v) => (
        <button
          key={v.clave}
          type="button"
          role="switch"
          aria-checked={isOn(v.clave)}
          disabled={disabled}
          onClick={() => onToggle(v.clave)}
          className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-subtle px-4 py-2.5 text-left text-base font-bold text-foreground transition-colors hover:bg-subtle/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
        >
          <span className="min-w-0">{v.nombre}</span>
          <Switch on={isOn(v.clave)} />
        </button>
      ))}
    </div>
  )
}

/** Interruptor visual (el botón que lo envuelve lleva el rol y el estado). */
function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative inline-flex h-[1.625rem] w-[2.875rem] shrink-0 items-center rounded-full transition-colors ${
        on ? "bg-primary" : "bg-neutral-soft ring-1 ring-inset ring-border"
      }`}
    >
      <span
        className={`absolute size-5 rounded-full shadow-sm transition-all ${
          on ? "left-[1.4375rem] bg-white" : "left-[0.1875rem] bg-muted-foreground"
        }`}
      />
    </span>
  )
}

/** Casilla visual (el botón que la envuelve lleva el rol y el estado). */
function Casilla({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex size-7 shrink-0 items-center justify-center rounded-lg border-2 transition-colors ${
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"
      }`}
    >
      {on && <Check className="size-4" strokeWidth={3} />}
    </span>
  )
}

const ACCIONES_ORDEN = ["ver", "crear", "editar", "borrar", "aprobar"]

function MatrizAcciones({ modulos, acciones, protegido, disabled, onToggleAccion, onToggleModulo }: {
  modulos: RoleCatalogo["modulos"]
  acciones: Set<string>
  protegido: boolean
  disabled: boolean
  onToggleAccion: (key: string) => void
  onToggleModulo: (mod: RoleCatalogo["modulos"][number]) => void
}) {
  // Columnas = las acciones que existan en estos módulos (en el orden de siempre).
  const presentes = new Set(modulos.flatMap((m) => m.acciones))
  const columnas = [
    ...ACCIONES_ORDEN.filter((a) => presentes.has(a)),
    ...[...presentes].filter((a) => !ACCIONES_ORDEN.includes(a)),
  ]
  const grilla = { gridTemplateColumns: `minmax(130px,1.5fr) 90px repeat(${columnas.length}, minmax(64px,1fr))` }

  return (
    <div>
      {/* Encabezado: sólo en pantallas anchas (en celular cada fila rotula sus casillas). */}
      <div className="hidden gap-2 border-b border-border px-1 pb-2 text-sm font-semibold text-foreground-2 md:grid" style={grilla}>
        <span>Módulo</span>
        <span>Todo</span>
        {columnas.map((a) => <span key={a} className="text-center">{ACCION_LABEL[a] ?? a}</span>)}
      </div>
      <div className="space-y-2 md:space-y-0">
        {modulos.map((mod) => {
          const keys = mod.acciones.map((a) => `${mod.clave}:${a}`)
          const allOn = protegido || keys.every((k) => acciones.has(k))
          return (
            <div
              key={mod.clave}
              className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-subtle px-4 py-3 md:block md:rounded-none md:border-b md:border-border md:bg-transparent md:px-1 md:py-2.5"
            >
              <div className="contents md:grid md:items-center md:gap-2" style={grilla}>
                <span className="min-w-[8rem] flex-1 text-base font-bold text-foreground md:flex-none">{mod.nombre}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allOn}
                  aria-label={`Todo en ${mod.nombre}`}
                  disabled={disabled}
                  onClick={() => onToggleModulo(mod)}
                  className="flex items-center gap-2 rounded-full text-sm font-semibold text-foreground-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <Switch on={allOn} />
                  <span className="md:sr-only">Todo</span>
                </button>
                {columnas.map((a) => {
                  if (!mod.acciones.includes(a)) {
                    return <span key={a} aria-hidden className="hidden md:block" />
                  }
                  const key = `${mod.clave}:${a}`
                  const on = protegido ? true : acciones.has(key)
                  return (
                    <button
                      key={a}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`${ACCION_LABEL[a] ?? a} en ${mod.nombre}`}
                      disabled={disabled}
                      onClick={() => onToggleAccion(key)}
                      className="flex min-h-11 items-center justify-center gap-2 rounded-full px-1 text-sm font-semibold text-foreground-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      <Casilla on={on} />
                      <span className="md:sr-only">{ACCION_LABEL[a] ?? a}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Dialog: crear rol (solo nombre; luego se configuran los permisos)
// ─────────────────────────────────────────────────────────────────────────────

function CrearRolDialog({ open, onClose, onCreated }: {
  open: boolean; onClose: () => void; onCreated: (rol: RolePermisos) => void
}) {
  const [nombre, setNombre] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (open) { setNombre(""); setError("") }
  }, [open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre.trim()) return
    setSaving(true)
    setError("")
    try {
      const rol = await api.admin.roles.create({ nombre: nombre.trim(), vistas: [], acciones: [] })
      toast.success("Rol creado")
      onCreated(rol)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo crear el rol"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose() }}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila"><ShieldCheck className="size-5" /></span>
            Nuevo rol
          </DialogTitle>
          <DialogDescription>Dale un nombre. Después configurás sus vistas y acciones.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">{error}</div>
          )}
          <div className="space-y-1.5">
            <label className="block text-sm font-bold text-foreground">
              Nombre del rol <span className="text-bad">*</span>
            </label>
            <Input
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Vendedor, Supervisor de producción…"
            />
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || !nombre.trim()}>
              {saving && <Loader2 className="animate-spin" />}
              Crear rol
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
