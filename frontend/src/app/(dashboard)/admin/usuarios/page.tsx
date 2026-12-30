"use client"

import { useEffect, useState, useCallback } from "react"
import { PageContainer } from "@/components/ui/page-container"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { EtapaProduccion, UserAdmin, RolePermisos } from "@/lib/api/types"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Select } from "@/components/ui/select"
import { PageHeader } from "@/components/ui/page-header"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { EmptyState } from "@/components/ui/empty-state"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Shield, Plus, Loader2, Users, Pencil, AlertCircle, RefreshCw, KeyRound, Eye, EyeOff } from "lucide-react"

/** Avatar de iniciales: tono estable según el id (tokens, claro y oscuro). */
const AVATAR_TONOS = [
  "bg-lila-soft text-lila",
  "bg-warn-soft text-warn",
  "bg-ok-soft text-ok",
  "bg-bad-soft text-bad",
  "bg-info-soft text-info",
  "bg-neutral-soft text-neutral",
]

/** Dos iniciales (nombre + apellido); si falta alguno, las dos primeras del email. */
function iniciales(u: UserAdmin): string {
  const a = (u.nombre || "")[0]
  const b = (u.apellido || "")[0]
  const par = a && b ? a + b : (u.nombre_completo || u.email).slice(0, 2)
  return par.toUpperCase()
}

/** Etiqueta de campo de los diálogos: 14px+ y en negrita para lectura cómoda. */
const LABEL_CLASS = "block text-sm font-bold text-foreground"

/** Roles de fallback: si el catálogo no carga, al menos se ven los de siempre. */
const ROLES_FALLBACK: { clave: string; nombre: string }[] = [
  { clave: "admin", nombre: "Admin" },
  { clave: "user", nombre: "Usuario" },
  { clave: "operario", nombre: "Operario" },
]

