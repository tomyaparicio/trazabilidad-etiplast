"use client"

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts"
import { BarChart3 } from "lucide-react"

// Paleta del rediseño: --chart-1..5 (cambian solas con el tema).
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

interface ProvinciaBarChartProps {
  data: Array<{ nombre: string; cantidad: number  }>
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-popover border border-border text-[0.9375rem] px-4 py-3 rounded-2xl shadow-xl">
        <p className="font-semibold text-foreground">{label}</p>
        <p className="text-lila font-semibold mt-0.5">{new Intl.NumberFormat("es-AR").format(payload[0]?.value)} clientes</p>
      </div>
    )
  }
  return null
}

export function ProvinciaBarChart({ data }: ProvinciaBarChartProps) {
  return (
    <div className="bg-card rounded-3xl p-6 shadow-card dark:border dark:border-border">
      <div className="flex items-center gap-3.5 mb-6">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-subtle">
          <BarChart3 className="size-5 text-lila" strokeWidth={1.5} />
        </div>
        <div>
          <h3 className="font-display text-[1.3125rem] leading-tight font-bold text-foreground">Top Provincias</h3>
          <p className="text-[0.9375rem] text-foreground-2">Distribución geográfica</p>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 20, top: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
          <XAxis type="number" tick={{ fontSize: 14, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
          <YAxis dataKey="nombre" type="category" width={88} tick={{ fontSize: 14, fill: "var(--muted-foreground)" }} axisLine={false} tickLine={false} />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: "var(--muted)" }} />
          <Bar dataKey="cantidad" radius={[0, 6, 6, 0]} maxBarSize={26}>
            {data.map((_, index) => <Cell key={index} fill={COLORS[index % COLORS.length]} style={{ fill: COLORS[index % COLORS.length] }} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
