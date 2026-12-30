"use client"

/**
 * Alta de cliente por PASOS (wizard).
 * Diseño aprobado: 5 pasos con letras grandes para usuarios mayores,
 * una pregunta por pantalla, trío de envase destacado y paso final de
 * revisión antes de crear. Header hero azul + progreso con acento dorado.
 */

import { useCallback, useState, useEffect, useRef } from "react"
import { MarcaAgua } from "@/components/marca-agua"
import { toast } from "sonner"
import { api } from "@/lib/api"
import type { Cliente, Filtros } from "@/types/database"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import {
  RazonSocialSelector, AVISO_RAZON_SOCIAL_PENDIENTE, type RazonSocialElegida,
} from "@/components/razon-social-selector"
import { AvisoCuit } from "@/components/aviso-cuit"
import {
  Loader2, X, Check, ChevronLeft, ChevronRight, Lightbulb,
  Building2, MapPin, Phone, Package, ClipboardCheck,
  type LucideIcon,
} from "lucide-react"

// ── Campos que viajan al backend (alta plana) ────────────────────────────────
const CAMPOS_INSERT = [
  "id_cliente","marca","rubro","razon_social","razon_social_id","domicilio","localidad","provincia","pais",
  "cuit","telefono","producto","volumen_cantidad","volumen_unidad","lamina","muestra","alto","cilindro","cierre",
  "envase","envase_codificado","ubicacion","observaciones","transporte","transporte_domicilio","transporte_localidad",
]

const INITIAL_FORM: Record<string, string | number | null> = {
  id_cliente: "", marca: "", rubro: "", razon_social: "", razon_social_id: null,
  domicilio: "", localidad: "", provincia: "", pais: "Argentina",
  cuit: "", telefono: "",
  producto: "", volumen_cantidad: "", volumen_unidad: "", lamina: "", muestra: "",
  alto: "", cilindro: "", cierre: "",
  envase: "", envase_codificado: "", ubicacion: "",
  observaciones: "", transporte: "", transporte_domicilio: "", transporte_localidad: "",
}

// ── Pasos del wizard ─────────────────────────────────────────────────────────
const PASOS: { key: string; label: string; pregunta: string; sub: string; icon: LucideIcon }[] = [
  { key: "cliente",      label: "Cliente",      pregunta: "¿Quién es el cliente?",     sub: "Lo mínimo para arrancar: la marca. El resto se puede completar después.", icon: Building2 },
  { key: "ubicacion",    label: "Ubicación",    pregunta: "¿Dónde está?",              sub: "Domicilio y localización del cliente.",                                    icon: MapPin },
  { key: "contacto",     label: "Contacto",     pregunta: "¿Cómo lo contactamos?",     sub: "Teléfono, transporte con el que trabaja y notas.",                         icon: Phone },
  { key: "presentacion", label: "Presentación", pregunta: "¿Qué le producimos?",       sub: "La primera presentación. Después podés agregar más desde la ficha.",       icon: Package },
  { key: "revisar",      label: "Revisar",      pregunta: "Revisá y creá",             sub: "Un vistazo final. Tocá “Editar” en una tarjeta para volver a ese paso.",   icon: ClipboardCheck },
]

/** Razón social con la que arranca el alta, cuando se entra desde su ficha
 *  ("Agregar marca"). Preseleccionarla es lo que evita que el usuario intente
 *  crear una segunda razón social con el mismo N° de cliente. */
export type RazonSocialInicial = {
  id: number
  razon_social: string
  cuit?: string | null
  numero?: number | null
}

interface ClienteNuevoDialogProps {
  open: boolean
  onClose: () => void
  onCreated: (cliente: Cliente) => void
  filtros: Filtros
  razonSocialInicial?: RazonSocialInicial | null
}

// ── Bloques de UI reutilizables ──────────────────────────────────────────────
const LABEL_CLS = "block text-[0.9375rem] font-semibold text-foreground-2 mb-2"
const INPUT_CLS = "h-14 text-[1.0625rem] font-semibold placeholder:font-normal"

function Etiqueta({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <label className={LABEL_CLS}>
      {children}
      {hint && <span className="ml-1.5 font-medium text-muted-foreground">· {hint}</span>}
    </label>
  )
}

