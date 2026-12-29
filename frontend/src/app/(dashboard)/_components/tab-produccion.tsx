"use client"

/**
 * Pestaña «Producción» del Panel de control — copia de la maqueta aprobada
 * «PanelProd» del canvas. Muestra la planta EN VIVO al frente:
 *
 *  - «En la planta ahora» (azul): los cinco pasos del recorrido con su total.
 *    Tocando uno se ve qué órdenes tiene (ordenes-del-paso.tsx).
 *  - «En máquina ahora» (lo más grande): una tarjeta por lugar de trabajo, en
 *    el orden del recorrido — extrusión, cada impresora, troquelado. En
 *    extrusión y troquelado las máquinas son intercambiables, así que puede
 *    haber VARIAS órdenes a la vez: esas tarjetas son una lista.
 *  - A la derecha, «Esperando la etapa siguiente» (trabadas entre dos etapas) y «Por arrancar»
 *    (las que nadie escaneó todavía: el mismo primer paso de la franja azul).
 *  - Abajo, chico: órdenes activas, por estado y las últimas.
 *
 * La planta sale de `useTablero()` (`GET /api/produccion/tablero`, se refresca
 * sola); el resumen de abajo, de las estadísticas del panel. Medidas y nombres
 * de clase en panel-prod.css.
 */
import { useState } from "react"
import Link from "next/link"
import { MarcaAgua } from "@/components/marca-agua"
import {
  ArrowLeftRight, ArrowUpRight, Check, ChevronRight, ClipboardList, Droplet, Layers, Scissors,
} from "lucide-react"
import {
  PASOS_DE_PLANTA, SIGUIENTE_DE, estaTrabada,
  type ClavePaso, type MaquinaTablero, type OrdenEnPaso, type OrdenesSeriePunto, type TableroProduccion,
} from "@/lib/api/types"
import type { DashboardStats } from "@/types/database"
import { useTablero } from "@/lib/use-tablero"
import { desdeHaceCorto } from "@/lib/fechas"
import { cn } from "@/lib/utils"
import { AvisoCargando, Skeleton, SkeletonTexto } from "@/components/ui/skeleton"
import { MESES_LARGOS, NumAnim, iniciales, mesDe, nf, nombreCorto } from "./piezas"
import { OrdenesDelPaso } from "./ordenes-del-paso"
import "./panel-admin.css"
import "./panel-prod.css"

type Icono = React.ComponentType<{ className?: string; strokeWidth?: number }>

const ICONO: Record<ClavePaso, Icono> = {
  orden_trabajo: ClipboardList,
  extrusion: Layers,
  impresion: Droplet,
  troquelado: Scissors,
  finalizado: Check,
}

const ESTADO_CHIP: Record<string, string> = {
  borrador: "neu", pendiente: "warn", en_proceso: "info", completada: "ok", cancelada: "bad",
}
const ESTADO_LABEL: Record<string, string> = {
  borrador: "Borrador", pendiente: "Pendiente", en_proceso: "En producción", completada: "Completada", cancelada: "Cancelada",
}

const plural = (n: number, uno: string, varios: string) => `${nf.format(n)} ${n === 1 ? uno : varios}`
const ficha = (id: number) => `/ordenes/${id}`
const msDe = (iso: string | null) => {
  const t = iso ? new Date(iso).getTime() : NaN
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}

/** «hace / 5 h» en dos renglones, como la maqueta. */
function Hace({ iso }: { iso: string | null }) {
  const c = desdeHaceCorto(iso)
  if (!c) return null
  return c === "recién" ? <b>recién</b> : <>hace<br /><b>{c}</b></>
}

