"use client"

/**
 * Pestaña «Comercial» del Panel de control — copia de la maqueta aprobada
 * «PanelCom» del canvas. La cartera de un vistazo:
 *
 *  - «Cartera comercial» (azul): marcas, razones sociales y productos.
 *  - «Marcas por rubro» y «Marcas por provincia»: rankings en barras, con la
 *    cantidad y el porcentaje sobre el total de marcas.
 *  - A la derecha, «Para completar»: marcas sin razón social, sin productos y
 *    sin rubro — los datos que faltan en las fichas.
 *
 * Todo sale de `DashboardStats` (`GET /api/dashboard/stats`). Medidas y
 * nombres de clase en panel-com.css.
 */
import Link from "next/link"
import { MarcaAgua } from "@/components/marca-agua"
import { ArrowUpRight, Building2, Check, Package, Tag, type LucideIcon } from "lucide-react"
import type { NumerosComerciales } from "@/types/database"
import { AvisoCargando, Skeleton, SkeletonTexto } from "@/components/ui/skeleton"
import { NumAnim, nf } from "./piezas"
import "./panel-admin.css"
import "./panel-com.css"

type Fila = { nombre: string; cantidad: number }

const SIN_RUBRO = "Sin rubro"

function plural(n: number, uno: string, varios: string) {
  return `${nf.format(n)} ${n === 1 ? uno : varios}`
}

function pct(parte: number, total: number) {
  return total ? Math.round((parte / total) * 100) : 0
}

