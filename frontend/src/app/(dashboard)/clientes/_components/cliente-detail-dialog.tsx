"use client"

import { useState, useEffect, useRef } from "react"
import { MarcaAgua } from "@/components/marca-agua"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente, ClienteProducto } from "@/types/database"
import {
  RazonSocialSelector, AVISO_RAZON_SOCIAL_PENDIENTE, type RazonSocialElegida,
} from "@/components/razon-social-selector"
import { AvisoCuit } from "@/components/aviso-cuit"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import {
  Pencil, Check, Loader2, Trash2,
  Building2, MapPin, Phone, FileText, Hash, Truck,
  MessageCircle, Navigation, ChevronLeft, Tag, type LucideIcon,
} from "lucide-react"
import { usePermisos } from "@/components/permisos-provider"
import { FotoMarca } from "./foto-marca"
import { PresentacionesPanel } from "./presentaciones-panel"

// Ficha de cliente: hero (con los datos del cliente) + presentaciones (lista + detalle).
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
  const { can } = usePermisos()
  const puedeEditar = can("clientes:editar")
  const puedeBorrar = can("clientes:borrar")
  const raizRef = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<TabKey>("general")
  const [editing, setEditing] = useState(false)
  const [editData, setEditData] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  const [hermanas, setHermanas] = useState<{ id: number; id_cliente: number | null; marca: string | null }[]>([])
  const [productos, setProductos] = useState<ClienteProducto[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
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
    if (!cliente) return
    // Si falla, el aviso de confirmación muestra el motivo y queda abierto.
    await api.clientes.delete(cliente.id)
    onDelete?.(cliente.id)
    toast.success(`Cliente «${cliente.marca ?? ""}» borrado`)
    onBack()
  }

  const startEditing = () => {
    if (!cliente) return
    const base: Record<string, unknown> = { ...cliente }
    CAMPOS_EDITABLES.forEach((c) => { if (!(c in base)) base[c] = null })
    setEditData(base); setEditing(true); setRsPendiente(false)
    // «Editar» está al pie de la tarjeta y al tocarlo la página se rearma: se
    // vuelve arriba para que Guardar y el primer campo queden a la vista.
    raizRef.current?.scrollIntoView({ block: "start" })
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
    setSaving(true)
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
      setEditData({ ...updated }); setEditing(false)
      toast.success("Cambios guardados")
    } catch (e) {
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

  // Datos del cliente, en su columna: lo principal en grande y el resto abajo.
  // `corto`: en el celular van dos por fila. Las coordenadas no se muestran: las usa
  // el botón «Mapa» y se cargan en Editar → Ubicación.
  const junto = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(", ") || null
  const datos: { icono: LucideIcon; label: string; valor: string | null; detalle?: string | null; corto?: boolean }[] = cliente ? [
    cliente.domicilio
      ? { icono: MapPin, label: "Dirección", valor: cliente.domicilio, detalle: junto(cliente.localidad, cliente.provincia, cliente.pais) }
      : { icono: MapPin, label: "Dirección", valor: junto(cliente.localidad, cliente.provincia), detalle: cliente.pais },
    { icono: Phone, label: "Teléfono", valor: cliente.telefono, corto: true },
    { icono: Hash, label: "CUIT", valor: cliente.cuit, corto: true },
    { icono: Truck, label: "Transporte", valor: cliente.transporte, detalle: junto(cliente.transporte_domicilio, cliente.transporte_localidad) },
    ...(cliente.observaciones
      ? [{ icono: FileText, label: "Observaciones", valor: cliente.observaciones }]
      : []),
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FieldCard label="Marca"      fieldKey="marca"      value={d?.marca as string}      full {...fieldProps} />
            <FieldCard label="N° Cliente" fieldKey="id_cliente" value={d?.id_cliente as number} type="number" {...fieldProps} />
            <FieldCard label="Rubro"      fieldKey="rubro"      value={d?.rubro as string}       {...fieldProps} />
          </div>
        )
      case "razon":
        return (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Editando, el buscador va arriba de esta grilla (ver buscadorRazonSocial). */}
            {!editing && (
              <FieldCard label="Razón Social" fieldKey="razon_social" value={d?.razon_social as string} full {...fieldProps} />
            )}
            <FieldCard label="CUIT" fieldKey="cuit" value={d?.cuit as string} {...fieldProps} />
            {editing && (
              <div className="col-span-full empty:hidden">
                <AvisoCuit cuit={String(d?.cuit ?? "")} propiaId={d?.razon_social_id as number | null} consejo="Si es la misma empresa, elegila en Razón Social." />
              </div>
            )}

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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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


  // Acciones del bloque azul (WhatsApp / Llamar / Mapa): círculo blanco con su nombre abajo.
  const accionBtn = "group flex min-w-20 flex-col items-center gap-1.5 rounded-2xl text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-brand"
  const accionIcono = "grid size-14 place-items-center rounded-full bg-white text-brand transition-transform group-hover:scale-105 [&>svg]:size-6"
  // Editar / Borrar y, editando, Guardar / Cancelar: siempre de a dos, dentro del azul.
  const azulBtn = "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full px-5 text-lg font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand disabled:opacity-60 [&>svg]:size-5"
  const azulLleno = `${azulBtn} bg-white text-brand hover:bg-white/90`
  const azulSuave = `${azulBtn} bg-white/15 text-white hover:bg-white/25`

  return (
    <div ref={raizRef} className="min-h-full w-full overflow-y-auto bg-background pb-12 pt-4">
      <div className="mx-auto box-content flex max-w-[1840px] flex-col gap-5 px-4 sm:px-8 lg:px-12 min-[87.5rem]:px-[4.375rem]">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 inline-flex h-11 items-center gap-1.5 self-start rounded-full px-2 text-base font-semibold text-foreground-2 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lila"
        >
          <ChevronLeft className="h-5 w-5" /> Volver a clientes
        </button>

        {/* El cliente en una columna al costado y sus presentaciones en el resto. En
            celular y tablet, y al editar, va uno abajo del otro. */}
        <div className={editing ? "flex flex-col gap-5" : "grid grid-cols-1 gap-5 lg:grid-cols-[21rem_minmax(0,1fr)] lg:items-start xl:grid-cols-[25rem_minmax(0,1fr)]"}>
          {/* ── Cliente (mismo azul en claro y oscuro) ── */}
          <div className="relative isolate overflow-clip rounded-3xl bg-hero p-5 text-white sm:p-7 lg:p-6">
            {/* En la columna va arriba, detrás de la foto, para no quedar detrás de los datos. */}
            <MarcaAgua className={editing ? "" : "lg:bottom-auto! lg:top-0! lg:h-[18rem]! lg:[transform:translate(34%,-22%)]!"} />

            <div className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-5 sm:gap-x-7 ${editing ? "" : "lg:flex lg:flex-col lg:gap-y-4 lg:text-center"}`}>
              {cliente && (
                <FotoMarca
                  clienteId={cliente.id}
                  marca={cliente.marca}
                  fotoUrl={cliente.foto_url}
                  onCambio={(foto_url) => onUpdate({ ...cliente, foto_url })}
                />
              )}

              <div className="min-w-0 lg:max-w-full">
                {/* Una palabra larga no entra en la columna (ni al lado de la foto, en el celular) a tamaño completo: se partía al medio. */}
                <h1 className={`break-words font-display font-bold leading-[1.1] text-white max-sm:hyphens-auto lg:text-balance ${/\S{13,}/.test(String(d?.marca ?? "")) ? "text-[1.375rem] sm:text-[2.25rem] lg:text-[1.875rem]" : "text-[1.75rem] sm:text-[2.5rem]"}`}>
                  {String(d?.marca || "—")}
                </h1>
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 ${editing ? "" : "lg:justify-center"}`}>
                  {cliente?.id_cliente != null && (
                    <p className="text-lg font-semibold text-white">Cliente N.º {cliente.id_cliente}</p>
                  )}
                  {cliente?.rubro && (
                    <span className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white/[0.16] px-3.5 text-base font-semibold">
                      <Tag className="size-[1.125rem]" aria-hidden="true" />{cliente.rubro}
                    </span>
                  )}
                </div>
                {!editing && cliente?.razon_social && (
                  <p className="mt-2.5 break-words text-lg font-medium leading-snug lg:text-balance">
                    <Building2 className="mr-2 inline size-5 align-[-0.2em]" aria-hidden="true" />{cliente.razon_social}
                  </p>
                )}
              </div>

              {!editing && (
                <div className="col-span-2 flex justify-around sm:justify-start sm:gap-6 lg:w-full lg:justify-center lg:gap-4">
                  {heroWaUrl ? (
                    <a href={heroWaUrl} target="_blank" rel="noopener noreferrer" className={accionBtn}>
                      <span className={accionIcono}><MessageCircle aria-hidden="true" /></span>WhatsApp
                    </a>
                  ) : (
                    <button type="button" onClick={() => { startEditing(); setTab("contacto") }} title="Sin teléfono cargado — clic para agregar" className={accionBtn}>
                      <span className={accionIcono}><MessageCircle aria-hidden="true" /></span>WhatsApp
                    </button>
                  )}
                  {heroTelUrl ? (
                    <a href={heroTelUrl} className={accionBtn}>
                      <span className={accionIcono}><Phone aria-hidden="true" /></span>Llamar
                    </a>
                  ) : (
                    <button type="button" onClick={() => { startEditing(); setTab("contacto") }} title="Sin teléfono cargado — clic para agregar" className={accionBtn}>
                      <span className={accionIcono}><Phone aria-hidden="true" /></span>Llamar
                    </button>
                  )}
                  {heroMapsUrl ? (
                    <a href={heroMapsUrl} target="_blank" rel="noopener noreferrer" className={accionBtn}>
                      <span className={accionIcono}><Navigation aria-hidden="true" /></span>Mapa
                    </a>
                  ) : (
                    <button type="button" onClick={() => { startEditing(); setTab("ubicacion") }} title="Sin coordenadas — clic para agregar" className={accionBtn}>
                      <span className={accionIcono}><Navigation aria-hidden="true" /></span>Mapa
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* ── Sus datos ── */}
            {!editing && (
              <dl aria-label="Datos del cliente" className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-4 rounded-[1.25rem] bg-black/25 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-1">
                {datos.map(({ icono: Icono, label, valor, detalle, corto }) => (
                  <div key={label} className={`min-w-0 ${corto ? "" : "col-span-2 lg:col-span-1"}`}>
                    <dt className="flex items-center gap-2 text-base font-semibold text-white/80">
                      <Icono className="size-[1.125rem] shrink-0" aria-hidden="true" />{label}
                    </dt>
                    <dd className={`mt-0.5 break-words text-lg leading-snug text-white lg:text-xl lg:leading-snug ${label === "Observaciones" ? "font-medium lg:text-lg" : "font-bold"}`}>
                      {valor || <span className="font-medium text-white/70">Sin cargar</span>}
                    </dd>
                    {detalle && <dd className="mt-0.5 break-words text-base font-medium text-white/85">{detalle}</dd>}
                  </div>
                ))}
              </dl>
            )}

            {editing ? (
              <div className="mt-5 flex gap-3 sm:max-w-[26rem]">
                <button type="button" onClick={handleSave} disabled={saving} className={azulLleno}>
                  {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}Guardar
                </button>
                <button type="button" onClick={cancelEditing} disabled={saving} className={azulSuave}>Cancelar</button>
              </div>
            ) : (puedeEditar || puedeBorrar) && (
              <div className="mt-4 flex gap-3 sm:max-lg:max-w-[26rem]">
                {puedeEditar && (
                  <button type="button" onClick={startEditing} className={azulLleno}>
                    <Pencil aria-hidden="true" />Editar
                  </button>
                )}
                {puedeBorrar && (
                  <button type="button" onClick={() => setConfirmDelete(true)} className={azulSuave}>
                    <Trash2 aria-hidden="true" />Borrar
                  </button>
                )}
              </div>
            )}
          </div>

          {editing ? (
            <div className="rounded-3xl bg-card p-5 shadow-card sm:p-7">
              {/* ── Tabs de edición ── */}
              <div className="mb-6 sin-barra flex items-center gap-1.5 overflow-x-auto border-b border-border pb-3">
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
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`¿Borrar «${cliente?.marca ?? "este cliente"}»?`}
        description="Se borran también sus presentaciones, órdenes de trabajo, remitos y cobranzas. Las facturas y los presupuestos quedan."
        confirmLabel="Borrar"
        onConfirm={handleDelete}
      />
    </div>
  )
}
