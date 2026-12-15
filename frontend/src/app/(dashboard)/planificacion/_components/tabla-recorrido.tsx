"use client"

/**
 * La planilla de planta: una fila por orden, una columna por paso.
 *
 * Es la traducción de la «Planilla de Registro de Extrusión» que la empresa
 * usa en papel —`Fecha | Cliente | Producto/Cantidad | Ext. | Imp. | Troq.`—
 * con lo que al papel le falta: cuándo pasó cada etapa, quién la hizo y en qué
 * máquina. El papel sólo tiene casilleros binarios, así que se sabe EN QUÉ
 * etapa está un trabajo pero no DESDE CUÁNDO.
 *
 * ── La forma es la de la maqueta ─────────────────────────────────────────────
 *
 * Una grilla de siete columnas (la orden con su producto y su cliente, los cinco
 * pasos y el estado). Dos señales con significado fijo, las mismas que usa el
 * dashboard:
 *
 *   bloque azul con punto amarillo → el trabajo está ACÁ, ahora
 *   bloque ámbar con triángulo     → pasó y nadie lo escaneó en la etapa
 *                                    siguiente: hay que ir a destrabarlo
 *
 * La trabada se distingue también por la FORMA (triángulo, chip «Trabada» y una
 * barra en el borde de la fila): el tablero se mira de lejos y quien lo mira
 * puede ser daltónico.
 *
 * No usa `DataTable`: su `header` es `string` (acá lleva número y nombre) y no
 * deja marcar una fila.
 *
 * ── El celular ───────────────────────────────────────────────────────────────
 *
 * Ocho columnas no entran en 390 px, y achicar la letra está prohibido: los
 * usuarios son gente grande, de parado, en una planta. Tampoco scroll
 * horizontal: buscar una etapa deslizando con el celular en una mano no se
 * hace. Debajo de `lg` la misma fila se dibuja como un bloque: la posición
 * actual grande y el recorrido ya cumplido en un renglón de texto corrido. Se
 * pierde la lectura en columnas —que es el valor de la tabla— pero no se pierde
 * ningún dato, y las dos vistas salen del MISMO `FilaRecorrido`: no hay dos
 * lógicas que se puedan desincronizar.
 */
import { PASOS_ORDENADOS, TITULO_PASO, type ClavePaso } from "@/lib/api/types"
import type { CeldaPaso, FilaRecorrido, TonoEstado } from "@/lib/recorrido-ordenes"
import { Check, FileText, TriangleAlert } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"

const nf = new Intl.NumberFormat("es-AR")

/** Nombres cortos para el renglón de recorrido del celular, donde van en fila. */
const ABREV: Record<ClavePaso, string> = {
  orden_trabajo: "Orden",
  extrusion: "Extrusión",
  impresion: "Impresión",
  troquelado: "Troquelado",
  finalizado: "Cierre",
}

/**
 * El chip de Estado. Un tono por significado, los mismos cuatro en toda la app.
 *
 * `espera` va sin relleno: «sin arrancar» no es una novedad ni un problema, es
 * el estado por defecto de la cola de entrada, y pintarlo lo pondría a competir
 * con las dos señales que sí importan.
 */
const TONO: Record<TonoEstado, "info" | "warn" | "neutral" | "ok"> = {
  planta: "info",
  trabada: "warn",
  espera: "neutral",
  fin: "ok",
}

/** Las columnas de la planilla: la orden más ancha, los cinco pasos iguales y el estado fijo. */
const COLUMNAS = "grid grid-cols-[minmax(0,1.3fr)_repeat(5,minmax(0,1fr))_8.75rem] items-center gap-2.5"

