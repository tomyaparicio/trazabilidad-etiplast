"use client"

/**
 * Esperas acumuladas y cuello de botella (RF-15).
 *
 * QUÉ MIDE, y la pantalla lo dice porque el nombre promete más de lo que el
 * dato da: el operario escanea al ENTRAR a su etapa, así que entre dos
 * escaneos hay una sola medición que contiene la cola y el trabajo de la
 * máquina juntos. Para encontrar el cuello alcanza —donde el trabajo se
 * acumula, se acumula igual por lentitud que por fila—, pero el reporte no
 * puede atribuir la causa, y entonces no la afirma.
 *
 * Agrupado por máquina sólo aparece impresión: es la única etapa que elige
 * máquina al escanear. En extrusión y troquelado son intercambiables.
 */

import { TriangleAlert } from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

import { ICONO_ETAPA } from "./estimaciones-tabla"
import { Pestanas, TARJETA, TarjetaCabecera } from "./estados"
import type { EsperaAgrupacion, EsperaFila, ReporteEsperas } from "@/lib/api/types"

/**
 * Rótulos de las etapas. La `etiqueta` que manda el backend sale de
 * `etapa.capitalize()` sobre la clave cruda, que da «Impresion» sin tilde: la
 * clave es un identificador, no un texto para mostrar. Al agrupar por máquina
 * o por mes la etiqueta del backend sí sirve —es el nombre de la máquina o el
 * mes— y se usa tal cual.
 */
const ETIQUETA_ETAPA: Record<string, string> = {
  extrusion: "Extrusión",
  impresion: "Impresión",
  troquelado: "Troquelado",
}

const AGRUPACIONES: { valor: EsperaAgrupacion; label: string }[] = [
  { valor: "etapa", label: "Por etapa" },
  { valor: "maquina", label: "Por máquina" },
  { valor: "turno", label: "Por turno" },
  { valor: "mes", label: "Por mes" },
]

/** «1 día» y no «1 días»: el reporte lo lee gente, no un parser. */
function dias(n: number): string {
  return `${n.toLocaleString("es-AR")} ${n === 1 ? "día" : "días"}`
}

