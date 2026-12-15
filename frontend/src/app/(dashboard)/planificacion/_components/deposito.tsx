"use client"

/**
 * El depósito de producto terminado, debajo de la planilla.
 *
 * No es un paso del recorrido —no se escanea, no tiene número, se carga desde
 * la pantalla de Stock— pero es dónde termina lo que salió del paso 5, así que
 * cierra la pantalla.
 *
 * Antes eran tarjetas de 180 px en una grilla de tres columnas. Pasó a tabla
 * por la misma razón que el recorrido: lo que se hace acá es COMPARAR un número
 * contra su mínimo, y para comparar hay que tener los números uno debajo del
 * otro. El número sigue grande: se mira de parado.
 *
 * Dos columnas y no cuatro a propósito: así la misma tabla entra en 390 px sin
 * una segunda versión para el celular. El mínimo va debajo del stock, que es
 * contra lo que se lo compara.
 *
 * El «bajo mínimo» se marca en rojo y con ícono —no es ninguna de las dos
 * señales del recorrido—: no es un trabajo trabado ni una posición, es un
 * insumo que falta. Mezclarlo con el ámbar haría que las tres cosas se lean
 * como la misma.
 */
import type { StockTablero, StockTableroItem } from "@/lib/api/types"
import { AlertTriangle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"

const nf = new Intl.NumberFormat("es-AR")

export function Deposito({ stock }: { stock: StockTablero }) {
  const recortado = stock.terminado.length < stock.total_items

  return (
    <section aria-labelledby="deposito" className="rounded-3xl bg-card p-[1.375rem_1.5rem] shadow-card">
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="deposito" className="font-display text-[1.3125rem] font-bold text-foreground">
          Depósito
          <sup className="ml-1 font-sans text-sm font-semibold text-muted-foreground">
            Producto terminado
            {stock.total_items > 0 && <> · {nf.format(stock.total_items)} items</>}
            {recortado && <> · se ven los primeros {stock.terminado.length}</>}
          </sup>
        </h2>
        {/* El contador de bajo mínimo vive ACÁ y no arriba con los demás: lo
            que se hace con él es mirar qué item es, y los items están abajo.
            Arriba era un número suelto que no llevaba a ninguna parte. */}
        {stock.bajo_minimo > 0 && (
          <Badge variant="bad" className="ml-auto">
            <AlertTriangle aria-hidden="true" />
            {stock.bajo_minimo === 1
              ? "1 item bajo mínimo"
              : `${nf.format(stock.bajo_minimo)} items bajo mínimo`}
          </Badge>
        )}
      </div>

      {stock.terminado.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-subtle px-5 py-4 text-base font-semibold text-foreground-2">
          <span className="font-bold text-foreground">El depósito está vacío.</span>
          Los items de producto terminado se dan de alta en Stock y desde ahí aparecen acá.
          <Link href="/stock" className="font-bold text-lila underline">
            Ir a Stock
          </Link>
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {stock.terminado.map((item) => (
            <FilaStock key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  )
}

function FilaStock({ item }: { item: StockTableroItem }) {
  return (
    <li className="flex items-center justify-between gap-4 rounded-[1.25rem] bg-subtle px-[1.125rem] py-4">
      <div className="min-w-0">
        <span className="block break-words text-base font-semibold leading-tight text-foreground">
          {item.nombre}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          {item.codigo && <span className="font-mono">{item.codigo}</span>}
          {item.codigo && item.cliente_nombre && " · "}
          {item.cliente_nombre}
        </span>
      </div>
      <div className="shrink-0 text-right">
        <span
          className={`flex items-center justify-end gap-1.5 font-display text-[1.875rem] font-normal leading-none tabular-nums ${
            item.bajo_minimo ? "text-bad" : "text-foreground"
          }`}
        >
          {item.bajo_minimo && <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />}
          {nf.format(item.stock_actual ?? 0)}
          {item.unidad && <span className="text-[0.9375rem] font-normal text-muted-foreground">{item.unidad}</span>}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          {item.stock_minimo != null
            ? `mín. ${nf.format(item.stock_minimo)}${item.bajo_minimo ? " · bajo mínimo" : ""}`
            : "sin mínimo"}
        </span>
      </div>
    </li>
  )
}
