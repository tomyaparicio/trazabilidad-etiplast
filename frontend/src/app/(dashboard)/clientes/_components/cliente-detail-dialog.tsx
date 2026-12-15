"use client"

import { useState, useEffect } from "react"
import { MarcaAgua } from "@/components/marca-agua"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente, ClienteProducto } from "@/types/database"
import {
  RazonSocialSelector, AVISO_RAZON_SOCIAL_PENDIENTE, type RazonSocialElegida,
} from "@/components/razon-social-selector"
import { Input } from "@/components/ui/input"
import {
  Pencil, Check, Loader2, AlertCircle, CheckCircle2, Trash2,
  Building2, MapPin, Phone, FileText, Hash, Truck, TriangleAlert,
  MessageCircle, Navigation, ChevronLeft, Tag, Users,
} from "lucide-react"
import { PresentacionesPanel } from "./presentaciones-panel"

// Ficha de cliente: hero + presentaciones (lista + detalle) + datos.
// En modo edición se muestran las pestañas con los campos.
// ─── Tabs ─────────────────────────────────────────────────────────────────────
const TABS = [
  { key: "general",    label: "General",      icon: Hash      },
  { key: "razon",      label: "Razón Social", icon: Building2 },
  { key: "ubicacion",  label: "Ubicación",    icon: MapPin    },
  { key: "contacto",   label: "Contacto",     icon: Phone     },
  { key: "transporte", label: "Transporte",   icon: Truck     },
  { key: "notas",      label: "Notas",        icon: FileText  },
] as const
type TabKey = typeof TABS[number]["key"]

// ─── Field card ───────────────────────────────────────────────────────────────
function FieldCard({
  label, value, fieldKey, editing, editData, onChange, type = "text", full = false,
}: {
  label: string; value?: string | number | null
  fieldKey: string; editing: boolean
  editData: Record<string, unknown>
  onChange: (k: string, v: string) => void
  type?: string; full?: boolean
}) {
  return (
    <div className={`flex flex-col gap-1.5 rounded-2xl bg-subtle px-4 py-4 ${full ? "col-span-full" : ""}`}>
      <p className="text-sm font-semibold text-foreground-2">{label}</p>
      {editing ? (
        <Input
          type={type}
          inputMode={type === "number" ? "numeric" : undefined}
          autoComplete="off"
          value={String(editData[fieldKey] ?? "")}
          onChange={(e) => onChange(fieldKey, e.target.value)}
          className="h-11 rounded-xl border-border bg-input text-base focus-visible:border-lila/50 focus-visible:ring-lila/20"
        />
      ) : (
        <p className="text-[1.0625rem] font-semibold leading-snug text-foreground">
          {value != null && String(value).trim() !== ""
            ? String(value)
            : <span className="font-normal text-muted-foreground">—</span>}
        </p>
      )}
    </div>
  )
}

// ─── Main dialog ──────────────────────────────────────────────────────────────
const CAMPOS_EDITABLES = [
  "id_cliente","marca","rubro","razon_social","razon_social_id",
  "cuit","telefono","domicilio","localidad","provincia","pais",
  "transporte","transporte_domicilio","transporte_localidad",
  "observaciones","latitud","longitud",
]

interface ClienteDetalleProps {
  cliente: Cliente | null
  onBack: () => void
  onUpdate: (updated: Cliente) => void
  onDelete?: (id: number) => void
}