export function EsperasTabla({
  datos,
  agrupar,
  onAgrupar,
}: {
  /** null: todavía no llegó. */
  datos: ReporteEsperas | null
  agrupar: EsperaAgrupacion
  onAgrupar: (a: EsperaAgrupacion) => void
}) {
  const filas = datos?.filas ?? []
  const total = filas.reduce((acc, f) => acc + f.dias_acumulados, 0)
  const maximo = Math.max(1, ...filas.map((f) => f.dias_acumulados))

  /** Agrupado por etapa manda el mapa local; en los otros casos, el backend. */
  const rotulo = (f?: EsperaFila) =>
    f == null ? "" : agrupar === "etapa" ? ETIQUETA_ETAPA[f.clave] ?? f.etiqueta : f.etiqueta

  const encabezado = agrupar === "mes" ? "Mes" : agrupar === "maquina" ? "Máquina" : agrupar === "turno" ? "Turno" : "Etapa"

  return (
    <section className={TARJETA}>
      <TarjetaCabecera
        titulo="Dónde se acumula el trabajo"
        subtitulo="Días que las órdenes pasaron en cada etapa, máquina, turno o mes"
      />

      <div className="mt-[1.125rem]">
        <Pestanas
          items={AGRUPACIONES.map((a) => ({ value: a.valor, label: a.label }))}
          value={agrupar}
          onChange={onAgrupar}
          label="Agrupar esperas"
        />
      </div>

      {/* El cuello, dicho con palabras antes de la tabla: es la conclusión del
          reporte, y leerla no tendría que depender de comparar números a ojo. */}
      {datos?.cuello && (
        <div className="mt-4 flex items-center gap-3.5 rounded-[1.25rem] bg-warn-soft px-4 py-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-card text-warn">
            <TriangleAlert className="size-5" strokeWidth={1.75} />
          </span>
          <p className="text-[1.0625rem] font-bold text-foreground">
            El cuello de botella está en {rotulo(datos.filas[0])}
            <span className="font-medium text-foreground-2">
              {" "}: acumula {dias(datos.filas[0]?.dias_acumulados ?? 0)} de los{" "}
              {total.toLocaleString("es-AR", { maximumFractionDigits: 1 })} medidos en el rango.
            </span>
          </p>
        </div>
      )}

      {!datos ? (
        <div className="mt-4">
          <AvisoCargando>Cargando las esperas…</AvisoCargando>
          {["w-4/5", "w-3/5", "w-2/5"].map((ancho) => (
            <div key={ancho} className="grid min-h-[4.25rem] grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-4 border-b border-border px-1 last:border-0">
              <Skeleton className="h-4 w-3/5 rounded-full" />
              <Skeleton className={`h-4 ${ancho} rounded-full`} />
            </div>
          ))}
        </div>
      ) : datos.filas.length === 0 ? (
        <p className="mt-5 rounded-2xl bg-subtle px-5 py-4 text-base font-semibold text-foreground-2">
          No hay escaneos consecutivos en el rango: una etapa se mide entre su
          escaneo y el siguiente, así que hacen falta al menos dos.
        </p>
      ) : (
        <div className="mt-4">
          {/* Encabezado (sólo desde md; en celular cada fila se rotula sola). */}
          <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.8fr)] gap-4 border-b border-border px-1 pb-3 text-[0.875rem] font-semibold text-muted-foreground md:grid">
            <span>{encabezado}</span>
            <span>Días acumulados</span>
            <span>Promedio por orden</span>
            <span>Pases medidos</span>
          </div>
          <ul>
            {datos.filas.map((f) => {
              const esCuello = datos.cuello === f.clave
              const Icono = agrupar === "etapa" ? ICONO_ETAPA[f.clave] : undefined
              return (
                <li
                  key={f.clave}
                  className="grid grid-cols-2 items-center gap-x-4 gap-y-2 border-b border-border px-1 py-4 last:border-0 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.8fr)]"
                >
                  <span className="col-span-2 inline-flex items-center gap-2.5 text-[1.0625rem] font-bold text-foreground md:col-span-1">
                    {Icono && <Icono className="size-5 shrink-0 text-lila" strokeWidth={1.75} />}
                    {rotulo(f)}
                  </span>
                  <span className="col-span-2 flex items-center gap-3 md:col-span-1">
                    <span className="h-3.5 flex-1 overflow-hidden rounded-full bg-subtle">
                      <span
                        className={`block h-full rounded-full ${esCuello ? "bg-lila" : "bg-lila-soft"}`}
                        style={{ width: `${Math.round((f.dias_acumulados / maximo) * 100)}%` }}
                      />
                    </span>
                    <b className="w-20 shrink-0 text-right text-base font-bold tabular-nums text-foreground">
                      {f.dias_acumulados.toLocaleString("es-AR")} d
                    </b>
                  </span>
                  <span className="text-base tabular-nums text-foreground">
                    <span className="block text-[0.875rem] text-muted-foreground md:hidden">Promedio por orden</span>
                    {f.dias_promedio?.toLocaleString("es-AR") ?? "—"}
                  </span>
                  {/* El denominador del promedio: con un solo pase medido, un
                      promedio no describe nada todavía. */}
                  <span className="text-base tabular-nums text-foreground-2">
                    <span className="block text-[0.875rem] text-muted-foreground md:hidden">Pases medidos</span>
                    {f.pases}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <p className="mt-5 text-[0.9375rem] leading-relaxed text-foreground-2">
        Se mide el tiempo que la orden pasó en cada etapa, entre su escaneo y el
        siguiente. Eso incluye la espera en cola y el trabajo de la máquina
        juntos: con un escaneo por etapa no se pueden separar, así que el
        reporte muestra dónde se acumula el trabajo, no por qué.
        {agrupar === "turno" && (
          <>
            {" "}
            El turno es el de la hora en que se escaneó cada etapa; los horarios
            los define el administrador en Parámetros de producción.
          </>
        )}
        {agrupar === "maquina" && (
          <>
            {" "}
            Agrupado por máquina aparece sólo impresión, la única etapa que
            elige máquina al escanear.
          </>
        )}
      </p>
    </section>
  )
}
