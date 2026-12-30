"use client"

import { useState, type ReactNode } from "react"
import { ClipboardList, Search, SlidersHorizontal, Tag, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { MESES_LARGOS } from "../../_components/piezas"
import type { useClientes } from "../_hooks/use-clientes"
import { RazonSocialFilter } from "./razon-social-filter"

const PIEZA = "bg-card shadow-card dark:border dark:border-border"

/** Un desplegable adentro de su pieza. Elegido se pinta como la pestaña activa
 *  del menú de arriba: se ve de lejos qué está filtrando. */
const disparador = (elegido: boolean) => cn(
  "h-12 gap-1 rounded-full border-0 px-4 text-[0.9375rem] font-semibold md:h-[2.5rem] md:px-3",
  elegido
    ? "bg-nav-on focus-visible:bg-nav-on [&>span]:text-nav-on-foreground [&>svg]:size-4 [&>svg]:text-nav-on-foreground"
    : "bg-subtle hover:bg-subtle focus-visible:bg-subtle md:bg-transparent [&>svg]:size-4",
)

/** Los filtros que miran lo mismo, juntos y con su nombre. En celular es una
 *  tarjeta con los campos de a dos; en compu, una sola píldora. */
function Pieza({ nombre, icono, children }: { nombre: string; icono: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label={nombre} className={cn(PIEZA, "grid min-w-0 grid-cols-2 gap-2.5 rounded-3xl p-4 md:flex md:h-[3.125rem] md:items-center md:gap-1 md:rounded-full md:py-0 md:pl-5 md:pr-1.5")}>
      <span className="col-span-2 flex shrink-0 items-center gap-2 text-[0.9375rem] font-medium text-muted-foreground md:pr-2 [&>svg]:size-[1.125rem]">
        {icono}{nombre}
      </span>
      {children}
    </div>
  )
}

/**
 * Buscador y filtros de Clientes: tres piezas con el mismo ancho que las tres
 * tarjetas de abajo. «Órdenes» va aparte porque el año, el mes y el responsable
 * no son del cliente: son de sus órdenes de trabajo.
 */
export function ClientesFiltros({ c }: { c: ReturnType<typeof useClientes> }) {
  // Sólo en celular: ahí los filtros se guardan detrás de un botón.
  const [abiertos, setAbiertos] = useState(false)
  const puestos = [c.razonSocial, c.rubro, c.provincia, c.anio, c.mes, c.responsable].filter(Boolean).length

  return (
    <div className="grid gap-3 md:gap-4 xl:grid-cols-3 xl:gap-5">
      <div className="flex min-w-0 gap-2.5">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search" autoComplete="off" value={c.search}
            onChange={(e) => c.setSearch(e.target.value)}
            placeholder="Buscar marca, razón social, localidad o producto…"
            aria-label="Buscar clientes"
            className={cn(PIEZA, "h-[3.125rem] text-ellipsis rounded-full border-0 pl-[3.25rem] pr-5 text-[0.9375rem] focus-visible:bg-card")}
          />
        </div>
        <Button
          variant="outline" onClick={() => setAbiertos((a) => !a)} aria-expanded={abiertos} aria-controls="filtros-clientes"
          className="h-[3.125rem] shrink-0 md:hidden"
        >
          <SlidersHorizontal /> Filtros
          {puestos > 0 && <span className="flex size-6 items-center justify-center rounded-full bg-nav-on text-sm font-bold text-nav-on-foreground">{puestos}</span>}
        </Button>
        {c.hasFilters && (
          <Button variant="outline" onClick={c.clearFilters} aria-label="Limpiar filtros" className="h-[3.125rem] shrink-0 max-md:hidden">
            <X /> Limpiar
          </Button>
        )}
      </div>

      <div id="filtros-clientes" className={cn("grid min-w-0 gap-3 md:gap-4 xl:contents", !abiertos && "max-md:hidden")}>
        <Pieza nombre="Marca" icono={<Tag aria-hidden />}>
          <RazonSocialFilter
            value={c.razonSocial} onChange={c.setRazonSocial} opciones={c.filtros.razones_sociales}
            className="max-md:col-span-2 md:flex-[1.35]" claseDisparador={disparador(Boolean(c.razonSocial))}
          />
          <div className="min-w-0 md:flex-1">
            <Select value={c.rubro} onChange={(e) => c.setRubro(e.target.value)} aria-label="Filtrar por rubro" className={disparador(Boolean(c.rubro))}>
              <option value="">Rubro</option>
              {c.filtros.rubros.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
          </div>
          <div className="min-w-0 md:flex-1">
            <Select value={c.provincia} onChange={(e) => c.setProvincia(e.target.value)} aria-label="Filtrar por provincia" className={disparador(Boolean(c.provincia))}>
              <option value="">Provincia</option>
              {c.filtros.provincias.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </div>
        </Pieza>

        <Pieza nombre="Órdenes" icono={<ClipboardList aria-hidden />}>
          <div className="min-w-0 md:flex-[0.75]">
            <Select value={c.anio} onChange={(e) => c.setAnio(e.target.value)} aria-label="Filtrar por año de sus órdenes" className={disparador(Boolean(c.anio))}>
              <option value="">Año</option>
              {c.filtros.anios_ordenes?.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
          </div>
          <div className="min-w-0 md:flex-[1.1]">
            <Select value={c.mes} onChange={(e) => c.setMes(e.target.value)} aria-label="Filtrar por mes de sus órdenes" className={disparador(Boolean(c.mes))}>
              <option value="">Mes</option>
              {MESES_LARGOS.map((m, i) => <option key={m} value={i + 1}>{m[0].toUpperCase() + m.slice(1)}</option>)}
            </Select>
          </div>
          <div className="min-w-0 max-md:col-span-2 md:flex-[1.35]">
            <Select value={c.responsable} onChange={(e) => c.setResponsable(e.target.value)} aria-label="Filtrar por responsable de sus órdenes" className={disparador(Boolean(c.responsable))}>
              <option value="">Responsable</option>
              {c.filtros.responsables?.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </Select>
          </div>
        </Pieza>

        {c.hasFilters && (
          <Button variant="outline" onClick={c.clearFilters} aria-label="Limpiar filtros" className="md:hidden">
            <X /> Limpiar
          </Button>
        )}
      </div>
    </div>
  )
}
