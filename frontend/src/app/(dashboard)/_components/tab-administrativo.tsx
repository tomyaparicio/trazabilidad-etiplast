"use client"

/**
 * Pestaña «Administrativo» del Panel de control — copia de la maqueta aprobada
 * «PanelAdmin» del canvas (misma estructura y mismos estilos: `panel-admin.css`).
 *
 * Columna 1: facturación del período (con la variación y lo cobrado) y la
 * facturación por mes. Columna 2: accesos (nueva orden, clientes) y la tasa
 * de aprobación. Columna 3: cuatro números. Abajo, de dónde sale «facturación».
 *
 * Todo sale de `DashboardFinanzas` (facturas y presupuestos), con el filtro de
 * año y mes del encabezado. Sólo la ven los roles con la vista `panel_administrativo`.
 */
import Link from "next/link"
import { ArrowDownRight, ArrowUpRight, ClipboardList, Clock, FileText, Receipt, Users, Wallet } from "lucide-react"
import type { DashboardFinanzas } from "@/types/database"
import { MarcaAgua } from "@/components/marca-agua"
import { cn } from "@/lib/utils"
import { MESES, MESES_LARGOS, NumAnim, mesDe, money, nf } from "./piezas"
import "./panel-admin.css"

type Icono = React.ComponentType<{ className?: string; strokeWidth?: number }>

/** Unidad del gráfico según el tamaño de los montos, para que la pastilla sea corta. */
function escala(max: number) {
  if (max >= 1_000_000) return { div: 1_000_000, sub: "En millones de pesos", dec: 2 }
  if (max >= 1_000) return { div: 1_000, sub: "En miles de pesos", dec: 1 }
  return { div: 1, sub: "En pesos", dec: 0 }
}