export function TabProduccion({ stats, serie }: { stats: DashboardStats | null; serie: OrdenesSeriePunto[] }) {
  const { datos, falló } = useTablero()
  // Sin aviso y sin datos es que todavía está llegando: van los moldes.
  const aviso = falló ? "No se pudo leer el tablero de planta. Se reintenta solo." : null

  return (
    <div className="pp-grid">
      {!datos && !falló && <AvisoCargando>Leyendo el tablero de planta…</AvisoCargando>}
      <Recorrido datos={datos} falló={falló} />
      <EnMaquina datos={datos} aviso={aviso} />
      <div className="pp-lado">
        <EsperandoEtapa datos={datos} aviso={aviso} />
        <PorArrancar datos={datos} aviso={aviso} />
      </div>
      <div className="pp-res">
        {stats ? (
          <>
            <Activas stats={stats} serie={serie} />
            <PorEstado stats={stats} />
            <Ultimas stats={stats} />
          </>
        ) : (
          [0, 1, 2].map((i) => <MiniMolde key={i} />)
        )}
      </div>
    </div>
  )
}

// ── Moldes de carga: la forma de cada tarjeta mientras llega la planta ──────

function Subtitulo({ aviso }: { aviso: string | null }) {
  return aviso ? <> </> : <SkeletonTexto className="w-44" />
}

function TarjetasMolde() {
  return (
    <div className="pp-tiles">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="pp-tile justify-between">
          <div className="pp-t-top">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <Skeleton className="h-5 w-2/5 rounded-full" />
            <Skeleton className="ml-auto h-7 w-20 rounded-full" />
          </div>
          <div className="space-y-2.5 py-2">
            <Skeleton className="h-3.5 w-1/4 rounded-full" />
            <Skeleton className="h-5 w-3/5 rounded-full" />
            <Skeleton className="h-3.5 w-2/5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

function FilasMolde({ filas }: { filas: number }) {
  return (
    <div className="pp-lista">
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="pp-fila">
          <Skeleton className="size-10 rounded-full" />
          <div className="space-y-2.5 py-1">
            <Skeleton className="h-4 w-4/5 rounded-full" />
            <Skeleton className="h-3.5 w-3/5 rounded-full" />
          </div>
          <Skeleton className="h-4 w-10 rounded-full" />
        </div>
      ))}
    </div>
  )
}

function MiniMolde() {
  return (
    <section className="pa-card pp-mini justify-between">
      <div className="flex items-center justify-between gap-3 py-1">
        <Skeleton className="h-4 w-28 rounded-full" />
        <Skeleton className="h-4 w-20 rounded-full" />
      </div>
      <Skeleton className="h-8 w-2/5 rounded-xl" />
      <Skeleton className="h-3.5 w-4/5 rounded-full" />
    </section>
  )
}

// ── En la planta ahora: los cinco pasos ─────────────────────────────────────