export function ClienteNuevoDialog({ open, onClose, onCreated, filtros, razonSocialInicial }: ClienteNuevoDialogProps) {
  // Formulario inicial, ya con la razón social si se entró desde su ficha. El N°
  // de cliente sale de la entidad legal: lo comparten todas sus marcas.
  const formInicial = useCallback((): Record<string, string | number | null> => (
    razonSocialInicial
      ? {
          ...INITIAL_FORM,
          razon_social_id: razonSocialInicial.id,
          razon_social:    razonSocialInicial.razon_social,
          cuit:            razonSocialInicial.cuit ?? null,
          ...(razonSocialInicial.numero != null ? { id_cliente: razonSocialInicial.numero } : {}),
        }
      : { ...INITIAL_FORM }
  ), [razonSocialInicial])

  const [paso, setPaso] = useState(0)
  // Dirección del último movimiento: avanzar → entra desde la derecha; volver → desde la izquierda.
  const [dir, setDir] = useState<1 | -1>(1)
  const [formData, setFormData] = useState<Record<string, string | number | null>>(formInicial)
  // Lo que la empresa elegida completó sola (CUIT y datos de sus otras marcas),
  // con el valor que puso. Al cambiar o soltar la empresa se saca lo que siga
  // igual: si no, la marca se guardaba con el CUIT o la dirección de otra.
  const autoInicial = useCallback((): Record<string, string> =>
    razonSocialInicial?.cuit ? { cuit: razonSocialInicial.cuit } : {}, [razonSocialInicial])
  const autocompletado = useRef<Record<string, string>>(autoInicial())
  // La empresa elegida entera: el buscador se vuelve a montar cada vez que se
  // vuelve a este paso, y con sólo el nombre no podía recuperar la misma.
  const empresaInicial = useCallback((): RazonSocialElegida | null => razonSocialInicial
    ? { id: razonSocialInicial.id, razon_social: razonSocialInicial.razon_social,
        cuit: razonSocialInicial.cuit ?? null, numero: razonSocialInicial.numero ?? null }
    : null, [razonSocialInicial])
  const [empresaElegida, setEmpresaElegida] = useState<RazonSocialElegida | null>(empresaInicial)
  // Hay texto en el buscador de razón social pero ninguna elegida: en pantalla se
  // lee una empresa y el alta saldría sin razón social.
  const [rsPendiente, setRsPendiente] = useState(false)
  const [saving, setSaving] = useState(false)
  // Envase fuera del catálogo → input libre en lugar del select.
  const [envaseLibre, setEnvaseLibre] = useState(false)

  const irA = (n: number) => {
    setDir(n >= paso ? 1 : -1)
    setPaso(n)
  }

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFormData((prev) => ({ ...prev, [k]: e.target.value || null }))
  const val = (k: string) => String(formData[k] ?? "")

  /** Trae lo que las otras marcas de la empresa ya comparten (domicilio,
   *  teléfono, transporte) y completa SÓLO los campos vacíos: lo que el usuario
   *  ya escribió no se pisa nunca. */
  const precargarDeLaEmpresa = useCallback(async (rsId: number) => {
    try {
      const d = await api.razonessociales.get(rsId)
      const comunes = (d as { datos_comunes?: Record<string, string | null> }).datos_comunes
      if (!comunes) return
      setFormData((prev) => {
        // Llegó tarde: mientras cargaba, eligió otra empresa o la soltó.
        if (prev.razon_social_id !== rsId) return prev
        const copiados: string[] = []
        const siguiente = { ...prev }
        for (const [campo, valor] of Object.entries(comunes)) {
          if (!valor) continue
          if (String(prev[campo] ?? "").trim() !== "") continue   // ya lo escribió
          if (campo === "pais" && String(prev.pais ?? "") === "Argentina") continue
          siguiente[campo] = valor
          autocompletado.current[campo] = valor
          copiados.push(campo)
        }
        if (copiados.length) {
          toast.success(`Se completaron ${copiados.length} dato(s) de las otras marcas de esta empresa`)
        }
        return siguiente
      })
    } catch {
      // Si falla, el alta sigue: es una ayuda, no un requisito.
    }
  }, [])
  const filled = (k: string) => val(k).trim() !== ""

  const handleOpen = (isOpen: boolean) => {
    if (!isOpen) {
      onClose()
      setFormData(formInicial())
      autocompletado.current = autoInicial()
      setEmpresaElegida(empresaInicial())
      setRsPendiente(false)
      setPaso(0)
      setEnvaseLibre(false)
    }
  }

  // La marca es obligatoria: se valida al salir del paso 1 y al crear.
  const marcaOk = () => {
    if (String(formData.marca ?? "").trim()) return true
    toast.error("La marca es obligatoria")
    setPaso(0)
    return false
  }

  // Texto escrito en la razón social sin elegir ninguna: antes el cliente se creaba
  // sin razón social y en silencio. Se frena en el paso 1 hasta que la elija de la
  // lista, la cree o borre el texto (un cliente sin razón social sí se permite).
  const razonSocialOk = () => {
    if (!rsPendiente) return true
    toast.error(AVISO_RAZON_SOCIAL_PENDIENTE)
    setPaso(0)
    return false
  }

  const avanzar = () => {
    if (paso === 0 && (!marcaOk() || !razonSocialOk())) return
    irA(Math.min(paso + 1, PASOS.length - 1))
  }

  const handleSave = async () => {
    if (saving || !marcaOk() || !razonSocialOk()) return
    setSaving(true)
    try {
      const numericFields = ["id_cliente", "alto", "cilindro", "cierre", "volumen_cantidad", "razon_social_id"]
      const insert: Record<string, unknown> = {}
      CAMPOS_INSERT.forEach((campo) => {
        let v = formData[campo] ?? null
        if (v === "" || v === null) {
          if (campo === "pais") insert[campo] = "Argentina"
          return
        }
        if (numericFields.includes(campo)) v = Number(v)
        insert[campo] = v
      })
      if (!("id_cliente" in insert) || insert.id_cliente === "") delete insert.id_cliente

      const created = await api.clientes.create(insert)
      onCreated(created as Cliente)
      toast.success("Cliente creado correctamente")
      handleOpen(false)
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "No se pudo crear el cliente")
    } finally {
      setSaving(false)
    }
  }

  const esUltimo = paso === PASOS.length - 1
  const { pregunta, sub } = PASOS[paso]

  // Al cambiar de paso, el cuerpo vuelve arriba (el contenido nuevo anima con eti-emerge).
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [paso])

  // Resumen: "valor o —" con estilo apagado para vacíos.
  const Sum = ({ children, vacio }: { children?: React.ReactNode; vacio?: boolean }) => (
    <span className={`text-right text-[1.0625rem] font-bold ${vacio ? "text-muted-foreground font-semibold" : "text-foreground"}`}>
      {children}
    </span>
  )
  const sumVal = (k: string) => (filled(k) ? <Sum>{val(k)}</Sum> : <Sum vacio>—</Sum>)

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent showCloseButton={false} className="flex max-h-[92dvh] w-[95vw] max-w-[1080px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1080px]">

        {/* ── Header hero + stepper ── */}
        <div className="relative isolate shrink-0 overflow-clip bg-hero px-5 pt-6 text-white sm:px-9">
          <MarcaAgua />

          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="text-[0.9375rem] font-semibold text-white/80">Alta de cliente</p>
              <DialogTitle className="font-display mt-1 text-[1.75rem] font-bold leading-none tracking-tight text-white sm:text-[2rem]">Nuevo cliente</DialogTitle>
              <DialogDescription className="sr-only">Asistente por pasos para dar de alta un cliente</DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => handleOpen(false)}
              aria-label="Cerrar"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Stepper: barra + número + nombre, clickeable */}
          <div className="relative mt-5 flex gap-1.5">
            {PASOS.map((s, i) => {
              const done = i < paso
              const act = i === paso
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => { if (i > 0 && (!marcaOk() || !razonSocialOk())) return; irA(i) }}
                  className="flex min-h-11 flex-1 flex-col gap-2.5 px-1 pb-4 text-left"
                >
                  <span className={`h-[0.3125rem] rounded-full ${act ? "bg-gold" : done ? "bg-gold/50" : "bg-white/20"}`} />
                  <span className={`flex items-center gap-2 text-[0.9375rem] font-bold `}>
                    {/* `text-brand-yellow` y no `text-gold`: el header de este
                        wizard se pinta con `background: var(--color-brand)`
                        inline (#292d96), que no sigue al tema — queda azul en
                        claro Y en oscuro. `text-gold` resuelve `--gold-text`,
                        oliva (#8a7200) en tema claro, y sobre el `bg-gold/20`
                        del círculo (#525387) daría 1,52:1. `--etiplast-500`
                        (#f5eb4a) da 5,72:1 y es el mismo en los dos temas.
                        El `bg-gold`/`border-gold` se quedan: usan `--gold`,
                        constante entre temas. */}
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-[0.875rem] ${
                      act ? "border-gold bg-gold text-gold-foreground" : done ? "border-gold/60 bg-gold/20 text-brand-yellow" : "border-white/50"
                    }`}>
                      {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="hidden sm:inline">{s.label}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* ── Cuerpo del paso (key={paso} remonta el contenido → anima la entrada) ── */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-9 sm:py-7">
          <div key={paso} className={`animate-in fade-in duration-300 ${dir === 1 ? "slide-in-from-right-8" : "slide-in-from-left-8"}`}>
          <h2 className="font-display text-[1.5rem] font-bold leading-tight text-foreground">{pregunta}</h2>
          <p className="mb-6 mt-1 text-base text-foreground-2 sm:text-[1.0625rem]">{sub}</p>

          {/* PASO 1 · Cliente */}
          {paso === 0 && (
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
              <div className="sm:col-span-4">
                <Etiqueta hint="obligatoria">Marca</Etiqueta>
                <Input autoFocus autoComplete="off" value={val("marca")} onChange={set("marca")} placeholder="Ej: Agua Clara" className={INPUT_CLS} />
              </div>
              {/* El N° de cliente NO se pide acá: es de la razón social y lo
                  comparten todas sus marcas. Elegirla es lo que lo define. */}
              <div className="sm:col-span-2">
                <Etiqueta hint="buscar o crear">Razón Social</Etiqueta>
                <RazonSocialSelector
                  value={val("razon_social")}
                  valorRs={formData.razon_social_id != null ? empresaElegida : null}
                  onChange={(id, rs, cuit, numero) => {
                    setEmpresaElegida(id != null ? { id, razon_social: rs, cuit: cuit ?? null, numero: numero ?? null } : null)
                    const puestoPorLaAnterior = autocompletado.current
                    autocompletado.current = cuit ? { cuit } : {}
                    setFormData((prev) => {
                      const siguiente = { ...prev }
                      // Lo que completó la empresa anterior y nadie tocó, se saca.
                      for (const [campo, valor] of Object.entries(puestoPorLaAnterior)) {
                        if (String(prev[campo] ?? "") === valor) siguiente[campo] = INITIAL_FORM[campo] ?? ""
                      }
                      return {
                        ...siguiente,
                        razon_social_id: id,
                        razon_social: rs,
                        // Sólo pisa el CUIT si la empresa REALMENTE tiene uno: 326
                        // de 400 razones sociales no lo tienen cargado, y con la
                        // versión anterior elegirlas borraba el que ya habías escrito.
                        ...(cuit ? { cuit } : {}),
                        // Al soltar la empresa (o elegir una sin N°) se vacía: si no,
                        // quedaba el número de la anterior y el alta chocaba con ella.
                        id_cliente: numero ?? "",
                      }
                    })
                    if (id) precargarDeLaEmpresa(id)
                  }}
                  onPendiente={setRsPendiente}
                />
              </div>
              <div className="sm:col-span-3">
                <Etiqueta>Rubro</Etiqueta>
                <Input list="wiz-rubros" autoComplete="off" value={val("rubro")} onChange={set("rubro")} placeholder="Ej: Agua" className={INPUT_CLS} />
                <datalist id="wiz-rubros">{filtros.rubros.map((r) => <option key={r} value={r} />)}</datalist>
              </div>
              <div className="sm:col-span-3">
                <Etiqueta>CUIT</Etiqueta>
                <Input autoComplete="off" value={val("cuit")} onChange={set("cuit")} placeholder="30-12345678-9" className={INPUT_CLS} />
              </div>
              <div className="empty:hidden sm:col-span-6">
                <AvisoCuit cuit={val("cuit")} propiaId={formData.razon_social_id as number | null} consejo="Si es la misma empresa, elegila en Razón Social." />
              </div>
              <div className="flex items-start gap-3 rounded-2xl bg-subtle px-5 py-4 text-base text-foreground-2 sm:col-span-6">
                <Lightbulb aria-hidden className="mt-0.5 size-5 shrink-0 text-lila" />
                <p>Con solo la <span className="font-bold text-foreground">Marca</span> ya podés crear el cliente. Nada más es obligatorio.</p>
              </div>
            </div>
          )}

          {/* PASO 2 · Ubicación */}
          {paso === 1 && (
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
              <div className="sm:col-span-6">
                <Etiqueta>Domicilio</Etiqueta>
                <Input autoFocus autoComplete="off" value={val("domicilio")} onChange={set("domicilio")} placeholder="Calle y número" className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-2">
                <Etiqueta>Localidad</Etiqueta>
                <Input autoComplete="off" value={val("localidad")} onChange={set("localidad")} className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-2">
                <Etiqueta>Provincia</Etiqueta>
                <Input list="wiz-provincias" autoComplete="off" value={val("provincia")} onChange={set("provincia")} className={INPUT_CLS} />
                <datalist id="wiz-provincias">{filtros.provincias.map((p) => <option key={p} value={p} />)}</datalist>
              </div>
              <div className="sm:col-span-2">
                <Etiqueta>País</Etiqueta>
                <Input autoComplete="off" value={val("pais")} onChange={set("pais")} className={INPUT_CLS} />
              </div>
            </div>
          )}

          {/* PASO 3 · Contacto */}
          {paso === 2 && (
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
              <div className="sm:col-span-3">
                <Etiqueta>Teléfono</Etiqueta>
                <Input autoFocus autoComplete="off" value={val("telefono")} onChange={set("telefono")} placeholder="(0351) 15619-3029" className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-3">
                <Etiqueta>Transporte</Etiqueta>
                <Input autoComplete="off" value={val("transporte")} onChange={set("transporte")} placeholder="Ej: Retira personalmente" className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-3">
                <Etiqueta hint="opcional">Domicilio del transporte</Etiqueta>
                <Input autoComplete="off" value={val("transporte_domicilio")} onChange={set("transporte_domicilio")} className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-3">
                <Etiqueta hint="opcional">Localidad del transporte</Etiqueta>
                <Input autoComplete="off" value={val("transporte_localidad")} onChange={set("transporte_localidad")} className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-6">
                <Etiqueta>Notas</Etiqueta>
                <textarea
                  value={val("observaciones")}
                  onChange={set("observaciones")}
                  placeholder="Observaciones del cliente…"
                  className="h-28 w-full resize-none rounded-2xl border border-border bg-subtle px-4 py-3.5 text-[1.0625rem] font-semibold text-foreground outline-none transition-[color,box-shadow,background-color] placeholder:font-normal placeholder:text-muted-foreground focus:border-ring focus:bg-card focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>
          )}

          {/* PASO 4 · Presentación */}
          {paso === 3 && (
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
              <div className="sm:col-span-3">
                <Etiqueta>Producto</Etiqueta>
                <Input autoFocus autoComplete="off" value={val("producto")} onChange={set("producto")} placeholder="Ej: Agua x 500 cc" className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-1">
                <Etiqueta>Volumen</Etiqueta>
                <Input type="number" inputMode="numeric" autoComplete="off" value={val("volumen_cantidad")} onChange={set("volumen_cantidad")} placeholder="500" className={INPUT_CLS} />
              </div>
              <div className="sm:col-span-2">
                <Etiqueta>Unidad</Etiqueta>
                <div className="flex gap-2">
                  {["ml", "lt"].map((u) => {
                    const activa = val("volumen_unidad") === u
                    return (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, volumen_unidad: activa ? null : u }))}
                        aria-pressed={activa}
                        className={`h-14 flex-1 rounded-2xl border-2 text-[1.0625rem] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          activa
                            ? "border-lila bg-lila-soft text-lila"
                            : "border-transparent bg-subtle text-foreground-2 hover:text-foreground"
                        }`}
                      >
                        {u}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Trío de envase destacado */}
              <div className="sm:col-span-6 rounded-3xl bg-subtle p-5">
                <p className="mb-4 flex items-center gap-2 font-display text-[1.1875rem] font-bold text-foreground"><Package aria-hidden className="size-5 text-lila" /> Envase</p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <Etiqueta>Tipo de envase</Etiqueta>
                    {!envaseLibre ? (
                      <>
                        <Select
                          value={(filtros.envases ?? []).includes(val("envase")) ? val("envase") : ""}
                          onChange={(e) => {
                            if (e.target.value === "__otro__") {
                              setEnvaseLibre(true)
                              setFormData((prev) => ({ ...prev, envase: null }))
                            } else {
                              setFormData((prev) => ({ ...prev, envase: e.target.value || null }))
                            }
                          }}
                          className="h-14 text-[1.0625rem] font-semibold"
                        >
                          <option value="">Elegir…</option>
                          {(filtros.envases ?? []).map((e) => (
                            <option key={e} value={e}>{e}</option>
                          ))}
                          <option value="__otro__">Otro (escribir)…</option>
                        </Select>
                      </>
                    ) : (
                      <div className="flex gap-2">
                        <Input autoFocus autoComplete="off" value={val("envase")} onChange={set("envase")} placeholder="Nombre del envase" className={INPUT_CLS} />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => { setEnvaseLibre(false); setFormData((prev) => ({ ...prev, envase: null })) }}
                          title="Volver a la lista"
                          className="h-14 shrink-0"
                        >
                          Lista
                        </Button>
                      </div>
                    )}
                  </div>
                  <div>
                    <Etiqueta>Código</Etiqueta>
                    <Input autoComplete="off" value={val("envase_codificado")} onChange={set("envase_codificado")} placeholder="STAR-260395" className={INPUT_CLS} />
                  </div>
                  <div>
                    <Etiqueta>Ubicación</Etiqueta>
                    <Input autoComplete="off" value={val("ubicacion")} onChange={set("ubicacion")} placeholder="A-3" className={INPUT_CLS} />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <Etiqueta>Lámina</Etiqueta>
                <Input list="wiz-laminas" autoComplete="off" value={val("lamina")} onChange={set("lamina")} placeholder="Blco 24" className={INPUT_CLS} />
                <datalist id="wiz-laminas">{(filtros.laminas ?? []).map((l) => <option key={l} value={l} />)}</datalist>
              </div>
              <div className="sm:col-span-1">
                <Etiqueta>Alto</Etiqueta>
                <Input type="number" inputMode="numeric" list="wiz-altos" autoComplete="off" value={val("alto")} onChange={set("alto")} className={INPUT_CLS} />
                <datalist id="wiz-altos">{(filtros.altos ?? []).map((a) => <option key={a} value={a} />)}</datalist>
              </div>
              <div className="sm:col-span-1">
                <Etiqueta>Cilindro (ø)</Etiqueta>
                <Input type="number" inputMode="numeric" list="wiz-cilindros" autoComplete="off" value={val("cilindro")} onChange={set("cilindro")} className={INPUT_CLS} />
                <datalist id="wiz-cilindros">{(filtros.cilindros ?? []).map((c) => <option key={c} value={c} />)}</datalist>
              </div>
              <div className="sm:col-span-1">
                <Etiqueta>Cierre (int)</Etiqueta>
                <Input type="number" inputMode="numeric" autoComplete="off" value={val("cierre")} onChange={set("cierre")} className={INPUT_CLS} />
              </div>
            </div>
          )}

          {/* PASO 5 · Revisar */}
          {paso === 4 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Identidad */}
              <div className="flex items-center gap-4 rounded-3xl bg-lila-soft px-5 py-4 lg:col-span-2">
                <div className="grid size-[3.25rem] shrink-0 place-items-center rounded-full bg-primary font-display text-[1.5rem] font-bold text-primary-foreground">
                  {(val("marca") || "?")[0]?.toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-[1.5rem] font-bold leading-tight text-foreground">{val("marca") || "Sin marca"}</p>
                  <p className="truncate text-[0.9375rem] font-semibold text-foreground-2">
                    {[val("razon_social") || null, filled("cuit") ? `CUIT ${val("cuit")}` : null, filled("rubro") ? `Rubro ${val("rubro")}` : null, filled("id_cliente") ? `N° ${val("id_cliente")}` : null].filter(Boolean).join(" · ") || "Completá los datos que falten desde la ficha"}
                  </p>
                </div>
              </div>

              {/* Ubicación */}
              <div className="rounded-3xl bg-subtle p-5">
                <div className="mb-2.5 flex items-baseline justify-between">
                  <h3 className="flex items-center gap-2 font-display text-[1.125rem] font-bold text-foreground"><MapPin aria-hidden className="size-5 text-lila" /> Ubicación</h3>
                  <button type="button" onClick={() => irA(1)} className="min-h-11 px-1 text-[0.9375rem] font-bold text-lila hover:underline">Editar</button>
                </div>
                {[["Domicilio", "domicilio"], ["Localidad", "localidad"], ["Provincia", "provincia"], ["País", "pais"]].map(([l, k]) => (
                  <div key={k} className="flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2 text-base last:border-b-0">
                    <span className="font-bold text-muted-foreground">{l}</span>{sumVal(k)}
                  </div>
                ))}
              </div>

              {/* Contacto */}
              <div className="rounded-3xl bg-subtle p-5">
                <div className="mb-2.5 flex items-baseline justify-between">
                  <h3 className="flex items-center gap-2 font-display text-[1.125rem] font-bold text-foreground"><Phone aria-hidden className="size-5 text-lila" /> Contacto</h3>
                  <button type="button" onClick={() => irA(2)} className="min-h-11 px-1 text-[0.9375rem] font-bold text-lila hover:underline">Editar</button>
                </div>
                {[["Teléfono", "telefono"], ["Transporte", "transporte"], ["Notas", "observaciones"]].map(([l, k]) => (
                  <div key={k} className="flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2 text-base last:border-b-0">
                    <span className="font-bold text-muted-foreground">{l}</span>{sumVal(k)}
                  </div>
                ))}
              </div>

              {/* Presentación */}
              <div className="rounded-3xl bg-subtle p-5 lg:col-span-2">
                <div className="mb-2.5 flex items-baseline justify-between">
                  <h3 className="flex items-center gap-2 font-display text-[1.125rem] font-bold text-foreground"><Package aria-hidden className="size-5 text-lila" /> Presentación</h3>
                  <button type="button" onClick={() => irA(3)} className="min-h-11 px-1 text-[0.9375rem] font-bold text-lila hover:underline">Editar</button>
                </div>
                <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2 text-base">
                  <span className="font-bold text-muted-foreground">Producto</span>
                  {filled("producto") ? <Sum>{val("producto")}{filled("volumen_cantidad") ? ` · ${val("volumen_cantidad")} ${val("volumen_unidad")}`.trimEnd() : ""}</Sum> : <Sum vacio>—</Sum>}
                </div>
                <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2 text-base">
                  <span className="font-bold text-muted-foreground">Envase</span>
                  {filled("envase") || filled("envase_codificado") || filled("ubicacion") ? (
                    <span className="text-right text-[1.0625rem] font-bold text-foreground">
                      {val("envase") || "—"}
                      {(filled("envase_codificado") || filled("ubicacion")) && (
                        <span className="text-lila"> · {[val("envase_codificado") || null, filled("ubicacion") ? `Ubic. ${val("ubicacion")}` : null].filter(Boolean).join(" · ")}</span>
                      )}
                    </span>
                  ) : <Sum vacio>—</Sum>}
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2 text-base">
                  <span className="font-bold text-muted-foreground">Especificaciones</span>
                  {filled("lamina") || filled("alto") || filled("cilindro") || filled("cierre") ? (
                    <Sum>
                      {[
                        filled("lamina") ? `Lámina ${val("lamina")}` : null,
                        filled("alto") ? `Alto ${val("alto")}` : null,
                        filled("cilindro") ? `Cil. ø ${val("cilindro")}` : null,
                        filled("cierre") ? `Cierre ${val("cierre")} (int)` : null,
                      ].filter(Boolean).join(" · ")}
                    </Sum>
                  ) : <Sum vacio>—</Sum>}
                </div>
              </div>
            </div>
          )}
          </div>
        </div>

        {/* ── Footer de navegación ── */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 sm:px-9">
          <span className="text-base font-bold text-foreground-2">
            Paso <span className="text-foreground">{paso + 1}</span> de {PASOS.length}
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            {paso > 0 && !esUltimo && (
              <Button type="button" variant="ghost" onClick={avanzar}>
                Omitir este paso
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => irA(Math.max(paso - 1, 0))} disabled={paso === 0}>
              <ChevronLeft /> Atrás
            </Button>
            {!esUltimo ? (
              <Button type="button" onClick={avanzar}>
                Continuar <ChevronRight />
              </Button>
            ) : (
              <Button type="button" onClick={handleSave} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Check />} Crear cliente
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
