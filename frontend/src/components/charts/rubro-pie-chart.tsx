"use client"

import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend, Label } from "recharts"
import { PieChart as PieChartIcon } from "lucide-react"

// Paleta del rediseño: --chart-1..5 (cambian solas con el tema).
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

interface RubroPieChartProps {
  data: Array<{ nombre: string; cantidad: number }>
  total?: number
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: Array<{ name: string; value: number }> }) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-popover border border-border text-[0.9375rem] px-4 py-3 rounded-2xl shadow-xl">
        <p className="font-semibold text-foreground">{payload[0]?.name}</p>
        <p className="text-lila font-semibold mt-0.5">{new Intl.NumberFormat("es-AR").format(payload[0]?.value)} clientes</p>
      </div>
    )
  }
  return null
}

export function RubroPieChart({ data, total }: RubroPieChartProps) {
  const nf = new Intl.NumberFormat("es-AR")

  return (
    <div className="bg-card rounded-3xl p-6 shadow-card dark:border dark:border-border h-full">
      <div className="flex items-center gap-3.5 mb-6">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-subtle">
          <PieChartIcon className="size-5 text-lila" strokeWidth={1.5} />
        </div>
        <div>
          <h3 className="font-display text-[1.3125rem] leading-tight font-bold text-foreground">Distribución por Rubro</h3>
          <p className="text-[0.9375rem] text-foreground-2">{nf.format(data.length)} categorías activas</p>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={data}
            dataKey="cantidad"
            nameKey="nombre"
            cx="50%"
            cy="46%"
            innerRadius={70}
            outerRadius={108}
            paddingAngle={3}
            strokeWidth={0}
          >
            {data.map((_, index) => (
              <Cell key={index} fill={COLORS[index % COLORS.length]} style={{ fill: COLORS[index % COLORS.length] }} />
            ))}
            {total != null && (
              <Label
                content={({ viewBox }) => {
                  const { cx, cy } = viewBox as { cx: number; cy: number }
                  return (
                    <g>
                      <text
                        x={cx} y={cy - 6}
                        textAnchor="middle"
                        fill="var(--foreground)"
                        fontSize={36}
                        fontWeight={700} style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {nf.format(total)}
                      </text>
                      <text
                        x={cx} y={cy + 18}
                        textAnchor="middle"
                        fill="var(--muted-foreground)"
                        fontSize={14}
                        
                      >
                        Clientes
                      </text>
                    </g>
                  )
                }}
              />
            )}
          </Pie>
          <Tooltip content={<CustomTooltip />} />
          <Legend
            wrapperStyle={{ fontSize: "15px", paddingTop: "16px" }}
            formatter={(value: string) => <span className="text-foreground-2">{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