function Recorrido({ datos, falló }: { datos: TableroProduccion | null; falló: boolean }) {
  const pasos = datos?.pasos ?? []
  // El último paso tocado se conserva al cerrar: la ventana se va con su
  // contenido puesto, sin quedar en blanco durante la animación.
  const [elegido, setElegido] = useState<ClavePaso>("orden_trabajo")
  const [abierto, setAbierto] = useState(false)

  const sub = (clave: ClavePaso): string => {
    const p = pasos.find((x) => x.clave === clave)
    if (!p) return ""
    if (clave === "orden_trabajo") return "todavía sin máquina"
    if (clave === "finalizado") return p.total === 1 ? "terminada" : "terminadas"
    if (p.total === 0) return "nada ahora"
    const enMaq = p.ordenes.filter((o) => o.en_maquina).length
    const trab = p.ordenes.filter((o) => estaTrabada(p.clave, o.en_maquina)).length
    return trab > 0 ? `${nf.format(enMaq)} en máquina, ${nf.format(trab)} esperando` : "en máquina"
  }

  const claves: ClavePaso[] = ["orden_trabajo", "extrusion", "impresion", "troquelado", "finalizado"]
  const titulo: Record<ClavePaso, string> = {
    orden_trabajo: "Orden de trabajo", extrusion: "Extrusión", impresion: "Impresión", troquelado: "Troquelado", finalizado: "Finalizado",
  }

  return (
    <section className="pp-flujo bg-hero" aria-label="En la planta ahora">
      <MarcaAgua />
      <div className="pp-f-top">
        <span>En la planta ahora</span>
        <span className={cn("pp-vivo", falló && "mal")}><i aria-hidden />{falló ? "Reintentando…" : "Se actualiza solo"}</span>
        <Link href="/planificacion" className="pa-circ" aria-label="Abrir tablero de planta">
          <ArrowUpRight strokeWidth={2.4} aria-hidden />
        </Link>
      </div>
      <div className="pp-pasos">
        {claves.map((k, i) => {
          const Ic = ICONO[k]
          const total = pasos.find((p) => p.clave === k)?.total
          const contenido = (
            <>
              <span className="pp-p-i"><Ic strokeWidth={2.2} aria-hidden /></span>
              <b className="pa-gr">{datos ? nf.format(total ?? 0) : falló ? "—" : <SkeletonTexto className="w-[1em] rounded-lg bg-white/20" />}</b>
              <span><strong>{titulo[k]}</strong><small>{datos ? sub(k) : falló ? " " : <SkeletonTexto className="w-24 bg-white/20" />}</small></span>
            </>
          )
          return (
            <div key={k} className="contents">
              {i > 0 && <ChevronRight className="pp-sep" strokeWidth={2.4} aria-hidden />}
              {total ? (
                <button
                  type="button"
                  className="pp-paso toca"
                  aria-haspopup="dialog"
                  onClick={() => { setElegido(k); setAbierto(true) }}
                >
                  {contenido}
                </button>
              ) : (
                <div className="pp-paso">{contenido}</div>
              )}
            </div>
          )
        })}
      </div>
      <OrdenesDelPaso
        paso={pasos.find((p) => p.clave === elegido) ?? null}
        titulo={titulo[elegido]}
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
      />
    </section>
  )
}

// ── En máquina ahora ────────────────────────────────────────────────────────

function EnMaquina({ datos, aviso }: { datos: TableroProduccion | null; aviso: string | null }) {
  const maquinas = datos?.maquinas ?? []
  const enMaquina = (clave: ClavePaso) =>
    (datos?.pasos.find((p) => p.clave === clave)?.ordenes ?? []).filter((o) => o.en_maquina)
  const extrusion = enMaquina("extrusion")
  const troquelado = enMaquina("troquelado")
  const ocupadas = maquinas.filter((m) => m.orden).length
  const libres = maquinas.length - ocupadas
  // Órdenes en impresión que no están en ninguna tarjeta de impresora (escaneos
  // viejos sin impresora): van en una tarjeta aparte para no perderlas.
  const enImpresoras = new Set(maquinas.map((m) => m.orden?.id).filter((id): id is number => id != null))
  const impSueltas = enMaquina("impresion").filter((o) => !enImpresoras.has(o.id))
  const trabajos = ocupadas + impSueltas.length + extrusion.length + troquelado.length

  return (
    <section className="pa-card pp-maq" aria-label="En máquina ahora">
      <div className="pa-ch">
        <h2 className="pa-tt">
          En máquina ahora
          <small>
            {datos
              ? `${plural(trabajos, "trabajo en curso", "trabajos en curso")}, ${plural(libres, "impresora libre", "impresoras libres")}`
              : <Subtitulo aviso={aviso} />}
          </small>
        </h2>
        <Link href="/planificacion" className="pa-pildora pp-pild">
          Tablero <ArrowUpRight className="size-4" strokeWidth={2.4} aria-hidden />
        </Link>
      </div>
      {!datos ? (
        aviso ? <p className="pp-aviso">{aviso}</p> : <TarjetasMolde />
      ) : (
        <div className="pp-tiles">
          <Etapa clave="extrusion" nombre="Extrusión" ordenes={extrusion} />
          {maquinas.map((m) => <Impresora key={m.id} maquina={m} />)}
          {impSueltas.length > 0 && <Etapa clave="impresion" nombre="Impresión" ordenes={impSueltas} aviso="Sin impresora" />}
          <Etapa clave="troquelado" nombre="Troquelado" ordenes={troquelado} />
        </div>
      )}
    </section>
  )
}

