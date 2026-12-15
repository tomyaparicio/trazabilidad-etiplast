/**
 * Cómo se muestra una cobranza: plata, fechas, medio y estado del cheque.
 *
 * Está suelto de los componentes a propósito: el panel de números, el listado y
 * el formulario tienen que decir lo MISMO con las mismas palabras y los mismos
 * colores. Si cada uno armara su badge, el día que un cheque se rechace la
 * pantalla podría mostrarlo de tres maneras distintas.
 */

import { Banknote, Landmark, Scroll } from "lucide-react"
import type { Cobranza, EstadoCheque, MedioCobranza } from "@/lib/api/types"

const nf = new Intl.NumberFormat("es-AR")

/** Plata redondeada a peso: en cobranzas los centavos son ruido visual. */
export const money = (v?: number | null) => "$ " + nf.format(Math.round(v ?? 0))
export const cantidad = (v?: number | null) => nf.format(v ?? 0)

export const fmtFecha = (f?: string | null) => {
  if (!f) return "—"
  const [y, m, d] = f.split("-").map(Number)
  if (!y || !m || !d) return "—"
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

/** «2026-12» → «dic 2026». El backend agrupa el calendario por mes. */
export const fmtMes = (mes: string) => {
  const [y, m] = mes.split("-").map(Number)
  if (!y || !m || m < 1 || m > 12) return mes
  return `${MESES_CORTOS[m - 1]} ${y}`
}

/** El cheque primero: es el medio con el que paga la mayoría de los clientes. */
export const MEDIOS: { valor: MedioCobranza; label: string }[] = [
  { valor: "cheque", label: "Cheque" },
  { valor: "transferencia", label: "Transferencia" },
  { valor: "efectivo", label: "Efectivo" },
]

export const ESTADOS_CHEQUE: { valor: EstadoCheque; label: string }[] = [
  { valor: "en_cartera", label: "En cartera" },
  { valor: "depositado", label: "Depositado" },
  { valor: "acreditado", label: "Acreditado" },
  { valor: "rechazado", label: "Rechazado" },
]

export const labelMedio = (m: MedioCobranza) => MEDIOS.find((x) => x.valor === m)?.label ?? m
export const labelEstado = (e: EstadoCheque) => ESTADOS_CHEQUE.find((x) => x.valor === e)?.label ?? e

const ICONO_MEDIO = {
  efectivo: Banknote,
  transferencia: Landmark,
  cheque: Scroll,
} as const

export function MedioEtiqueta({ medio }: { medio: MedioCobranza }) {
  const Icono = ICONO_MEDIO[medio] ?? Scroll
  return (
    <span className="inline-flex items-center gap-3 text-base font-bold text-foreground md:text-[1.0625rem]">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-foreground-2">
        <Icono className="size-5" strokeWidth={1.9} />
      </span>
      {labelMedio(medio)}
    </span>
  )
}

/**
 * Variante del `<Badge>` para cada paso del cheque, con el mismo significado
 * que ya usa el resto del ERP: verde = plata que YA entró, amarillo = todavía
 * falta, rojo = el problema. `depositado` es de aviso igual que `en_cartera`
 * porque depositar no es cobrar — el banco todavía puede rechazarlo.
 */
export const VARIANTE_ESTADO: Record<EstadoCheque, "warn" | "ok" | "bad"> = {
  en_cartera: "warn",
  depositado: "warn",
  acreditado: "ok",
  rechazado: "bad",
}

/** ¿El importe de esta cobranza ya es plata en la cuenta? */
export const esPlata = (c: Cobranza) => c.medio !== "cheque" || c.cheque_estado === "acreditado"

/**
 * El color del importe, con el MISMO significado que el estado del cheque.
 *
 * Vive acá y no en cada vista porque el importe se dibuja en dos lugares —la
 * tabla del escritorio y la ficha del celular— y el día que los dos colores se
 * desfasen, la misma cobranza se vería «ya entró» en un lado y «falta» en el
 * otro.
 */
export const claseImporte = (c: Cobranza) =>
  c.cheque_estado === "rechazado"
    ? "text-bad line-through"
    : esPlata(c)
      ? "text-ok"
      : "text-warn"

/**
 * El N° de cheque y el banco, cada uno como dato suelto.
 *
 * Devuelve las partes en vez de un string armado para que quien lo dibuja
 * pueda dejar que la LÍNEA se parta sin partir ningún dato: el N° es un código
 * y no se corta nunca, el nombre del banco es prosa y puede envolver.
 */
export const datosCheque = (c: Cobranza) => ({
  numero: c.cheque_numero ? `N° ${c.cheque_numero}` : null,
  banco: c.cheque_banco || null,
})