export default function AdminUsuariosPage() {
  const [users, setUsers] = useState<UserAdmin[]>([])
  // Roles reales de la tabla `roles`: incluye los que crea el admin en /admin/roles.
  const [roles, setRoles] = useState<{ clave: string; nombre: string }[]>(ROLES_FALLBACK)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [nuevoOpen, setNuevoOpen] = useState(false)
  const [editUser, setEditUser] = useState<UserAdmin | null>(null)
  const [passwordUser, setPasswordUser] = useState<UserAdmin | null>(null)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const data = await api.admin.listUsers()
      setUsers(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar usuarios")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchUsers() }, [fetchUsers])

  // Catálogo de roles: los del sistema + los que el admin haya creado en /admin/roles.
  useEffect(() => {
    api.admin.roles.list()
      .then((r) => {
        const lista = (r.data ?? []).map((x: RolePermisos) => ({ clave: x.clave, nombre: x.nombre }))
        if (lista.length) setRoles(lista)
      })
      .catch(() => { /* se mantiene el fallback */ })
  }, [])

  const handleToggleActive = async (user: UserAdmin) => {
    try {
      const updated = await api.admin.updateUser(user.id, { is_active: !user.is_active })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      toast.success(updated.is_active ? "Usuario activado" : "Usuario desactivado")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar el usuario")
    }
  }

  const handleRoleChange = async (user: UserAdmin, newRole: string) => {
    try {
      const updated = await api.admin.updateUser(user.id, { role: newRole })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      toast.success("Rol actualizado")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar el rol")
    }
  }

  // RF-10: la etapa que ejecuta un operario. Vacío = puede registrar cualquiera.
  const handleEtapaChange = async (user: UserAdmin, etapa: string) => {
    try {
      const updated = await api.admin.updateUser(user.id, { etapa_asignada: etapa as EtapaProduccion | "" })
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      toast.success(etapa ? "Listo: sólo puede registrar esa etapa" : "Listo: puede registrar cualquier etapa")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar la etapa")
    }
  }

  const handleUserCreated = (newUser: UserAdmin) => {
    setUsers((prev) => [...prev, newUser])
    setNuevoOpen(false)
  }

  const handleUserUpdated = (updated: UserAdmin) => {
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
    setEditUser(null)
  }

  const columns: ColumnDef<UserAdmin>[] = [
    {
      key: "id", movil: "oculta",
      header: "ID",
      cellClassName: "font-mono text-sm text-muted-foreground tabular-nums",
      cell: (u) => u.id,
    },
    {
      key: "usuario", movil: "titulo",
      header: "Usuario",
      cell: (u) => (
        <div className="flex items-center gap-3">
          <div className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${AVATAR_TONOS[u.id % AVATAR_TONOS.length]}`}>
            {iniciales(u)}
          </div>
          <span className="min-w-0 truncate text-base font-semibold text-foreground">{u.nombre_completo}</span>
        </div>
      ),
    },
    {
      key: "email", movil: "sub",
      header: "Email",
      cell: (u) => <span className="text-base text-foreground-2">{u.email}</span>,
    },
    {
      key: "rol", movil: "ancho",
      header: "Rol",
      cell: (u) => (
        <div className="flex flex-col gap-1.5">
          <Select
            aria-label={`Rol de ${u.nombre_completo}`}
            value={u.role}
            onChange={(e) => handleRoleChange(u, e.target.value)}
            className="h-11 min-w-40 rounded-[0.875rem] bg-subtle text-base font-semibold"
          >
            {roles.map((r) => <option key={r.clave} value={r.clave}>{r.nombre}</option>)}
            {/* Si el usuario tiene un rol que ya no existe en el catálogo, se
                muestra igual para no perder el valor actual del select. */}
            {!roles.some((r) => r.clave === u.role) && <option value={u.role}>{u.role}</option>}
          </Select>
        {u.role === "operario" && (
          <Select
            aria-label={`Etapa que registra ${u.nombre_completo}`}
            value={u.etapa_asignada ?? ""}
            onChange={(e) => handleEtapaChange(u, e.target.value)}
            className="h-11 min-w-40 rounded-[0.875rem] bg-subtle text-base font-semibold"
          >
            <option value="">Todas las etapas</option>
            <option value="extrusion">Sólo extrusión</option>
            <option value="impresion">Sólo impresión</option>
            <option value="troquelado">Sólo troquelado</option>
          </Select>
        )}
        </div>
      ),
    },
    {
      key: "estado", movil: "aparte",
      header: "Estado",
      cell: (u) =>
        u.is_active ? (
          <Badge variant="ok">Activo</Badge>
        ) : (
          <Badge variant="neutral">Inactivo</Badge>
        ),
    },
    {
      key: "acciones", movil: "acciones",
      header: "Acciones",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (u) => (
        <div className="flex items-center justify-end gap-1.5 max-md:[&>*]:h-11 max-md:[&>*]:flex-1 max-md:[&>*]:px-2 md:flex-wrap">
          <Button variant="outline" size="sm" className="shadow-none" onClick={() => setEditUser(u)}>
            Editar
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="shadow-none"
            onClick={() => setPasswordUser(u)}
            aria-label={`Cambiar la contraseña de ${u.nombre_completo}`}
          >
            Contraseña
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={`shadow-none ${u.is_active ? "text-bad" : ""}`}
            onClick={() => handleToggleActive(u)}
          >
            {u.is_active ? "Desactivar" : "Activar"}
          </Button>
        </div>
      ),
    },
  ]

  return (
    <PageContainer>

      {/* Header */}
      <PageHeader
        title="Usuarios"
        subtitle={`${users.length} usuarios registrados`}
        cargando={loading && users.length === 0}
        actions={
          <Button onClick={() => setNuevoOpen(true)}>
            <Plus />
            Nuevo usuario
          </Button>
        }
      />

      {/* Tabla / Error */}
      {error ? (
        <EmptyState
          icon={<AlertCircle className="w-8 h-8" strokeWidth={1.5} />}
          title="No se pudieron cargar los usuarios"
          description={error}
          action={
            <Button variant="outline" size="sm" onClick={fetchUsers}>
              <RefreshCw />
              Reintentar
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={users}
          loading={loading}
          skeletonRows={4}
          keyExtractor={(u) => u.id}
          emptyIcon={<Users className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />}
          emptyTitle="Sin usuarios"
          emptyDescription="Todavía no se registraron usuarios."
        />
      )}

      {/* Dialog crear */}
      <CrearUsuarioDialog open={nuevoOpen} onClose={() => setNuevoOpen(false)} onCreated={handleUserCreated} roles={roles} />

      {/* Dialog editar */}
      {editUser && (
        <EditarUsuarioDialog user={editUser} onClose={() => setEditUser(null)} onUpdated={handleUserUpdated} />
      )}

      {/* Dialog contraseña */}
      {passwordUser && (
        <CambiarPasswordDialog user={passwordUser} onClose={() => setPasswordUser(null)} />
      )}
    </PageContainer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Dialog crear usuario
// ─────────────────────────────────────────────────────────────────────────────

function CrearUsuarioDialog({ open, onClose, onCreated, roles }: {
  open: boolean
  onClose: () => void
  onCreated: (user: UserAdmin) => void
  roles: { clave: string; nombre: string }[]
}) {
  const [form, setForm] = useState({ email: "", password: "", nombre: "", apellido: "", role: "user" })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  // Reset del formulario cada vez que se abre (el diálogo permanece montado).
  useEffect(() => {
    if (open) {
      setForm({ email: "", password: "", nombre: "", apellido: "", role: "user" })
      setError("")
    }
  }, [open])

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.email.trim() || !form.password.trim()) return
    if (form.password.length < 6) { setError("La contrasena debe tener al menos 6 caracteres"); return }
    setSaving(true); setError("")
    try {
      const created = await api.admin.createUser({
        email: form.email.trim(),
        password: form.password,
        nombre: form.nombre.trim() || undefined,
        apellido: form.apellido.trim() || undefined,
        role: form.role,
      })
      toast.success("Usuario creado")
      onCreated(created)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo crear el usuario"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose() }}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila"><Shield className="size-5" /></span>
            Nuevo usuario
          </DialogTitle>
          <DialogDescription>Completa los datos del nuevo usuario.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">{error}</div>}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Nombre</label>
              <Input autoFocus value={form.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Juan" />
            </div>
            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Apellido</label>
              <Input value={form.apellido} onChange={(e) => set("apellido", e.target.value)} placeholder="Perez" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>Email <span className="text-bad">*</span></label>
            <Input type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="usuario@etiplast.com" />
          </div>

          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>Contrasena <span className="text-bad">*</span></label>
            <Input type="password" required minLength={6} value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="Minimo 6 caracteres" />
          </div>

          <div className="space-y-1.5">
            <label className={LABEL_CLASS}>Rol</label>
            <Select value={form.role} onChange={(e) => set("role", e.target.value)}>
              {roles.map((r) => <option key={r.clave} value={r.clave}>{r.nombre}</option>)}
            </Select>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving || !form.email.trim() || !form.password.trim()}>
              {saving && <Loader2 className="animate-spin" />}
              Crear usuario
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Dialog editar usuario
// ─────────────────────────────────────────────────────────────────────────────

function EditarUsuarioDialog({ user, onClose, onUpdated }: {
  user: UserAdmin
  onClose: () => void
  onUpdated: (user: UserAdmin) => void
}) {
  const [form, setForm] = useState({ nombre: user.nombre || "", apellido: user.apellido || "" })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setError("")
    try {
      const updated = await api.admin.updateUser(user.id, {
        nombre: form.nombre.trim() || undefined,
        apellido: form.apellido.trim() || undefined,
      })
      toast.success("Usuario actualizado")
      onUpdated(updated)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo actualizar el usuario"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !saving) onClose() }}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila"><Pencil className="size-5" /></span>
            Editar usuario
          </DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">{error}</div>}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Nombre</label>
              <Input autoFocus value={form.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Juan" />
            </div>
            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Apellido</label>
              <Input value={form.apellido} onChange={(e) => set("apellido", e.target.value)} placeholder="Perez" />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Dialog cambiar contraseña
// ─────────────────────────────────────────────────────────────────────────────

/** bcrypt sólo usa 72 BYTES: una «ñ» o una tilde ocupan 2. El backend lo rechaza
 *  igual; acá se avisa antes para no hacer esperar a nadie. */
const MAX_PASSWORD_BYTES = 72
const bytesDe = (s: string) => new TextEncoder().encode(s).length

function CambiarPasswordDialog({ user, onClose }: {
  user: UserAdmin
  onClose: () => void
}) {
  // El componente se desmonta al cerrar: la contraseña no queda en memoria.
  const [nueva, setNueva] = useState("")
  const [repetida, setRepetida] = useState("")
  const [visible, setVisible] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  const validar = (): string => {
    if (!nueva.trim() || nueva.length < 6) return "La contraseña debe tener al menos 6 caracteres"
    if (bytesDe(nueva) > MAX_PASSWORD_BYTES) return "La contraseña es demasiado larga: hasta 72 caracteres (menos si lleva ñ o tildes)"
    if (nueva !== repetida) return "Las dos contraseñas no son iguales"
    return ""
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problema = validar()
    if (problema) { setError(problema); return }
    setSaving(true); setError("")
    try {
      await api.admin.setPassword(user.id, nueva)
      toast.success(`Listo: ${user.nombre_completo} ya entra con la contraseña nueva`)
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo cambiar la contraseña"
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const inputClass = "pr-12 font-semibold"

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !saving) onClose() }}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lila-soft text-lila"><KeyRound className="size-5" /></span>
            Cambiar contraseña
          </DialogTitle>
          <DialogDescription>
            {user.nombre_completo} · {user.email}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="rounded-2xl bg-subtle px-4 py-3 text-sm font-medium text-foreground">
            La contraseña actual no se puede ver. Al guardar, la vieja deja de servir
            y el usuario entra con esta nueva. Pasásela en persona.
          </p>

          {error && <div role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-sm font-semibold text-bad">{error}</div>}

          <div className="space-y-1.5">
            <label htmlFor="password-nueva" className={LABEL_CLASS}>Contraseña nueva</label>
            <div className="relative">
              <Input
                id="password-nueva"
                autoFocus
                type={visible ? "text" : "password"}
                autoComplete="new-password"
                value={nueva}
                onChange={(e) => { setNueva(e.target.value); setError("") }}
                placeholder="Mínimo 6 caracteres"
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-foreground-2 hover:bg-card hover:text-foreground"
              >
                {visible ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password-repetida" className={LABEL_CLASS}>Repetila</label>
            <Input
              id="password-repetida"
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              value={repetida}
              onChange={(e) => { setRepetida(e.target.value); setError("") }}
              placeholder="La misma de arriba"
              className={inputClass}
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving || !nueva || !repetida}>
              {saving && <Loader2 className="animate-spin" />}
              Guardar contraseña
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
