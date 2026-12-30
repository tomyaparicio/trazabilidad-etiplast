import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"

/** Columnas de las tarjetas de arriba, según cuántas son. */
const COLUMNAS: Record<number, string> = {
  3: "md:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
}

/** Una tarjeta de número: la etiqueta con su ícono, el número y el detalle. */
export function TarjetaSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-card p-[1.25rem_1.375rem] shadow-card dark:border dark:border-border">
      <div className="flex h-10 items-center justify-between gap-3">
        <Skeleton className="h-4 w-24 rounded-full" />
        <Skeleton className="size-10 shrink-0 rounded-full" />
      </div>
      <Skeleton className="h-9 w-2/5 rounded-xl" />
      <Skeleton className="h-3.5 w-3/5 rounded-full" />
    </div>
  )
}

/** Una tabla: renglones en compu y fichas apiladas en el celular, como DataTable. */
export function TablaSkeleton({ filas = 8 }: { filas?: number }) {
  return (
    <div className="overflow-hidden rounded-3xl bg-card shadow-card dark:border dark:border-border">
      <div className="hidden h-12 items-center gap-6 border-b border-border px-5 md:flex">
        {["w-12", "w-20", "w-16", "w-14", "w-16"].map((ancho, i) => (
          <div key={i} className="flex-1"><Skeleton className={`h-3 ${ancho} rounded-full`} /></div>
        ))}
      </div>
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className={`border-b border-border last:border-0 ${i > 4 ? "max-md:hidden" : ""}`}>
          <div className="hidden h-[3.75rem] items-center gap-6 px-5 md:flex">
            {["w-16", "w-4/5", "w-20", "w-24", "w-20"].map((ancho, j) => (
              <div key={j} className="flex-1">
                <Skeleton className={`${j === 3 ? "h-[1.875rem]" : "h-4"} ${ancho} max-w-full rounded-full`} />
              </div>
            ))}
          </div>
          <div className="space-y-3 px-4 py-4 md:hidden">
            <Skeleton className="h-4 w-1/2 rounded-full" />
            <Skeleton className="h-4 w-3/4 rounded-full" />
            <Skeleton className="h-4 w-1/3 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Molde de una pantalla de listado mientras se abre: el título de verdad (ya se
 * sabe cuál es) y huecos con la forma de las tarjetas, el buscador y la tabla.
 */
export function PaginaSkeleton({
  titulo, subtitulo, sobre, botones = 1, tarjetas = 0, buscador = true, buscadorPrimero = false, costado = false, filas = 8,
}: {
  titulo: string
  /** Sin subtítulo es porque lleva una cantidad que todavía no llegó. */
  subtitulo?: string
  /** El textito de arriba del título («Administración»). */
  sobre?: string
  botones?: number
  tarjetas?: 0 | 3 | 4
  buscador?: boolean
  /** El buscador va arriba de las tarjetas (Clientes). */
  buscadorPrimero?: boolean
  /** Lleva un panel a la derecha de la tabla. */
  costado?: boolean
  filas?: number
}) {
  const barra = buscador && (buscadorPrimero ? (
    // Clientes: el buscador y sus dos grupos de filtros, del ancho de las tarjetas.
    <div className="grid gap-3 md:gap-4 xl:grid-cols-3 xl:gap-5">
      {["", "max-md:hidden", "max-md:hidden"].map((clase, i) => (
        <div key={i} className={`h-[3.125rem] rounded-full bg-card shadow-card dark:border dark:border-border ${clase}`} />
      ))}
    </div>
  ) : (
    <div className="flex flex-wrap gap-3">
      <div className="h-[3.125rem] min-w-[15rem] flex-1 rounded-full bg-card shadow-card dark:border dark:border-border" />
      <div className="h-[3.125rem] w-48 rounded-full bg-card shadow-card dark:border dark:border-border max-sm:w-full" />
    </div>
  ))
  return (
    <PageContainer>
      <AvisoCargando>Cargando {titulo}…</AvisoCargando>
      <PageHeader
        eyebrow={sobre}
        title={titulo}
        subtitle={subtitulo}
        cargando={!subtitulo}
        actions={botones > 0 ? Array.from({ length: botones }, (_, i) => <Skeleton key={i} className="h-11 w-44 rounded-full" />) : undefined}
      />
      {buscadorPrimero && barra}
      {tarjetas > 0 && (
        <div className={`grid gap-5 ${COLUMNAS[tarjetas]}`}>
          {Array.from({ length: tarjetas }, (_, i) => <TarjetaSkeleton key={i} />)}
        </div>
      )}
      {!buscadorPrimero && barra}
      {filas > 0 && (costado ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <TablaSkeleton filas={filas} />
          <div className="space-y-4 rounded-3xl bg-card p-6 shadow-card dark:border dark:border-border max-lg:hidden">
            <Skeleton className="h-6 w-2/5 rounded-full" />
            <Skeleton className="h-4 w-4/5 rounded-full" />
            <Skeleton className="h-4 w-3/5 rounded-full" />
          </div>
        </div>
      ) : <TablaSkeleton filas={filas} />)}
    </PageContainer>
  )
}