export function TabAdministrativo({
  fin, anio, mes, puedeCrearOrden,
}: {
  fin: DashboardFinanzas | null
  anio: number | ""
  mes: number | ""
  puedeCrearOrden: boolean
}) {
  const periodo = anio ? (mes ? `${MESES_LARGOS[(mes as number) - 1].replace(/^./, (c) => c.toUpperCase())} ${anio}` : `Año ${anio}`) : "Histórico"

  // ── Barras: el mes elegido o, si no hay, el último de la serie ──
  const serie = fin?.facturacion_mensual ?? []
  const idxSel = anio && mes ? serie.findIndex((d) => d.mes === `${anio}-${String(mes).padStart(2, "0")}`) : -1
  const hot = idxSel >= 0 ? idxSel : serie.length - 1
  const max = Math.max(...serie.map((d) => d.monto), 0)
  const { div, sub, dec } = escala(max)
  const fmtCorto = new Intl.NumberFormat("es-AR", { maximumFractionDigits: dec })
  const actual = serie[hot]
  const previo = serie[hot - 1]
  // El «12,7% más que noviembre» del globo sólo si hay mes anterior con plata.
  const variacion = actual && previo && previo.monto > 0 ? ((actual.monto - previo.monto) / previo.monto) * 100 : null
  const pctFmt = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 })
  const detalleGlobo =
    variacion === null || !previo ? null
    : `${pctFmt.format(Math.abs(variacion))}% ${variacion >= 0 ? "más" : "menos"} que ${MESES_LARGOS[mesDe(previo.mes)]}`
  // El globo se apoya del lado de adentro de la tarjeta.
  const globoIzq = hot < serie.length / 2

  // ── Chip del hero: la variación que calcula el backend (mes vs. su anterior) ──
  const mom = fin?.facturacion_mom ?? null
  // Sin mes elegido, el backend compara los dos últimos meses de la serie:
  // se dice cuáles, porque el número grande es el total del período.
  const ultimo = serie[serie.length - 1]
  const anteUltimo = serie[serie.length - 2]
  const contraQue = mes
    ? "vs mes anterior"
    : ultimo && anteUltimo
      ? `${MESES_LARGOS[mesDe(ultimo.mes)]} vs ${MESES_LARGOS[mesDe(anteUltimo.mes)]}`
      : "vs mes anterior"

  const tasa = Math.max(0, Math.min(100, Math.round(fin?.tasa_aprobacion ?? 0)))

  return (
    <>
      <div className="pa-grid">
        {/* ── Facturación del período ── */}
        <section className="pa-hero bg-hero">
          <div className="pa-h-top">
            <span>Facturación · {periodo}</span>
            <Link className="pa-circ" href="/facturas" aria-label="Abrir facturas" title="Abrir facturas">
              <ArrowUpRight aria-hidden strokeWidth={2.4} />
            </Link>
          </div>
          <p className="pa-h-num pa-gr">
            <small className="pa-mon">$</small>
            <NumAnim value={fin?.facturacion_total ?? 0} format={(n) => nf.format(Math.round(n))} />
          </p>
          <p className="pa-h-sub">
            {mom !== null && (
              <>
                <span className="pa-h-var">
                  {mom < 0 ? <ArrowDownRight aria-hidden strokeWidth={2.6} /> : <ArrowUpRight aria-hidden strokeWidth={2.6} />}
                  {mom > 0 ? "+" : ""}{nf.format(mom)}%
                </span>
                <span>{contraQue} ·</span>
              </>
            )}
            <b>Cobrado <NumAnim value={fin?.facturacion_completadas ?? 0} format={money} /></b>
          </p>
          <MarcaAgua />
        </section>

        {/* ── Accesos ── */}
        <div className="pa-links">
          {puedeCrearOrden && (
            <Acceso href="/ordenes/nueva" icon={ClipboardList} titulo="Nueva orden de trabajo" desc="Cargar una OT para producción" cta="Crear orden" />
          )}
          <Acceso href="/clientes" icon={Users} titulo="Clientes" desc="Marcas, presentaciones y datos" cta="Ver clientes" />
        </div>

        {/* ── Facturación por mes ── */}
        <section className="pa-card pa-chart">
          <div className="pa-ch">
            <h2 className="pa-tt">Facturación por mes<small>{sub}</small></h2>
            <span className="pa-pildora">{anio || "Últimos 8 meses"}</span>
          </div>
          {!serie.some((d) => d.monto > 0) ? (
            <p className="pa-vacio">Aún no hay facturación para graficar.</p>
          ) : (
            <div className="pa-brs-wrap">
              <div
                className="pa-brs"
                style={{
                  gridTemplateColumns: `repeat(${serie.length}, minmax(0, 1fr))`,
                  // Doce pastillas no entran en un celular: la grilla pide su ancho y se desliza.
                  ["--pa-brs-min" as string]: serie.length > 6 ? "40rem" : "0",
                }}
              >
                {serie.map((d, i) => {
                  const on = i === hot
                  const alto = d.monto > 0 ? Math.max((d.monto / max) * 94, 6) : 3
                  return (
                    <div key={d.mes} className={cn("pa-br", on && "on")} title={`${MESES_LARGOS[mesDe(d.mes)] ?? d.mes}: ${money(d.monto)}`}>
                      <div className="pa-br-c">
                        <i className="bar-grow" style={{ height: `${alto}%`, animationDelay: `${i * 50}ms` }}>
                          {/* Sin plata ese mes la barra es una rayita: el globo no tiene qué señalar. */}
                          {on && actual && actual.monto > 0 && (
                            <em className={cn("pa-tip", globoIzq && "izq")}>
                              <b>{money(actual.monto)}</b>
                              {detalleGlobo && <small>{detalleGlobo}</small>}
                            </em>
                          )}
                        </i>
                      </div>
                      <span className="pa-br-v">{d.monto > 0 ? fmtCorto.format(d.monto / div) : "—"}</span>
                      <span className="pa-br-m">{MESES[mesDe(d.mes)] ?? d.mes}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {/* ── Tasa de aprobación ── */}
        <section className="pa-card pa-tasa">
          <div className="pa-ch">
            <h2 className="pa-tt">Tasa de aprobación</h2>
            <Link className="pa-circ" href="/presupuestos" aria-label="Ver presupuestos" title="Ver presupuestos">
              <ArrowUpRight aria-hidden strokeWidth={2.4} />
            </Link>
          </div>
          <div className="pa-gg">
            <div className="pa-gg-g">
              <svg viewBox="0 0 240 132" aria-hidden>
                <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="var(--subtle)" strokeWidth="24" strokeLinecap="round" pathLength={100} />
                {tasa > 0 && (
                  <path d="M 20 120 A 100 100 0 0 1 220 120" fill="none" stroke="var(--lila)" strokeWidth="24" strokeLinecap="round" pathLength={100} strokeDasharray={`${tasa} 100`} />
                )}
              </svg>
              <div className="pa-gg-c pa-gr" role="img" aria-label={`Tasa de aprobación: ${tasa}%`}>{tasa}%</div>
            </div>
            <div className="pa-gg-e" aria-hidden><span>0%</span><span>100%</span></div>
          </div>
          <p className="pa-gg-s">
            <b>{nf.format(fin?.presupuestos_aprobados ?? 0)} de {nf.format(fin?.presupuestos_total ?? 0)}</b> presupuestos ganados
          </p>
        </section>

        {/* ── Números ── */}
        <div className="pa-kpis">
          <Kpi icon={FileText} label="Presup. aprobados" valor={fin?.presupuestos_aprobados_monto ?? 0} pie={`${nf.format(fin?.presupuestos_aprobados ?? 0)} presupuestos`} />
          <Kpi icon={Clock} label="Por aprobar" valor={fin?.presupuestos_pendientes_monto ?? 0} pie={`${nf.format(fin?.presupuestos_pendientes ?? 0)} pendientes`} />
          {/* El backend promedia el total de las facturas emitidas: es por factura, no por orden. */}
          <Kpi icon={Receipt} label="Ticket promedio" valor={fin?.ticket_promedio ?? 0} pie="por factura" />
          <Kpi icon={Wallet} label="Cobrado" valor={fin?.facturacion_completadas ?? 0} pie="facturas cobradas" />
        </div>
      </div>

      <p className="pa-nota">
        <Receipt aria-hidden strokeWidth={2.2} />
        Facturación = suma de las facturas emitidas (excluye las anuladas).
      </p>
    </>
  )
}

/** Acceso rápido (maqueta `.lnk`): toda la tarjeta es el link. */
function Acceso({ href, icon: Icon, titulo, desc, cta }: { href: string; icon: Icono; titulo: string; desc: string; cta: string }) {
  return (
    <Link href={href} className="pa-card pa-lnk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="pa-lk-i" aria-hidden><Icon strokeWidth={2.2} /></span>
      <span className="pa-lk-t">
        <b className="pa-tt">{titulo}</b>
        <span>{desc}</span>
      </span>
      <span className="pa-btn">{cta}<ArrowUpRight aria-hidden strokeWidth={2.4} /></span>
    </Link>
  )
}

/** Número (maqueta `.kpi`): rótulo con ícono arriba, monto y pie abajo. */
function Kpi({ icon: Icon, label, valor, pie }: { icon: Icono; label: string; valor: number; pie: string }) {
  return (
    <section className="pa-card pa-kpi">
      <div className="pa-k-t">
        <span>{label}</span>
        <span className="pa-et-i" aria-hidden><Icon strokeWidth={2.2} /></span>
      </div>
      <div>
        <b className="pa-k-n pa-gr"><NumAnim value={valor} format={money} /></b>
        <small>{pie}</small>
      </div>
    </section>
  )
}