function Impresora({ maquina }: { maquina: MaquinaTablero }) {
  const o = maquina.orden
  const cabeza = (chip: React.ReactNode) => (
    <div className="pp-t-top">
      <span className="pp-t-i"><Droplet strokeWidth={2.2} aria-hidden /></span>
      <b className="pa-tt">{maquina.nombre}</b>
      {chip}
    </div>
  )
  if (!o) {
    return (
      <div className="pp-tile libre">
        {cabeza(<span className="pp-chip neu">Libre</span>)}
        <p className="pp-vacio">Sin orden cargada</p>
      </div>
    )
  }
  const quien = nombreCorto(o.operario)
  const c = desdeHaceCorto(o.desde)
  return (
    <Link href={ficha(o.id)} className="pp-tile" aria-label={`${maquina.nombre}: imprimiendo ${o.numero}`}>
      {cabeza(<span className="pp-chip ok">Imprimiendo</span>)}
      <div className="pp-t-cuerpo">
        <span className="pp-ot">{o.numero}</span>
        <b className="pp-cli pa-tt">{o.cliente ?? "Sin cliente"}</b>
        <span className="pp-prod">{o.producto ?? "Sin producto cargado"}</span>
      </div>
      <div className="pp-t-pie">
        <b className="pp-cant pa-gr">{o.cantidad != null ? nf.format(o.cantidad) : "—"}<small>unidades</small></b>
        <div className="pp-quien">
          {quien && <span className="pp-av" aria-hidden>{iniciales(o.operario)}</span>}
          <span className="pp-op">{quien ?? "Sin operario"}</span>
          {c && <em>{c === "recién" ? c : `hace ${c}`}</em>}
        </div>
      </div>
    </Link>
  )
}

/**
 * Extrusión y troquelado: entran 3 renglones; con más de 3 se muestran 2 y
 * «y N más en el tablero». En la tarjeta baja (monitor de 768) entra uno y el
 * resto va en el «+N» (panel-prod.css).
 */
function Etapa({ clave, nombre, ordenes, aviso }: {
  clave: ClavePaso; nombre: string; ordenes: OrdenEnPaso[]
  /** En vez de «N en máquina»: para las de impresión que no dicen en qué impresora están. */
  aviso?: string
}) {
  const Ic = ICONO[clave]
  const n = ordenes.length
  const cabeza = (
    <div className="pp-t-top">
      <span className="pp-t-i"><Ic strokeWidth={2.2} aria-hidden /></span>
      <b className="pa-tt">{nombre}</b>
      {aviso
        ? <span className="pp-chip warn">{aviso}</span>
        : n > 0
        ? <span className="pp-chip ok">{nf.format(n)} en máquina</span>
        : <span className="pp-chip neu">Libre</span>}
    </div>
  )
  if (n === 0) {
    return (
      <div className="pp-tile libre">
        {cabeza}
        <p className="pp-vacio">Nada en {nombre.toLowerCase()} ahora</p>
      </div>
    )
  }
  const visibles = n <= 3 ? ordenes : ordenes.slice(0, 2)
  return (
    <div className="pp-tile etapa">
      {cabeza}
      <div className="pp-et-lista">
        {visibles.map((o, i) => {
          const c = desdeHaceCorto(o.desde)
          return (
            <Link key={o.id} href={ficha(o.id)} className="pp-et">
              <span className="pp-av" aria-hidden>{o.operario ? iniciales(o.operario) : "—"}</span>
              <span className="pp-ot">{o.numero}</span>
              <b>{o.cliente ?? "Sin cliente"}</b>
              <em>
                {o.cantidad != null && <span className="pp-et-cant">{nf.format(o.cantidad)} u. · </span>}
                {c === "recién" ? c : c ? `hace ${c}` : ""}
              </em>
              {i === 0 && n > 1 && <span className="pp-et-mas" aria-label={`y ${n - 1} más`}>+{nf.format(n - 1)}</span>}
            </Link>
          )
        })}
      </div>
      {n > 3 && <Link href="/planificacion" className="pp-mas">y {nf.format(n - 2)} más en el tablero</Link>}
    </div>
  )
}

