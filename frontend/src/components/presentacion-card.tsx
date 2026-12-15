"use client"

import { Loader2, Pencil, Trash2 } from "lucide-react"
import { MarcaAgua } from "@/components/marca-agua"

import { Button } from "@/components/ui/button"

/**
 * Cómo se dibuja una presentación en todo el ERP: panel de identidad en azul de
 * marca (código, tipo y tamaño) + grilla técnica de producción al costado.
 *
 * Fuente única: la usan la ficha del cliente y el detalle de razón social. Que
 * cada pantalla dibujara lo suyo fue lo que dejó a una mostrando `ø` y a la
 * otra el número pelado.
 */

export type PresentacionDatos = {
  nombre: string | null
  volumen_cantidad?: number | null
  volumen_unidad?: string | null
  envase: string | null
  envase_codificado?: string | null
  ubicacion?: string | null
  lamina: string | null
  alto: number | null
  cilindro: number | null
  cierre: number | null
  muestra?: string | null
  impresora?: string | null
}

/** Extrae el tamaño del nombre: "Agua x 500 ml" → "500 ml"; sin " x " → null. */
export const tamanioDesdeNombre = (n?: string | null) => {
  if (!n) return null
  const p = n.split(/\s+x\s+/i)
  return p.length > 1 ? p[p.length - 1].trim() : null
}

/** El código "P-01" con el que se nombra la presentación en toda la app. */
export const codigoPresentacion = (idx: number) => `P-${String(idx + 1).padStart(2, "0")}`

export function PresentacionCard({
  presentacion, idx, onEdit, onDelete, deleting = false, disabled = false,
}: {
  presentacion: PresentacionDatos
  idx: number
  /** Sin handlers la card es de sólo lectura y no muestra la barra de acciones. */
  onEdit?: () => void
  onDelete?: () => void
  deleting?: boolean
  disabled?: boolean
}) {
  const p = presentacion
  // El tamaño sale del nombre ("Agua x 500 cc" → "500 cc"); si no, del volumen cargado.
  const nameSize = tamanioDesdeNombre(p.nombre)
  const volSize = p.volumen_cantidad != null
    ? `${p.volumen_cantidad}${p.volumen_unidad ? ` ${p.volumen_unidad}` : ""}`
    : null
  const size = nameSize ?? volSize
  const tipo = (p.nombre || "").split(/\s+x\s+/i)[0].trim()
  const code = codigoPresentacion(idx)

  // La celda Envase va SIEMPRE y concentra sus datos: nombre + código + ubicación.
  const envaseSub = [
    { label: "Código",    value: p.envase_codificado || null },
    { label: "Ubicación", value: p.ubicacion || null },
  ]
  const specs = [
    { k: "Envase", v: p.envase || "—", sub: envaseSub },
    p.lamina    && { k: "Lámina",    v: p.lamina },
    p.alto      && { k: "Alto",      v: String(p.alto) },
    // El cilindro se expresa por DIÁMETRO → se muestra con "ø".
    p.cilindro  && { k: "Cilindro",  v: `ø ${p.cilindro}` },
    // El cierre siempre es medida INTERIOR → se muestra con "(int)".
    p.cierre    && { k: "Cierre",    v: `${p.cierre} (int)` },
    p.muestra   && { k: "Muestra",   v: p.muestra },
    p.impresora && { k: "Impresora", v: p.impresora },
  ].filter(Boolean) as { k: string; v: string; sub?: { label: string; value: string | null }[] }[]

  const conAcciones = Boolean(onEdit || onDelete)

  return (
    <div className="grid grid-cols-1 gap-4 rounded-3xl bg-card p-3 shadow-card md:grid-cols-[15rem_1fr]">
      {/* Lead: identidad de la presentación (hero azul, como el resto del rediseño) */}
      <div className="bg-hero relative isolate overflow-hidden rounded-[1.375rem] p-5 text-white">
        <MarcaAgua />
        <div className="font-mono text-sm font-bold tracking-[0.12em] text-white/70">{code}</div>
        {size ? (
          <>
            <div className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-white/85">{tipo || "Producto"}</div>
            <div className="mt-0.5 font-display text-[2.5rem] font-bold leading-[0.95] tracking-tight text-white">{size}</div>
          </>
        ) : (
          <div className="mt-3 font-display text-2xl font-bold leading-tight text-white">
            {p.nombre || <span className="text-base font-normal italic text-white/60">Sin nombre</span>}
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3 py-1 pr-1">
        {/* Specs: baldosas técnicas de producción */}
        {specs.length > 0 ? (
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {specs.map(({ k, v, sub }) => (
              <div key={k} className="min-w-0 rounded-[1.125rem] bg-subtle px-4 py-3">
                <dt className="text-sm font-semibold text-foreground-2">{k}</dt>
                <dd className={`mt-1 break-words text-[1.3125rem] font-bold tabular-nums ${v === "—" ? "text-muted-foreground" : "text-foreground"}`}>{v}</dd>
                {sub && (
                  <div className="mt-1.5 flex flex-col gap-0.5">
                    {sub.map((s) => (
                      <div key={s.label} className="flex items-baseline gap-2">
                        <span className="text-sm font-semibold text-foreground-2">{s.label}</span>
                        <span className={`font-mono text-[0.9375rem] font-bold ${s.value ? "text-lila" : "text-muted-foreground"}`}>{s.value || "—"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </dl>
        ) : (
          <div className="flex items-center px-2 py-4 text-[0.9375rem] italic text-muted-foreground">Sin especificaciones cargadas</div>
        )}

        {conAcciones && (
          <div className="flex flex-wrap justify-end gap-2">
            {onEdit && (
              <Button type="button" variant="outline" size="sm" onClick={onEdit} disabled={disabled}>
                <Pencil />Editar
              </Button>
            )}
            {onDelete && (
              <Button type="button" variant="destructive" size="sm" onClick={onDelete} disabled={deleting || disabled}
                aria-label="Eliminar presentación">
                {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}Eliminar
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