export function TablaRecorrido({ filas, nota }: { filas: FilaRecorrido[]; nota?: string | null }) {
  if (filas.length === 0) return <SinOrdenes />

  return (
    <>
      <div className="hidden rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card lg:block">
        {/* `overflow-x-auto` como red de seguridad: en la tablet de planta
            (1024 px, con el menú abierto quedan ~690) las siete columnas no
            entran, y achicar la letra está prohibido. Ahí la planilla se
            desliza —y la columna de la orden queda clavada a la izquierda, así
            que nunca se pierde de vista de qué fila se está leyendo el
            recorrido—. */}
        <div className="overflow-x-auto">
          <div role="table" aria-label="Recorrido de cada orden por los cinco pasos" className="min-w-[62.5rem]">
            <div role="rowgroup">
              <div
                role="row"
                className={`${COLUMNAS} h-10 border-b border-border px-1 text-sm font-semibold text-muted-foreground`}
              >
                {/* Clavada: fondo OPACO (`bg-card`) para tapar lo que pasa por
                    debajo al deslizar. */}
                <span role="columnheader" className="sticky left-0 z-20 flex h-full items-center bg-card pl-1">
                  Orden
                </span>
                {PASOS_ORDENADOS.map((clave, i) => (
                  <span key={clave} role="columnheader" className="inline-flex items-center gap-2">
                    {/* El número del paso: el mismo recorrido de 5 que numera la
                        tira del dashboard. No son los ①②③ de la ficha impresa,
                        que numera las tres cosas que hace el operario. */}
                    <em className="grid size-6 shrink-0 place-items-center rounded-full bg-subtle text-[0.8125rem] font-semibold not-italic text-foreground-2">
                      {i + 1}
                    </em>
                    {TITULO_PASO[clave]}
                  </span>
                ))}
                <span role="columnheader">Estado</span>
              </div>
            </div>
            <div role="rowgroup">
              {filas.map((f) => (
                <div
                  key={f.id}
                  role="row"
                  className={`${COLUMNAS} border-b border-border px-1 py-3 last:border-b-0`}
                >
                  {/* La barra de aviso marca la fila ENTERA de una orden
                      trabada, además del triángulo y el chip: el color solo no
                      alcanza para quien no lo distingue. Va transparente en las
                      demás para que el texto no se corra entre una fila y otra. */}
                  <div
                    role="cell"
                    className={`sticky left-0 z-10 -my-3 flex min-w-0 flex-col justify-center self-stretch border-l-4 bg-card py-3 pl-2 ${
                      f.trabada ? "border-l-warn" : "border-l-transparent"
                    }`}
                  >
                    <Link href={`/ordenes?buscar=${f.numero}`} className="group block min-w-0">
                      {/* Sin cortar: «OT-0003» partido en «OT-» y «0003» es el
                          identificador de la fila roto al medio. */}
                      <span className="ot-code block leading-tight group-hover:underline">{f.numero}</span>
                      <span className="mt-0.5 block break-words text-base font-semibold leading-tight text-foreground">
                        {f.producto ?? "Sin producto cargado"}
                      </span>
                      {/* Cada dato envuelve ENTERO o no envuelve: el lote partido
                          por sus guiones salía en tres renglones y dejaba de
                          leerse como un código. Lo que se parte es la línea. */}
                      <span className="mt-0.5 flex flex-wrap gap-x-1.5 text-sm text-muted-foreground">
                        <span>
                          {f.cliente ?? "Sin cliente"}
                          {f.cantidad != null && <> · {nf.format(f.cantidad)} u</>}
                        </span>
                        {f.lote && <span className="whitespace-nowrap font-mono">{f.lote}</span>}
                      </span>
                    </Link>
                  </div>

                  {f.celdas.map((c, i) => (
                    <div key={PASOS_ORDENADOS[i]} role="cell" className="min-w-0">
                      <Celda celda={c} paso={PASOS_ORDENADOS[i]} />
                    </div>
                  ))}

                  <div role="cell">
                    <ChipEstado estado={f.estado} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        {nota && <p className="mt-3.5 text-sm text-muted-foreground">{nota}</p>}
      </div>

      {/* El celular: la misma fila, leída en vertical */}
      <ul className="flex flex-col gap-3 lg:hidden">
        {filas.map((f) => (
          <FilaChica key={f.id} fila={f} />
        ))}
      </ul>

      {nota && <p className="text-sm text-muted-foreground lg:hidden">{nota}</p>}
    </>
  )
}

/** Una celda de paso: una sola de las cinco cosas, nunca dos. */
function Celda({ celda, paso }: { celda: CeldaPaso; paso: ClavePaso }) {
  const base = "flex min-h-[3.625rem] min-w-0 items-center gap-2 rounded-2xl px-2.5 py-2"

  if (celda.estado === "pendiente") {
    return (
      <div className={`${base} justify-center text-[1.375rem] text-muted-foreground`}>
        <span aria-hidden="true">·</span>
        <span className="sr-only">Todavía no llegó a {TITULO_PASO[paso].toLowerCase()}</span>
      </div>
    )
  }

  // `cola` —emitida, todavía sin entrar a la planta— se dibuja como «acá,
  // ahora», igual que en la maqueta: dice hace cuánto espera para arrancar.
  if (celda.estado === "ahora" || celda.estado === "cola") {
    return (
      <div className={`${base} bg-hero text-white`}>
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full bg-gold shadow-[0_0_0_4px_rgba(245,235,74,0.25)]"
        />
        <span className="min-w-0">
          <span className="sr-only">
            {celda.estado === "cola" ? "Esperando para arrancar hace " : "Está acá ahora, hace "}
          </span>
          <b className="block text-[0.9375rem] font-bold leading-tight">
            {celda.cuando ? `hace ${celda.cuando}` : "recién"}
          </b>
          {(celda.quien || celda.estado === "cola") && (
            <small className="block break-words text-sm leading-tight opacity-90">
              {celda.quien ?? "Sin arrancar"}
            </small>
          )}
        </span>
      </div>
    )
  }

  if (celda.estado === "trabada") {
    // El triángulo además del color: la FORMA tiene que decir «acá hay algo
    // parado» sola. El texto completo va también para el lector de pantalla.
    return (
      <div className={`${base} bg-warn-soft`}>
        <TriangleAlert aria-hidden="true" className="size-[1.125rem] shrink-0 text-warn" />
        <b className="text-[0.9375rem] font-bold leading-tight text-foreground">
          esperando hace {celda.cuando ?? "un rato"}
        </b>
      </div>
    )
  }

  // `hecho`: ya pasó. Sin fecha registrada igual se dice que pasó: la orden está
  // más adelante en el recorrido, eso es un hecho. Lo que no hay es el dato del
  // papel, y poner un «·» ahí sería decir que todavía no llegó, que es falso.
  return (
    <div className={base}>
      <span aria-hidden="true" className="grid size-[1.625rem] shrink-0 place-items-center rounded-full bg-ok-soft text-ok">
        <Check className="size-4" strokeWidth={3} />
      </span>
      {celda.cuando ? (
        <span className="min-w-0">
          <span className="sr-only">Pasó por acá el </span>
          <b className="block text-[0.9375rem] font-bold leading-tight tabular-nums text-foreground">{celda.cuando}</b>
          {celda.quien && <small className="block break-words text-sm leading-tight text-muted-foreground">{celda.quien}</small>}
        </span>
      ) : (
        <span className="sr-only">Pasó por acá, sin fecha registrada</span>
      )}
    </div>
  )
}

function ChipEstado({ estado }: { estado: FilaRecorrido["estado"] }) {
  return (
    <Badge variant={TONO[estado.tono]}>
      {estado.tono === "trabada" && <TriangleAlert aria-hidden="true" />}
      {estado.texto}
    </Badge>
  )
}

/**
 * La fila en un celular.
 *
 * El orden en que se lee: qué orden es → qué producto → DÓNDE ESTÁ (lo grande)
 * → por dónde ya pasó. La posición actual va destacada con el mismo dorado o
 * el mismo ámbar que la celda de la tabla, para que las dos vistas se
 * aprendan una sola vez.
 */
function FilaChica({ fila }: { fila: FilaRecorrido }) {
  const paso = PASOS_ORDENADOS.indexOf(fila.paso)
  const actual = fila.celdas[paso]
  // El paso actual queda FUERA del recorrido cumplido aunque esté dibujado
  // como cumplido (es lo que pasa con una orden finalizada): ya lo dice el
  // bloque de posición de arriba, y repetirlo abajo se lee como dos cosas.
  const cumplidos = fila.celdas
    .map((c, i) => ({ c, clave: PASOS_ORDENADOS[i], i }))
    .filter(({ c, i }) => i !== paso && c.estado === "hecho" && c.cuando)

  return (
    <li
      className={`overflow-hidden rounded-3xl bg-card shadow-card ${
        fila.trabada ? "border-l-4 border-l-warn" : ""
      }`}
    >
      <Link href={`/ordenes?buscar=${fila.numero}`} className="block px-5 py-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="ot-code block font-mono font-semibold leading-tight text-lila">
              {fila.numero}
            </span>
            <span className="block text-[0.9375rem] text-foreground-2">
              {fila.cliente ?? "Sin cliente"}
            </span>
          </div>
          <ChipEstado estado={fila.estado} />
        </div>

        <p className="mt-2 text-[1.0625rem] font-semibold leading-tight text-foreground">
          {fila.producto ?? "Sin producto cargado"}
        </p>
        <p className="flex flex-wrap gap-x-1.5 text-[0.9375rem] text-foreground-2">
          {fila.cantidad != null && (
            <span className="whitespace-nowrap">{nf.format(fila.cantidad)} u</span>
          )}
          {fila.lote && <span className="whitespace-nowrap font-mono">{fila.lote}</span>}
        </p>

        {/* La tira de cinco: lo mismo que dicen las columnas de la tabla, en el
            único lugar donde cabe. Decorativa — todo lo que informa está
            escrito abajo en palabras. */}
        <div aria-hidden="true" className="mt-3 flex gap-1">
          {fila.celdas.map((c, i) => (
            <span
              key={PASOS_ORDENADOS[i]}
              className={`h-1.5 flex-1 rounded-full ${
                c.estado === "ahora" || c.estado === "cola"
                  ? "bg-primary"
                  : c.estado === "trabada"
                    ? "bg-warn"
                    : c.estado === "hecho"
                      ? "bg-ok"
                      : "bg-border"
              }`}
            />
          ))}
        </div>

        {actual && (
          <p
            className={`mt-3 inline-flex flex-wrap items-baseline gap-x-2 rounded-2xl px-4 py-2.5 text-base font-bold ${
              actual.estado === "ahora" || actual.estado === "cola"
                ? "bg-hero text-white"
                : actual.estado === "trabada"
                  ? "bg-warn-soft text-foreground"
                  : "bg-subtle text-foreground"
            }`}
          >
            <span>
              Paso {paso + 1} de 5 · {TITULO_PASO[fila.paso]}
            </span>
            {/* «hace» sólo cuando el dato ES un lapso. En el paso 5 la celda
                trae el DÍA del cierre, y «hace 08/11» no quiere decir nada. */}
            {actual.cuando && (
              <span className="text-sm font-bold">
                {actual.estado === "trabada"
                  ? `esperando hace ${actual.cuando}`
                  : actual.estado === "hecho"
                    ? actual.cuando
                    : `hace ${actual.cuando}`}
                {actual.quien && actual.estado !== "trabada" ? ` · ${actual.quien}` : ""}
              </span>
            )}
          </p>
        )}

        {cumplidos.length > 0 && (
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-foreground-2">
            {cumplidos.map(({ c, clave }, i) => (
              <span key={clave}>
                {i > 0 && " · "}
                {ABREV[clave]} {c.cuando}
                {c.quien && ` ${c.quien}`}
              </span>
            ))}
          </p>
        )}
      </Link>
    </li>
  )
}

/**
 * Cuando no hay NINGUNA orden cargada.
 *
 * Un renglón y el link, no un cartel. El estado vacío no puede ocupar más que
 * el contenido real: el bloque que había antes en esta pantalla eran ~140 px de
 * caja punteada para informar que no había nada.
 */
function SinOrdenes() {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-3xl bg-card px-6 py-5 text-base font-semibold text-foreground-2 shadow-card">
      <FileText aria-hidden="true" className="size-5 shrink-0" />
      <span className="font-bold text-foreground">No hay ninguna orden en la planta.</span>
      Las órdenes aparecen acá en cuanto se cargan.
      <Link href="/ordenes/nueva" className="font-bold text-lila underline">
        Cargar una orden
      </Link>
    </p>
  )
}