export function ClienteDetalle({ cliente, onBack, onUpdate, onDelete }: ClienteDetalleProps) {
  const [tab, setTab] = useState<TabKey>("general")
  const [editing, setEditing] = useState(false)
  const [editData, setEditData] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<"success" | "error" | "">("")
  const [hermanas, setHermanas] = useState<{ id: number; id_cliente: number | null; marca: string | null }[]>([])
  const [productos, setProductos] = useState<ClienteProducto[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // Hay texto en el buscador de razón social pero ninguna elegida. Con el buscador
  // viejo se escribía «Isacer» sin elegirla y se guardaba igual «Megaton».
  const [rsPendiente, setRsPendiente] = useState(false)

  useEffect(() => { setProductos(cliente?.productos ?? []) }, [cliente?.id])

  useEffect(() => {
    if (!cliente?.razon_social_id || editing) { setHermanas([]); return }
    api.razonessociales.get(cliente.razon_social_id)
      .then((rs) => setHermanas(rs.marcas.filter((m) => m.id !== cliente.id)))
      .catch(() => setHermanas([]))
  }, [cliente?.razon_social_id, cliente?.id, editing])

  const handleDelete = async () => {
    if (!cliente || deleting) return
    setDeleting(true)
    try {
      await api.clientes.delete(cliente.id)
      onDelete?.(cliente.id)
      toast.success(`Cliente "${cliente.marca ?? ""}" eliminado`)
      onBack()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo eliminar el cliente")
    }
    finally { setDeleting(false) }
  }

  const startEditing = () => {
    if (!cliente) return
    const base: Record<string, unknown> = { ...cliente }
    CAMPOS_EDITABLES.forEach((c) => { if (!(c in base)) base[c] = null })
    setEditData(base); setEditing(true); setSaveMsg(""); setRsPendiente(false)
  }
  const cancelEditing = () => { setEditing(false); setRsPendiente(false); if (cliente) setEditData({ ...cliente }) }

  const handleSave = async () => {
    if (!cliente || saving) return
    // Lo escrito en la razón social no es una empresa elegida: guardar grabaría
    // otra cosa que la que se lee en pantalla. Se frena y se muestra el campo.
    // Vaciarlo del todo sí se puede (cliente sin razón social): eso no queda pendiente.
    if (rsPendiente) {
      setTab("razon")
      toast.error(AVISO_RAZON_SOCIAL_PENDIENTE)
      return
    }
    setSaving(true); setSaveMsg("")
    try {
      const numeric = ["id_cliente", "razon_social_id", "latitud", "longitud"]
      const updates: Record<string, unknown> = {}
      CAMPOS_EDITABLES.forEach((campo) => {
        const raw = editData[campo]
        let val = raw === undefined || raw === "" ? null : raw
        if (val !== null && numeric.includes(campo)) { const n = Number(val); val = Number.isNaN(n) ? null : n }
        updates[campo] = val
      })
      const updated = await api.clientes.update(cliente.id, updates) as Cliente
      onUpdate(updated)
      setEditData({ ...updated }); setEditing(false); setSaveMsg("success")
      toast.success("Cambios guardados")
      setTimeout(() => setSaveMsg(""), 3000)
    } catch (e) {
      setSaveMsg("error")
      toast.error(e instanceof Error && e.message ? e.message : "No se pudieron guardar los cambios")
    }
    finally { setSaving(false) }
  }

  const set = (key: string, val: string) => setEditData((p) => ({ ...p, [key]: val || null }))
  const d = editing ? editData : (cliente as Record<string, unknown> | null)

  // Acciones rápidas del hero (modo vista).
  const heroTel = cliente?.telefono ?? null
  const heroWa = heroTel ? heroTel.replace(/[\s\-()]/g, "").replace(/^0/, "54").replace(/^(?!\+)/, "54") : null
  const heroWaUrl = heroWa ? `https://wa.me/${heroWa}` : null
  const heroTelUrl = heroTel ? `tel:${heroTel.replace(/[^\d+]/g, "")}` : null
  const heroAddr = [cliente?.domicilio, cliente?.localidad, cliente?.provincia, "Argentina"].filter(Boolean)
  const heroMapsUrl = cliente?.latitud != null && cliente?.longitud != null
    ? `https://www.google.com/maps?q=${cliente.latitud},${cliente.longitud}`
    : heroAddr.length > 1
      ? `https://www.google.com/maps/search/${encodeURIComponent(heroAddr.join(", "))}`
      : null

  // Datos del cliente (grilla técnica bajo las presentaciones).
  const datos: { label: string; value: string | null }[] = cliente ? [
    { label: "Localidad",       value: cliente.localidad },
    { label: "Provincia",       value: cliente.provincia },
    { label: "País",            value: cliente.pais },
    { label: "CUIT",            value: cliente.cuit },
    { label: "Teléfono",        value: cliente.telefono },
    { label: "Domicilio",       value: cliente.domicilio },
    { label: "Transporte",      value: cliente.transporte },
    { label: "Dom. transporte", value: cliente.transporte_domicilio },
    { label: "Loc. transporte", value: cliente.transporte_localidad },
    { label: "Coordenadas",     value: cliente.latitud != null && cliente.longitud != null ? `${cliente.latitud}, ${cliente.longitud}` : null },
  ] : []

  const fieldProps = { editing, editData, onChange: set }

  // La razón social actual del cliente, entera (el N° que se ve es el de ella):
  // con la empresa en mano, borrar una letra y volver a escribirla recupera la
  // MISMA, en vez de quedar como texto suelto sin elegir.
  const rsActual: RazonSocialElegida | null = cliente?.razon_social_id != null
    ? {
        id: cliente.razon_social_id,
        razon_social: cliente.razon_social ?? "",
        cuit: cliente.cuit ?? null,
        numero: cliente.id_cliente ?? null,
      }
    : null

  // El buscador queda montado mientras se edita y sólo se oculta fuera de su
  // pestaña: si se desmontaba al cambiar de pestaña, lo escrito sin elegir se
  // borraba de la vista y al guardar no se veía qué faltaba.
  const buscadorRazonSocial = (
    <div className={tab === "razon" ? "mb-4" : "hidden"}>
      <div className="rounded-2xl bg-subtle px-4 py-4">
        <p className="mb-1.5 text-sm font-semibold text-foreground-2">Razón Social</p>
        <RazonSocialSelector
          compacto
          value={String(editData.razon_social ?? "")}
          valorRs={rsActual}
          onChange={(id, rs, cuit) => setEditData((prev) => ({
            ...prev, razon_social_id: id, razon_social: rs,
            // Sólo pisa el CUIT si la empresa tiene uno cargado: antes, elegir una
            // razón social sin CUIT borraba el que ya estaba escrito.
            ...(cuit ? { cuit } : {}),
          }))}
          onPendiente={setRsPendiente}
        />
      </div>
    </div>
  )

  const renderTab = () => {
    switch (tab) {
      case "general":
        return (
          <div className="grid grid-cols-3 gap-4">
            <FieldCard label="Marca"      fieldKey="marca"      value={d?.marca as string}      full {...fieldProps} />
            <FieldCard label="N° Cliente" fieldKey="id_cliente" value={d?.id_cliente as number} type="number" {...fieldProps} />
            <FieldCard label="Rubro"      fieldKey="rubro"      value={d?.rubro as string}       {...fieldProps} />
          </div>
        )
      case "razon":
        return (
          <div className="grid grid-cols-2 gap-4">
            {/* Editando, el buscador va arriba de esta grilla (ver buscadorRazonSocial). */}
            {!editing && (
              <FieldCard label="Razón Social" fieldKey="razon_social" value={d?.razon_social as string} full {...fieldProps} />
            )}
            <FieldCard label="CUIT" fieldKey="cuit" value={d?.cuit as string} {...fieldProps} />

            {!editing && hermanas.length > 0 && (
              <div className="col-span-full rounded-2xl bg-lila-soft px-4 py-4">
                <p className="mb-3 text-sm font-semibold text-lila">Otras marcas de esta razón social</p>
                <div className="flex flex-wrap gap-2">
                  {hermanas.map((m) => (
                    <span key={m.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-card text-[0.9375rem] text-foreground font-semibold">
                      {m.marca || `#${m.id_cliente}`}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      case "ubicacion": {
        const lat = d?.latitud as number | null
        const lng = d?.longitud as number | null
        const domicilio = d?.domicilio as string | null
        const localidad = d?.localidad as string | null
        const provincia = d?.provincia as string | null
        const addressParts = [domicilio, localidad, provincia, "Argentina"].filter(Boolean)
        const mapsUrl = lat != null && lng != null
          ? `https://www.google.com/maps?q=${lat},${lng}`
          : addressParts.length > 1
            ? `https://www.google.com/maps/search/${encodeURIComponent(addressParts.join(", "))}`
            : null
        // Mapa Google Maps embebido (sin API key vía maps.google.com)
        const gmEmbedUrl = lat != null && lng != null
          ? `https://maps.google.com/maps?q=${lat},${lng}&z=15&output=embed&hl=es`
          : addressParts.length > 1
            ? `https://maps.google.com/maps?q=${encodeURIComponent(addressParts.join(", "))}&output=embed&hl=es`
            : null
        return (
          <div className="grid grid-cols-3 gap-4">
            <FieldCard label="Domicilio" fieldKey="domicilio" value={domicilio} full {...fieldProps} />
            <FieldCard label="Localidad" fieldKey="localidad" value={localidad} {...fieldProps} />
            <FieldCard label="Provincia" fieldKey="provincia" value={provincia} {...fieldProps} />
            <FieldCard label="País"      fieldKey="pais"      value={d?.pais as string} {...fieldProps} />
            <FieldCard label="Latitud"   fieldKey="latitud"   value={lat}  type="number" {...fieldProps} />
            <FieldCard label="Longitud"  fieldKey="longitud"  value={lng}  type="number" {...fieldProps} />
            {!editing && gmEmbedUrl && (
              <div className="col-span-full rounded-xl overflow-hidden border border-border shadow-sm relative group">
                <iframe
                  src={gmEmbedUrl}
                  width="100%"
                  height="300"
                  style={{ border: 0, display: "block" }}
                  loading="lazy"
                  title="Mapa de ubicación"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
                {/* Botón que abre Google Maps al hacer clic */}
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute bottom-3 right-3 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-background/90 backdrop-blur-sm border border-border text-sm font-semibold text-foreground hover:bg-background shadow-lg transition-all opacity-0 group-hover:opacity-100"
                  >
                    <Navigation className="w-4 h-4 text-ok" />
                    Abrir en Google Maps
                  </a>
                )}
              </div>
            )}
          </div>
        )
      }
      case "contacto": {
        const tel = d?.telefono as string | null
        // Normalizar número: quitar espacios, guiones, paréntesis y agregar código Argentina si no empieza con +
        const waNumber = tel ? tel.replace(/[\s\-\(\)]/g, "").replace(/^0/, "54").replace(/^(?!\+)/, "54") : null
        const waUrl = waNumber ? `https://wa.me/${waNumber}` : null
        return (
          <div className="grid grid-cols-3 gap-4">
            <div className="relative">
              <FieldCard label="Teléfono" fieldKey="telefono" value={tel} {...fieldProps} />
              {!editing && waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute top-3 right-3 flex items-center gap-1 text-sm font-bold text-ok hover:brightness-110 transition-colors"
                >
                  <MessageCircle className="w-3 h-3" />WhatsApp
                </a>
              )}
            </div>
          </div>
        )
      }
      case "transporte": {
        const transp = d?.transporte as string | null
        const transpDom = d?.transporte_domicilio as string | null
        const transpLoc = d?.transporte_localidad as string | null
        const transpParts = [transpDom, transpLoc, "Argentina"].filter(Boolean)
        const transpMapsUrl = transpParts.length > 1
          ? `https://www.google.com/maps/search/${encodeURIComponent(transpParts.join(", "))}`
          : null
        const transpEmbedUrl = transpParts.length > 1
          ? `https://maps.google.com/maps?q=${encodeURIComponent(transpParts.join(", "))}&output=embed&hl=es`
          : null
        return (
          <div className="grid grid-cols-3 gap-4">
            <FieldCard label="Empresa de Transporte" fieldKey="transporte"           value={transp}    full {...fieldProps} />
            <FieldCard label="Domicilio"              fieldKey="transporte_domicilio" value={transpDom} full {...fieldProps} />
            <FieldCard label="Localidad"              fieldKey="transporte_localidad" value={transpLoc}      {...fieldProps} />
            {!editing && transpEmbedUrl && (
              <div className="col-span-full rounded-xl overflow-hidden border border-border shadow-sm relative group">
                <iframe
                  src={transpEmbedUrl}
                  width="100%"
                  height="280"
                  style={{ border: 0, display: "block" }}
                  loading="lazy"
                  title="Mapa de transporte"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
                {transpMapsUrl && (
                  <a
                    href={transpMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="absolute bottom-3 right-3 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-background/90 backdrop-blur-sm border border-border text-sm font-semibold text-foreground hover:bg-background shadow-lg transition-all opacity-0 group-hover:opacity-100"
                  >
                    <Navigation className="w-4 h-4 text-ok" />
                    Abrir en Google Maps
                  </a>
                )}
              </div>
            )}
          </div>
        )
      }
      case "notas":
        return (
          <div className="grid grid-cols-1 gap-4">
            <FieldCard label="Observaciones" fieldKey="observaciones" value={d?.observaciones as string} {...fieldProps} />
          </div>
        )
    }
  }


  // Botones blancos del hero (WhatsApp / Llamar / Mapa).
  const heroBtn = "inline-flex h-12 items-center gap-2 rounded-full bg-white px-5 text-base font-bold text-[#1D206B] transition hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#292D96] sm:px-[1.375rem]"
  const heroIcon = "h-[1.125rem] w-[1.125rem] text-[#292D96]"
  const pillBtn = "inline-flex h-12 items-center gap-2 rounded-full px-5 text-base font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila disabled:opacity-50"

  return (
    <div className="min-h-full w-full overflow-y-auto bg-background pb-12 pt-4">
      <div className="mx-auto box-content flex max-w-[1840px] flex-col gap-5 px-4 sm:px-8 lg:px-12 min-[87.5rem]:px-[4.375rem]">
        {/* ── Fila superior: volver + acciones ── */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 inline-flex h-11 items-center gap-1.5 rounded-full px-2 text-base font-semibold text-foreground-2 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila"
          >
            <ChevronLeft className="h-5 w-5" /> Volver a clientes
          </button>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2 rounded-3xl bg-card p-2 pl-4 shadow-card">
                <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-bad">
                  <TriangleAlert className="h-4 w-4" />
                  ¿Eliminar &ldquo;{cliente?.marca}&rdquo;?
                </span>
                <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting}
                  className={`${pillBtn} h-11 border border-border bg-transparent text-foreground hover:bg-subtle`}>
                  Cancelar
                </button>
                <button type="button" onClick={handleDelete} disabled={deleting}
                  className={`${pillBtn} h-11 bg-bad text-white hover:brightness-110`}>
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Eliminar
                </button>
              </div>
            ) : (
              <>
                {saveMsg === "success" && (
                  <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-ok">
                    <CheckCircle2 className="h-4 w-4" />Guardado
                  </span>
                )}
                {saveMsg === "error" && (
                  <span className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-bad">
                    <AlertCircle className="h-4 w-4" />Error
                  </span>
                )}
                {!editing ? (
                  <>
                    <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Eliminar cliente"
                      className="grid h-12 w-12 place-items-center rounded-full bg-card text-bad shadow-card transition-colors hover:bg-bad-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila">
                      <Trash2 className="h-5 w-5" />
                    </button>
                    <button type="button" onClick={startEditing}
                      className={`${pillBtn} bg-primary text-primary-foreground hover:brightness-110`}>
                      <Pencil className="h-4 w-4" />Editar
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={cancelEditing}
                      className={`${pillBtn} border border-border bg-card text-foreground shadow-card hover:bg-subtle`}>
                      Cancelar
                    </button>
                    <button type="button" onClick={handleSave} disabled={saving}
                      className={`${pillBtn} bg-primary text-primary-foreground hover:brightness-110`}>
                      {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Guardar
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* ── Hero (mismo azul en claro y oscuro) ── */}
        <div className="relative isolate flex flex-col gap-4 overflow-hidden rounded-3xl bg-hero p-6 text-white sm:gap-[1.125rem] sm:px-[2.125rem] sm:py-[1.875rem]">
          <MarcaAgua />
          <p className="text-[0.9375rem] font-semibold text-white/[0.82]">Ficha de cliente</p>

          <div className="flex items-center gap-4 sm:gap-[1.375rem]">
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-white font-display text-[1.875rem] font-bold text-[#1D206B] sm:h-[5.75rem] sm:w-[5.75rem] sm:text-[2.625rem]">
              {String(d?.marca || "?")[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="break-words font-display text-[2.125rem] font-bold leading-[1.05] text-white sm:text-[3.25rem]">
                {String(d?.marca || "—")}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-2">
                <p className="font-mono text-lg text-white/90">Cliente #{cliente?.id_cliente}</p>
                {cliente?.rubro && (
                  <span className="inline-flex h-8 items-center gap-[0.4375rem] rounded-full bg-white/[0.16] px-3.5 text-[0.9375rem] font-semibold">
                    <Tag className="h-4 w-4" aria-hidden="true" />{cliente.rubro}
                  </span>
                )}
              </div>
            </div>
          </div>

          {!editing && (
            <>
              {(cliente?.razon_social || cliente?.transporte) && (
                <div className="flex flex-wrap gap-x-7 gap-y-2 text-lg font-medium">
                  {cliente?.razon_social && (
                    <span className="inline-flex min-w-0 items-center gap-2.5">
                      <Building2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span className="break-words">{cliente.razon_social}</span>
                    </span>
                  )}
                  {cliente?.transporte && (
                    <span className="inline-flex min-w-0 items-center gap-2.5">
                      <Truck className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span className="break-words">Transp. {cliente.transporte}</span>
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                {heroWaUrl ? (
                  <a href={heroWaUrl} target="_blank" rel="noopener noreferrer" className={heroBtn}>
                    <MessageCircle className={heroIcon} /> WhatsApp
                  </a>
                ) : (
                  <button type="button" onClick={() => { startEditing(); setTab("contacto") }} title="Sin teléfono cargado — clic para agregar" className={heroBtn}>
                    <MessageCircle className={heroIcon} /> WhatsApp
                  </button>
                )}
                {heroTelUrl ? (
                  <a href={heroTelUrl} className={heroBtn}>
                    <Phone className={heroIcon} /> Llamar
                  </a>
                ) : (
                  <button type="button" onClick={() => { startEditing(); setTab("contacto") }} title="Sin teléfono cargado — clic para agregar" className={heroBtn}>
                    <Phone className={heroIcon} /> Llamar
                  </button>
                )}
                {heroMapsUrl ? (
                  <a href={heroMapsUrl} target="_blank" rel="noopener noreferrer" className={heroBtn}>
                    <Navigation className={heroIcon} /> Mapa
                  </a>
                ) : (
                  <button type="button" onClick={() => { startEditing(); setTab("ubicacion") }} title="Sin coordenadas — clic para agregar" className={heroBtn}>
                    <Navigation className={heroIcon} /> Mapa
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {editing ? (
          <div className="rounded-3xl bg-card p-5 shadow-card sm:p-7">
            {/* ── Tabs de edición ── */}
            <div className="mb-6 flex items-center gap-1.5 overflow-x-auto border-b border-border pb-3">
              {TABS.map(({ key, label, icon: Icon }) => {
                const isActive = tab === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    aria-current={isActive ? "true" : undefined}
                    className={`flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila ${
                      isActive
                        ? "bg-lila-soft text-lila"
                        : "text-foreground-2 hover:bg-subtle hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={2} />
                    {label}
                  </button>
                )
              })}
            </div>
            {buscadorRazonSocial}
            {renderTab()}
          </div>
        ) : (
          <>
            {/* ── Presentaciones (protagonista) ── */}
            {cliente && (
              <PresentacionesPanel clienteId={cliente.id} productos={productos} onProductosChange={setProductos} />
            )}

            {/* ── Datos del cliente ── */}
            <section aria-labelledby="datos-titulo" className="rounded-3xl bg-card p-6 shadow-card">
              <div className="mb-5 flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-subtle text-foreground-2">
                  <Users className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />
                </span>
                <h2 id="datos-titulo" className="font-display text-2xl font-bold text-foreground">Datos del cliente</h2>
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-5">
                {datos.map((f) => (
                  <div key={f.label} className="min-w-0">
                    <dt className="text-sm text-muted-foreground">{f.label}</dt>
                    <dd className="mt-1 break-words text-[1.0625rem] font-semibold text-foreground">
                      {f.value || <span className="font-normal text-muted-foreground">—</span>}
                    </dd>
                  </div>
                ))}
              </dl>
              {cliente?.observaciones && (
                <div className="mt-5 rounded-[1.25rem] bg-subtle px-5 py-[1.125rem]">
                  <p className="text-sm font-semibold text-muted-foreground">Observaciones</p>
                  <p className="mt-1 text-base leading-relaxed text-foreground">{cliente.observaciones}</p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