export function TabComercial({ stats }: { stats: NumerosComerciales | null }) {
  const marcas = stats?.total_clientes ?? 0

  // «Sin rubro» no es un rubro: va a «Para completar». Los rubros sin marcas
  // no suman al ranking. Hasta diez renglones: si hay más, los nueve primeros
  // y el resto junto, así las barras suman el total y no sólo el top.
  const todos = stats?.rubros ?? []
  const sinRubro = todos.find((r) => r.nombre === SIN_RUBRO)?.cantidad ?? 0
  const rubros = todos.filter((r) => r.nombre !== SIN_RUBRO && r.cantidad > 0).sort((a, b) => b.cantidad - a.cantidad)
  const filasRubro: Fila[] = rubros.length > 10
    ? [...rubros.slice(0, 9), { nombre: `Otros ${rubros.length - 9} rubros`, cantidad: rubros.slice(9).reduce((s, r) => s + r.cantidad, 0) }]
    : rubros
  const provincias = (stats?.provincias ?? []).filter((p) => p.cantidad > 0).slice(0, 10)

  return (
    <div className="pc-grid">
      {!stats && <AvisoCargando>Cargando la cartera…</AvisoCargando>}
      <section className="pc-hero bg-hero" aria-label="Cartera comercial">
        <MarcaAgua />
        <div className="pc-h-top">
          <span>Cartera comercial</span>
          <Link href="/clientes" className="pa-circ" aria-label="Abrir clientes">
            <ArrowUpRight strokeWidth={2.4} aria-hidden />
          </Link>
        </div>
        <div className="pc-datos">
          <Dato n={stats?.total_clientes} titulo="marcas" sub="en cartera" />
          <Dato n={stats?.total_razones_sociales} titulo="razones sociales" sub="para facturar" />
          <Dato n={stats?.total_productos} titulo="productos" sub="configurados" />
        </div>
      </section>

      <Ranking
        clase="pc-rub"
        titulo="Marcas por rubro"
        sub={stats ? `${plural(rubros.length, "rubro", "rubros")}, ${plural(marcas - sinRubro, "marca con rubro", "marcas con rubro")}` : <SkeletonTexto className="w-48" />}
        filas={filasRubro}
        total={marcas}
        vacio="Ninguna marca tiene rubro cargado."
        cargando={!stats}
      />
      <Ranking
        clase="pc-prov"
        titulo="Marcas por provincia"
        sub={!stats ? <SkeletonTexto /> : provincias.length === 10 ? "Las 10 con más marcas" : `${plural(provincias.length, "provincia", "provincias")} con marcas`}
        filas={provincias}
        total={marcas}
        vacio="Ninguna marca tiene provincia cargada."
        cargando={!stats}
      />

      <section className="pa-card pc-lado" aria-label="Para completar">
        <div className="pa-ch">
          <h2 className="pa-tt">
            Para completar
            <small>Datos que faltan en las fichas</small>
          </h2>
          <Link href="/clientes" className="pc-link">Ver clientes</Link>
        </div>
        {!stats ? (
          <div className="pc-faltas">
            {[0, 1, 2].map((i) => (
              <div key={i} className="pc-falta">
                <Skeleton className="size-12 shrink-0 rounded-full" />
                <div className="pc-f-txt gap-2.5">
                  <Skeleton className="h-9 w-16 rounded-xl" />
                  <Skeleton className="h-4 w-4/5 rounded-full" />
                  <Skeleton className="h-3 w-full rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="pc-faltas">
            <Falta icono={Building2} n={stats.marcas_sin_rs} marcas={marcas}
              faltan={["marca sin razón social", "marcas sin razón social"]} completo="Todas las marcas tienen razón social" />
            <Falta icono={Package} n={marcas - stats.marcas_con_productos} marcas={marcas}
              faltan={["marca sin productos", "marcas sin productos"]} completo="Todas las marcas tienen productos" />
            <Falta icono={Tag} n={sinRubro} marcas={marcas}
              faltan={["marca sin rubro", "marcas sin rubro"]} completo="Todas las marcas tienen rubro" />
          </div>
        )}
      </section>
    </div>
  )
}

function Dato({ n, titulo, sub }: { n: number | undefined; titulo: string; sub: string }) {
  return (
    <div className="pc-dato">
      <b className="pa-gr">
        {n == null ? <SkeletonTexto className="w-[1.6em] rounded-xl bg-white/20" /> : <NumAnim value={n} format={(v) => nf.format(Math.round(v))} />}
      </b>
      <span><strong>{titulo}</strong><small>{sub}</small></span>
    </div>
  )
}

function Ranking({ clase, titulo, sub, filas, total, vacio, cargando }: {
  clase: string; titulo: string; sub: React.ReactNode; filas: Fila[]; total: number; vacio: string; cargando: boolean
}) {
  const max = Math.max(1, ...filas.map((f) => f.cantidad))
  return (
    <section className={`pa-card pc-rank ${clase}`} aria-label={titulo}>
      <div className="pa-ch">
        <h2 className="pa-tt">{titulo}<small>{sub}</small></h2>
      </div>
      {cargando ? (
        <div className="pc-filas">
          {[92, 78, 64, 52, 44, 36, 28, 20].map((ancho) => (
            <div key={ancho} className="pc-fila">
              <span className="pc-nom"><SkeletonTexto className="w-4/5" /></span>
              <span className="pc-barra"><i className="animate-pulse" style={{ width: `${ancho}%`, background: "var(--skeleton)" }} /></span>
              <b><SkeletonTexto className="w-6" /></b>
              <em><SkeletonTexto className="w-8" /></em>
            </div>
          ))}
        </div>
      ) : filas.length === 0 ? (
        <p className="pc-nada">{vacio}</p>
      ) : (
        <div className="pc-filas">
          {filas.map((f) => (
            <div key={f.nombre} className="pc-fila">
              <span className="pc-nom" title={f.nombre}>{f.nombre}</span>
              <span className="pc-barra" aria-hidden><i style={{ width: `${(f.cantidad / max) * 100}%` }} /></span>
              <b>{nf.format(f.cantidad)}</b>
              <em>{pct(f.cantidad, total)}%</em>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Falta({ icono: Icono, n, marcas, faltan, completo }: {
  icono: LucideIcon; n: number; marcas: number; faltan: [string, string]; completo: string
}) {
  const tienen = pct(marcas - n, marcas)
  return (
    <Link href="/clientes" className="pc-falta">
      <span className={`pc-f-i ${n > 0 ? "warn" : "ok"}`}>
        {n > 0 ? <Icono strokeWidth={2.2} aria-hidden /> : <Check strokeWidth={2.4} aria-hidden />}
      </span>
      <div className="pc-f-txt">
        {n > 0 && <b className="pa-gr">{nf.format(n)}</b>}
        <strong>{n > 0 ? (n === 1 ? faltan[0] : faltan[1]) : completo}</strong>
        <small>de {plural(marcas, "marca", "marcas")}</small>
        <span className="pc-prog" aria-hidden><i style={{ width: `${tienen}%` }} /></span>
        <small className="pc-pct">{tienen}% de las marcas ya lo tienen</small>
      </div>
    </Link>
  )
}
