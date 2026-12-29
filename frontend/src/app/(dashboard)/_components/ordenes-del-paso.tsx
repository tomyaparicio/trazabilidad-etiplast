"use client"

/**
 * Qué órdenes hay en un paso del recorrido: se abre al tocar una etapa de «En
 * la planta ahora». Lee los mismos datos que el número (`useTablero()`), así
 * que se actualiza sola con la ventana abierta y nunca dicen cosas distintas.
 */
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { SIGUIENTE_DE, estaTrabada, type ClavePaso, type OrdenEnPaso, type PasoTablero } from "@/lib/api/types"
import { desdeHaceCorto } from "@/lib/fechas"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { nf } from "./piezas"

const VACIO: Record<ClavePaso, string> = {
  orden_trabajo: "No queda ninguna orden esperando.",
  extrusion: "No hay ninguna orden en extrusión ahora.",
  impresion: "No hay ninguna orden en impresión ahora.",
  troquelado: "No hay ninguna orden en troquelado ahora.",
  finalizado: "Todavía no hay órdenes terminadas.",
}

function cuantas(paso: PasoTablero): string {
  const { clave, total, ordenes } = paso
  const uno = total === 1
  const base =
    clave === "orden_trabajo" ? (uno ? "1 orden todavía sin máquina" : `${nf.format(total)} órdenes todavía sin máquina`)
    : clave === "finalizado" ? (uno ? "1 orden terminada" : `${nf.format(total)} órdenes terminadas`)
    : uno ? "1 orden en esta etapa" : `${nf.format(total)} órdenes en esta etapa`
  // La lista viene con tope: si faltan, se dice.
  return ordenes.length < total ? `${base}. Acá están las ${nf.format(ordenes.length)} más nuevas.` : base
}

export function OrdenesDelPaso({ paso, titulo, abierto, onCerrar }: {
  paso: PasoTablero | null; titulo: string; abierto: boolean; onCerrar: () => void
}) {
  return (
    <Dialog open={abierto} onOpenChange={(si) => { if (!si) onCerrar() }}>
      <DialogContent className="flex max-w-2xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{paso && paso.total > 0 ? cuantas(paso) : "Sin órdenes"}</DialogDescription>
        </DialogHeader>
        {!paso || paso.ordenes.length === 0 ? (
          <p className="pp-nada">{paso ? VACIO[paso.clave] : ""}</p>
        ) : (
          <ul className="pp-quienes">
            {paso.ordenes.map((o) => <li key={o.id}><Renglon orden={o} clave={paso.clave} /></li>)}
          </ul>
        )}
        {paso && paso.ordenes.length < paso.total && (
          <Link href="/ordenes" className="pp-link self-start">Ver todas las órdenes</Link>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Renglon({ orden: o, clave }: { orden: OrdenEnPaso; clave: ClavePaso }) {
  const c = desdeHaceCorto(o.desde)
  const trabada = estaTrabada(clave, o.en_maquina)
  const donde = [o.maquina, o.operario].filter(Boolean).join(" · ")
  return (
    <Link href={`/ordenes/${o.id}`} className="pp-q">
      <span className="pp-q-datos">
        <span className="pp-q-top">
          <span className="pp-ot">{o.numero}</span>
          {c && <em>{c === "recién" ? c : `hace ${c}`}</em>}
        </span>
        <b>{o.cliente ?? "Sin cliente"}</b>
        <span>
          {o.producto ?? "Sin producto cargado"}
          {o.cantidad != null && ` · ${nf.format(o.cantidad)} u.`}
        </span>
        {donde && <span>{donde}</span>}
        {trabada && <span className="pp-chip warn">Ya pasó, falta {SIGUIENTE_DE[clave]}</span>}
      </span>
      <ChevronRight strokeWidth={2.2} aria-hidden />
    </Link>
  )
}
