"use client"

/**
 * Búsqueda de la barra de arriba (⌘K / Ctrl+K).
 *
 * Se escribe directo en la barra —no se abre ninguna ventana en el medio— y los
 * resultados cuelgan debajo del campo: clientes (los busca el backend por
 * marca, razón social, localidad o producto), secciones (las mismas del menú y
 * con los mismos permisos) y las acciones para crear. Con el campo vacío
 * muestra sólo las acciones.
 *
 * Donde no entra el campo (debajo de xl) queda la lupa redonda: al tocarla, el
 * campo se abre ENCIMA de la misma barra y los resultados caen debajo.
 *
 * cmdk sólo maneja el teclado (↑ ↓ Enter). El filtro lo hacemos nosotros
 * (`shouldFilter={false}`): el de cmdk tiraba «Cannot read properties of
 * undefined (reading 'forEach')» al desmontarse ítems y tumbaba el ERP.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Command } from "cmdk"
import { FilePlus2, Loader2, Plus, ScanLine, Search, X } from "lucide-react"

import { api } from "@/lib/api"
import type { Cliente } from "@/types/database"
import { cn } from "@/lib/utils"
import { SkeletonLista } from "@/components/ui/skeleton"
import { pedirAlAbrir } from "@/lib/al-abrir"
import { usePermisos } from "@/components/permisos-provider"
import { flatten, trazabilidad, useNavVisible, type IconType } from "@/components/nav/nav-items"

type Opcion = {
  id: string
  titulo: string
  icon: IconType
  /** Otras palabras con las que la gente lo busca. */
  claves?: string
  ir: () => void
}

/** Sin tildes y en minúsculas: «Órdenes» tiene que aparecer tipeando "ordenes". */
const sinTildes = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

const coincide = (texto: string, q: string) => {
  const t = sinTildes(texto)
  return sinTildes(q).split(/\s+/).filter(Boolean).every((parte) => t.includes(parte))
}

// Cómo se llama cada sección en la calle, además de su nombre en el menú.
const OTROS_NOMBRES: Record<string, string> = {
  "/": "inicio panel de control dashboard",
  "/ordenes": "ot ordenes de trabajo produccion",
  "/planificacion": "tablero planta planificacion maquinas",
  "/facturas": "facturacion administrativo",
  "/cobranzas": "cobros pagos",
  "/stock": "inventario materiales",
  "/remitos": "entregas despacho",
  "/reportes": "estadisticas graficos",
  "/trazabilidad": "lote seguimiento",
  "/admin/auditoria": "actividad historial",
  "/admin/calidad": "qc control",
}

const encabezado =
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-3 " +
  "[&_[cmdk-group-heading]]:text-[0.9375rem] [&_[cmdk-group-heading]]:font-semibold " +
  "[&_[cmdk-group-heading]]:text-foreground-2 xl:[&_[cmdk-group-heading]]:text-[1.125rem]"