// ── Esperando la etapa siguiente ────────────────────────────────────────────────────────────

/**
 * Sólo las trabadas: pasaron por una máquina y nadie las escaneó en la
 * siguiente. No usa `sin_ubicar`: ahí caen también las recién cargadas (el alta
 * las deja «en proceso» de entrada) y las mismas trabadas otra vez, así que
 * marcaba como perdida a toda orden nueva y repetía las demás.
 */
function EsperandoEtapa({ datos, aviso }: { datos: TableroProduccion | null; aviso: string | null }) {
  const trabadas = (datos?.pasos ?? [])
    .filter((p) => PASOS_DE_PLANTA.includes(p.clave))
    .flatMap((p) => p.ordenes.filter((o) => estaTrabada(p.clave, o.en_maquina)).map((orden) => ({ orden, paso: p })))
    // La que hace más que espera, arriba: es la que hay que ir a buscar.
    .sort((a, b) => msDe(a.orden.desde) - msDe(b.orden.desde))
  const total = trabadas.length

  return (
    <section className="pa-card pp-box" aria-label="Esperando la etapa siguiente">
      <div className="pa-ch">
        <h2 className="pa-tt">Esperando la etapa siguiente<small>{datos ? plural(total, "orden", "órdenes") : <Subtitulo aviso={aviso} />}</small></h2>
      </div>
      {!datos ? (
        aviso ? <p className="pp-nada">{aviso}</p> : <FilasMolde filas={2} />
      ) : total === 0 ? (
        <p className="pp-nada">Ninguna orden quedó trabada entre dos máquinas.</p>
      ) : (
        <div className="pp-lista">
          {trabadas.map(({ orden, paso }) => (
            <Link key={`t-${orden.id}`} href={ficha(orden.id)} className="pp-fila">
              <span className="pp-f-i warn"><ArrowLeftRight strokeWidth={2.2} aria-hidden /></span>
              <div>
                <b><span className="pp-ot">{orden.numero}</span> · {orden.cliente ?? "Sin cliente"}</b>
                <small>Pasó {paso.titulo.toLowerCase()}, falta {SIGUIENTE_DE[paso.clave]}</small>
              </div>
              <em><Hace iso={orden.desde} /></em>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

// ── Por arrancar ────────────────────────────────────────────────────────────

function PorArrancar({ datos, aviso }: { datos: TableroProduccion | null; aviso: string | null }) {
  const paso = datos?.pasos.find((p) => p.clave === "orden_trabajo")
  const lista = paso?.ordenes ?? []
  const total = paso?.total ?? 0

  return (
    <section className="pa-card pp-box" aria-label="Por arrancar">
      <div className="pa-ch">
        <h2 className="pa-tt">
          Por arrancar
          <small>{datos ? `${plural(total, "orden espera", "órdenes esperan")} entrar a la planta` : <Subtitulo aviso={aviso} />}</small>
        </h2>
        <Link href="/ordenes" className="pp-link">Ver órdenes</Link>
      </div>
      {!datos ? (
        aviso ? <p className="pp-nada">{aviso}</p> : <FilasMolde filas={4} />
      ) : lista.length === 0 ? (
        <p className="pp-nada">No hay órdenes esperando para arrancar.</p>
      ) : (
        <div className="pp-lista tope">
          {lista.map((o) => (
            <Link key={o.id} href={ficha(o.id)} className="pp-fila">
              <span className="pp-f-i"><ClipboardList strokeWidth={2.2} aria-hidden /></span>
              <div>
                <b><span className="pp-ot">{o.numero}</span> · {o.cliente ?? "Sin cliente"}</b>
                <small>
                  {o.producto ?? "Sin producto cargado"}
                  {o.cantidad != null && ` · ${nf.format(o.cantidad)} u.`}
                </small>
              </div>
              <em><Hace iso={o.desde} /></em>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

// ── Resumen, chico ──────────────────────────────────────────────────────────

/**
 * La serie que existe es la de órdenes CARGADAS por mes
 * (`/api/reportes/ordenes-series`), no la de activas: por eso dice
 * «Cargadas por mes».
 */
function Activas({ stats, serie }: { stats: DashboardStats | null; serie: OrdenesSeriePunto[] }) {
  const est = stats?.ordenes_por_estado ?? {}
  const ult = serie.slice(-6)
  const max = Math.max(1, ...ult.map((d) => d.cantidad))
  return (
    <section className="pa-card pp-mini" aria-label="Órdenes activas">
      <div className="pp-m-t"><span>Órdenes activas</span>{ult.length > 1 && <span>Cargadas por mes</span>}</div>
      <div className="pp-act">
        <b className="pa-gr"><NumAnim value={stats?.ordenes_activas ?? 0} format={(n) => nf.format(Math.round(n))} /></b>
        <small>
          {plural(est.pendiente ?? 0, "pendiente", "pendientes")}<br />
          {nf.format(est.en_proceso ?? 0)} en producción
        </small>
        {ult.length > 1 && (
          <div className="pp-spark" role="img" aria-label={ult.map((d) => `${MESES_LARGOS[mesDe(d.mes)] ?? d.mes}: ${nf.format(d.cantidad)}`).join(", ")}>
            {ult.map((d, i) => (
              <i
                key={d.mes}
                className={cn(i === ult.length - 1 && "on")}
                style={{ height: `${Math.max((d.cantidad / max) * 100, 6)}%` }}
                title={`${MESES_LARGOS[mesDe(d.mes)] ?? d.mes}: ${plural(d.cantidad, "orden nueva", "órdenes nuevas")}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function PorEstado({ stats }: { stats: DashboardStats | null }) {
  const est = stats?.ordenes_por_estado ?? {}
  // Los cinco estados que manda el backend: el total sale de sumar ESTA lista.
  const items = [
    { label: "Completadas", valor: est.completada ?? 0, color: "var(--chart-1)" },
    { label: "En producción", valor: est.en_proceso ?? 0, color: "var(--chart-2)" },
    { label: "Pendientes", valor: est.pendiente ?? 0, color: "var(--chart-3)" },
    { label: "Borrador", valor: est.borrador ?? 0, color: "var(--chart-4)" },
    { label: "Canceladas", valor: est.cancelada ?? 0, color: "var(--chart-5)" },
  ]
  const total = items.reduce((s, i) => s + i.valor, 0)
  return (
    <section className="pa-card pp-mini" aria-label="Órdenes por estado">
      <div className="pp-m-t"><span>Por estado</span><span>{plural(total, "orden", "órdenes")}</span></div>
      <div className="pp-barra" aria-hidden>
        {total > 0 && items.filter((e) => e.valor > 0).map((e) => (
          <i key={e.label} style={{ width: `${(e.valor / total) * 100}%`, background: e.color }} />
        ))}
      </div>
      <div className="pp-ley">
        {items.map((e) => (
          <span key={e.label}><i style={{ background: e.color }} aria-hidden />{e.label} <b>{nf.format(e.valor)}</b></span>
        ))}
      </div>
    </section>
  )
}

function Ultimas({ stats }: { stats: DashboardStats | null }) {
  const orders = (stats?.ordenes_recientes ?? []).slice(0, 3)
  return (
    <section className="pa-card pp-mini" aria-label="Últimas órdenes">
      <div className="pp-m-t"><span>Últimas órdenes</span><Link href="/ordenes" className="pp-link">Ver todas</Link></div>
      <div className="pp-rec">
        {orders.length === 0 ? (
          <p>No hay órdenes registradas.</p>
        ) : orders.map((o) => (
          <Link key={o.id} href={ficha(o.id)}>
            <span className="pp-ot">{o.numero}</span>
            <span>{o.cliente_nombre || "Sin cliente"}</span>
            <span className={cn("pp-chip", ESTADO_CHIP[o.estado] ?? "neu")}>{ESTADO_LABEL[o.estado] ?? o.estado}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}
