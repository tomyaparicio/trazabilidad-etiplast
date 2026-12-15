"use client"

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts"
import { Factory } from "lucide-react"
import type { ProduccionPunto } from "@/lib/api/types"

export type { ProduccionPunto }

// Paleta categórica del chart (recharts pinta `fill` como atributo SVG, donde var() no resuelve).
// Paleta del rediseño: --chart-1..5 (cambian solas con el tema).
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

type Metrica = "ots" | "cantidad" | "kg"

interface ProduccionBarChartProps {
  data: ProduccionPunto[]
  /** Métrica a graficar. Por defecto "cantidad". */
  metrica?: Metrica
  titulo?: string
  subtitulo?: string
}

const ETIQUETA_METRICA: Record<Metrica, string> = {
  ots: "órdenes",
  cantidad: "unidades",
  kg: "kg",
}

function CustomTooltip({
  active, payload, label, metrica,
}: {
  active?: boolean
  payload?: Array<{ value: number }>
  label?: string
  metrica: Metrica
}) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-popover border border-border text-[0.9375rem] px-4 py-3 rounded-2xl shadow-xl">
        <p className="font-semibold text-foreground">{label}</p>
        <p className="text-lila font-semibold mt-0.5">
          {new Intl.NumberFormat("es-AR").format(payload[0]?.value)} {ETIQUETA_METRICA[metrica]}
        </p>
      </div>
    )
  }
  return null
}

export function ProduccionBarChart({
  data,
  metrica = "cantidad",
  titulo = "Producción",
  subtitulo,
}: ProduccionBarChartProps) {
  return (
    <div className="bg-card rounded-3xl p-6 shadow-card dark:border dark:border-border h-full">
      <div className="flex items-center gap-3.5 mb-6">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-subtle">
          <Factory className="size-5 text-lila" strokeWidth={1.5} />
        </div>
        <div>
          <h3 className="font-display text-[1.3125rem] leading-tight font-bold text-foreground">{titulo}</h3>
          <p className="text-[0.9375rem] text-foreground-2">
            {subtitulo ?? `Por grupo · ${ETIQUETA_METRICA[metrica]}`}
          </p>
        </div>
      </div>
      {data.length === 0 ? (
        <div className="h-[18.75rem] flex items-center justify-center text-base text-foreground-2">
          Sin datos para el rango seleccionado
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fontSize: 14, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              dataKey="grupo"
              type="category"
              width={110}
              tick={{ fontSize: 14, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<CustomTooltip metrica={metrica} />}
              cursor={{ fill: "var(--muted)" }}
            />
            <Bar dataKey={metrica} radius={[0, 6, 6, 0]} maxBarSize={26}>
              {data.map((_, index) => (
                <Cell key={index} fill={COLORS[index % COLORS.length]} style={{ fill: COLORS[index % COLORS.length] }} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}