export function BusquedaBarra({ botonClassName }: { botonClassName?: string }) {
  const router = useRouter()
  const { can, canVer } = usePermisos()
  const { sections, admin } = useNavVisible()

  const [query, setQuery] = useState("")
  const [abierta, setAbierta] = useState(false)
  /** Debajo de xl el campo no entra en la barra: se abre encima al tocar la lupa. */
  const [expandida, setExpandida] = useState(false)
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [buscando, setBuscando] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const raizRef = useRef<HTMLDivElement>(null)
  const pedido = useRef(0)

  const q = query.trim()
  const buscaClientes = q.length >= 2 && canVer("clientes")

  const cerrar = useCallback(() => {
    setAbierta(false)
    setExpandida(false)
    setQuery("")
    inputRef.current?.blur()
  }, [])

  const abrir = useCallback(() => {
    setExpandida(true)
    setAbierta(true)
    inputRef.current?.focus()
  }, [])

  // En pantallas chicas el campo recién aparece al expandirse: ahí se enfoca.
  useEffect(() => {
    if (expandida) inputRef.current?.focus()
  }, [expandida])

  // Clientes en vivo (con espera de 250 ms entre teclas).
  useEffect(() => {
    if (!abierta || !buscaClientes) {
      setClientes([])
      setBuscando(false)
      return
    }
    setBuscando(true)
    const id = ++pedido.current
    const t = window.setTimeout(async () => {
      try {
        const res = await api.clientes.list({ search: q, per_page: 6 })
        if (pedido.current === id) setClientes(res.data)
      } catch {
        if (pedido.current === id) setClientes([])
      } finally {
        if (pedido.current === id) setBuscando(false)
      }
    }, 250)
    return () => window.clearTimeout(t)
  }, [q, abierta, buscaClientes])

  // ⌘K / Ctrl+K desde cualquier pantalla.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        abrir()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [abrir])

  // Tocar afuera cierra.
  useEffect(() => {
    if (!abierta && !expandida) return
    const onDown = (e: PointerEvent) => {
      if (raizRef.current && !raizRef.current.contains(e.target as Node)) cerrar()
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [abierta, expandida, cerrar])

  const ir = (accion: () => void) => {
    cerrar()
    accion()
  }

  const posibles: (Opcion | false)[] = [
    can("ordenes:crear") && {
      id: "nueva-orden", titulo: "Nueva orden de trabajo", icon: Plus, claves: "crear ot",
      ir: () => router.push("/ordenes/nueva"),
    },
    can("presupuestos:crear") && {
      id: "nuevo-presupuesto", titulo: "Nuevo presupuesto", icon: FilePlus2, claves: "crear cotizacion",
      ir: () => { pedirAlAbrir("presupuesto-nuevo"); router.push("/presupuestos") },
    },
    canVer("ordenes") && {
      id: "escanear-orden", titulo: "Escanear orden", icon: ScanLine, claves: "foto hoja pedido papel",
      ir: () => { pedirAlAbrir("escanear-orden"); router.push("/ordenes") },
    },
  ]
  const acciones = posibles.filter((a): a is Opcion => a !== false)

  // Secciones: las mismas del menú (con sus permisos), sin repetir.
  const vistas = new Set<string>()
  const secciones: Opcion[] = [...flatten(sections), trazabilidad, ...admin]
    .filter((l) => (vistas.has(l.href) ? false : (vistas.add(l.href), true)))
    .map((l) => ({
      id: l.href,
      titulo: l.href === "/" ? "Inicio" : l.name,
      icon: l.icon,
      claves: OTROS_NOMBRES[l.href],
      ir: () => router.push(l.href),
    }))

  const filtrar = (lista: Opcion[]) => lista.filter((o) => coincide(`${o.titulo} ${o.claves ?? ""}`, q))
  const escribiendo = q.length >= 2
  const accionesVisibles = escribiendo ? filtrar(acciones) : acciones
  const seccionesVisibles = escribiendo ? filtrar(secciones) : []
  const clientesVisibles = escribiendo ? clientes : []
  const sinResultados = escribiendo && !buscando &&
    clientesVisibles.length + seccionesVisibles.length + accionesVisibles.length === 0
  // Con el campo vacío y sin acciones permitidas no hay nada que mostrar.
  const hayLista = escribiendo || accionesVisibles.length > 0

  // La marca (lo que abre Enter) arranca siempre en el primer resultado. Las
  // secciones aparecen al toque y los clientes llegan 250 ms después ARRIBA de
  // ellas: sin esto la marca quedaba en una sección, en el medio de la lista.
  const primero =
    clientesVisibles[0] ? `cliente-${clientesVisibles[0].id}` :
    seccionesVisibles[0] ? `seccion-${seccionesVisibles[0].id}` :
    accionesVisibles[0] ? `accion-${accionesVisibles[0].id}` : ""
  const [seleccion, setSeleccion] = useState(primero)
  const [primeroAnterior, setPrimeroAnterior] = useState(primero)
  if (primero !== primeroAnterior) {
    setPrimeroAnterior(primero)
    setSeleccion(primero)
  }

  return (
    <>
      {/* Lupa: sólo donde no entra el campo. */}
      <button type="button" onClick={abrir} aria-label="Buscar" title="Buscar" className={cn(botonClassName, "inline-flex xl:hidden")}>
        <Search className="size-5" strokeWidth={1.8} />
      </button>

      <div
        ref={raizRef}
        className={cn(
          "xl:relative xl:block xl:w-[19rem] min-[96rem]:w-[24rem]",
          expandida
            ? "max-xl:absolute max-xl:inset-0 max-xl:z-30 max-xl:flex max-xl:items-center max-xl:bg-background"
            : "hidden",
        )}
      >
        <Command
          label="Buscar en el ERP"
          shouldFilter={false}
          value={seleccion}
          onValueChange={setSeleccion}
          className="w-full"
        >
          <div className="flex h-11 w-full items-center gap-2.5 rounded-full bg-card pl-4 pr-1.5 shadow-card ring-2 ring-transparent transition-shadow focus-within:ring-primary sm:h-12">
            <Search className="size-5 shrink-0 text-foreground-2" strokeWidth={1.8} aria-hidden />
            <Command.Input
              ref={inputRef}
              value={query}
              onValueChange={(v) => { setQuery(v); setAbierta(true) }}
              onFocus={() => setAbierta(true)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); cerrar() } }}
              placeholder="Buscar cliente o sección"
              aria-label="Buscar cliente o sección"
              className="h-full min-w-0 flex-1 bg-transparent text-[1.0625rem] text-foreground outline-none placeholder:text-muted-foreground xl:text-[1.25rem]"
            />
            {buscando && clientes.length > 0 && <Loader2 className="size-5 shrink-0 animate-spin text-foreground-2" aria-label="Buscando" />}
            {expandida && (
              <button
                type="button"
                onClick={cerrar}
                aria-label="Cerrar búsqueda"
                className="grid size-9 shrink-0 place-items-center rounded-full text-foreground-2 hover:bg-subtle hover:text-foreground xl:hidden"
              >
                <X className="size-5" strokeWidth={2} />
              </button>
            )}
          </div>

          {abierta && hayLista && (
            // mousedown sin default: tocar un resultado no le saca el foco al campo
            // antes de elegirlo (si no, la lista se cerraba sin navegar).
            <div
              onMouseDown={(e) => e.preventDefault()}
              className="absolute left-0 right-0 top-[calc(100%+0.625rem)] z-40 overflow-hidden rounded-[1.375rem] border border-border bg-card shadow-xl xl:left-auto xl:w-[34rem]"
            >
              <Command.List className="max-h-[min(70dvh,38rem)] overflow-y-auto p-2">
                {sinResultados && (
                  <div className="px-4 py-8 text-center">
                    <p className="text-[1.0625rem] font-bold text-foreground xl:text-[1.3125rem]">No encontramos «{q}»</p>
                    <p className="mt-1 text-[0.9375rem] text-foreground-2 xl:text-[1.125rem]">
                      Probá con el nombre del cliente, su N° o su localidad.
                    </p>
                  </div>
                )}

                {/* Todavía no llegó ningún cliente: su lugar ya queda guardado.
                    Es un <div> suelto y no un ítem de cmdk, que no lo cuente. */}
                {buscando && clientesVisibles.length === 0 && (
                  <SkeletonLista filas={2} circulo aviso="Buscando clientes…" className="min-h-14 px-3 py-2 xl:min-h-[4.5rem]" />
                )}

                {clientesVisibles.length > 0 && (
                  <Command.Group heading="Clientes" className={encabezado}>
                    {clientesVisibles.map((c) => {
                      const nombre = c.marca || c.razon_social || `Cliente ${c.id_cliente ?? c.id}`
                      const detalle = [c.id_cliente != null ? `N° ${c.id_cliente}` : null, c.localidad || c.rubro]
                        .filter(Boolean).join(" · ")
                      return (
                        <Fila
                          key={c.id}
                          value={`cliente-${c.id}`}
                          onSelect={() => ir(() => router.push(`/clientes/${c.id}`))}
                          marca={<span className="text-[1.0625rem] font-bold text-gold group-data-[selected=true]:text-white xl:text-[1.25rem]">{nombre[0]?.toUpperCase()}</span>}
                          titulo={nombre}
                          detalle={detalle}
                        />
                      )
                    })}
                  </Command.Group>
                )}

                {seccionesVisibles.length > 0 && (
                  <Command.Group heading="Secciones" className={encabezado}>
                    {seccionesVisibles.map((s) => (
                      <Fila
                        key={s.id}
                        value={`seccion-${s.id}`}
                        onSelect={() => ir(s.ir)}
                        marca={<s.icon className="size-5 xl:size-6" strokeWidth={1.8} />}
                        titulo={s.titulo}
                      />
                    ))}
                  </Command.Group>
                )}

                {accionesVisibles.length > 0 && (
                  <Command.Group heading="Crear" className={encabezado}>
                    {accionesVisibles.map((a) => (
                      <Fila
                        key={a.id}
                        value={`accion-${a.id}`}
                        onSelect={() => ir(a.ir)}
                        marca={<a.icon className="size-5 xl:size-6" strokeWidth={2} />}
                        titulo={a.titulo}
                        acento
                      />
                    ))}
                  </Command.Group>
                )}
              </Command.List>

              <div className="hidden items-center justify-center gap-6 border-t border-border px-4 py-3 text-[1.0625rem] text-foreground-2 xl:flex">
                <span><b className="font-bold text-foreground">↑ ↓</b> para moverte</span>
                <span><b className="font-bold text-foreground">Enter</b> para abrir</span>
                <span><b className="font-bold text-foreground">Esc</b> para cerrar</span>
              </div>
            </div>
          )}
        </Command>
      </div>
    </>
  )
}

function Fila({ value, onSelect, marca, titulo, detalle, acento }: {
  value: string
  onSelect: () => void
  marca: React.ReactNode
  titulo: string
  detalle?: string
  acento?: boolean
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="group flex min-h-14 cursor-pointer items-center gap-3.5 rounded-2xl px-3 py-2 text-foreground transition-colors data-[selected=true]:bg-brand data-[selected=true]:text-white xl:min-h-[4.5rem]"
    >
      {/* `group-data-[selected=true]:` y no `data-[selected=true]:`: cmdk pone
          `data-selected` en el ítem, no en sus hijos. */}
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full xl:size-12",
          acento ? "bg-primary text-primary-foreground" : "bg-subtle text-foreground-2",
          "group-data-[selected=true]:bg-white/15 group-data-[selected=true]:text-white",
        )}
      >
        {marca}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[1.0625rem] font-bold xl:text-[1.3125rem]">{titulo}</span>
        {detalle && (
          <span className="block truncate text-[0.9375rem] text-foreground-2 group-data-[selected=true]:text-white/80 xl:text-[1.125rem]">
            {detalle}
          </span>
        )}
      </span>
    </Command.Item>
  )
}
