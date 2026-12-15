"use client"

/**
 * Tablero de planta — dónde está cada pedido, en vivo.
 *
 * ── Qué es esta pantalla ─────────────────────────────────────────────────────
 *
 * Es la «Planilla de Registro de Extrusión» de la empresa, al día. El
 * relevamiento la describe como el tablero de producción DE FACTO: una fila por
 * trabajo y tres casilleros de avance (Ext. / Imp. / Troq.). Lo que le falta al
 * papel es exactamente lo que el escaneo del QR captura —«los tres casilleros
 * son marcas binarias, sin fecha ni operario ni máquina, y no hay columna de N°
 * de orden: se sabe EN QUÉ etapa está un trabajo, no DESDE CUÁNDO»—. Así que la
 * forma de la pantalla no es una decisión de diseño: es la planilla que ya
 * usan, con las cinco columnas completas.
 *
 * ── Qué había antes, y por qué se cambió ─────────────────────────────────────
 *
 * Los cinco pasos dibujados como cinco bloques a lo ancho, uno abajo del otro,
 * cada uno con sus tarjetas. Medido con UN solo trabajo en la planta: 2.122 px
 * de alto —1,9 pantallas de scroll—, ocho chips arriba de los cuales CINCO
 * decían cero, y el estado vacío del paso 1 más grande que todo el contenido
 * real. Y repetía lo que el dashboard ya muestra (la tira de 5 pasos y la lista
 * de pedidos), más grande. El usuario lo vio y dijo «es horrible».
 *
 * El problema de fondo era el EJE: cinco bloques por paso obligan a buscar una
 * orden en cinco lugares y no dejan ver su recorrido en ningún lado. Una fila
 * por orden contesta las dos preguntas que traen a alguien acá —«¿dónde está
 * este trabajo?» y «¿hay algo parado?»— de un vistazo y sin scroll.
 *
 * ── Los dos colores ─────────────────────────────────────────────────────────
 *
 *   dorado → el trabajo está ACÁ, ahora
 *   ámbar  → pasó y nadie escaneó la etapa siguiente: hay que ir a destrabarlo
 *
 * La misma convención que el dashboard, y el ámbar reservado a lo accionable.
 * El rojo es de otra cosa (el depósito bajo mínimo) y no aparece en el
 * recorrido. Está explicado en `_components/tabla-recorrido.tsx`.
 *
 * ── Los chips ───────────────────────────────────────────────────────────────
 *
 * De ocho a tres (más la alarma de las sin ubicar). Un cero no es noticia: «0 SIN ARRANCAR» ocupaba primera
 * pantalla para decir que no pasaba nada. Quedaron los tres que contestan algo
 * que la tabla no dice de un vistazo: cuánto hay sobre la planta, cuánto está
 * trabado, y si hay impresora libre para meter otro trabajo. «Finalizadas»,
 * «sin arrancar» y «canceladas» salieron porque son filas de la tabla o un
 * renglón al pie; «bajo mínimo» se fue al bloque del depósito, que es donde se
 * puede hacer algo con él.
 *
 * ── El refresco en vivo ─────────────────────────────────────────────────────
 *
 * Intacto. `useTablero()` sondea `GET /produccion/version` cada 3 s —una
 * consulta barata— y pide el tablero entero sólo cuando ese valor cambió; el
 * refresco ciego de 15 s queda como red de seguridad. Polling y no SSE a
 * propósito: el front pasa por el proxy de Next, que buferea la respuesta
 * entera y colgaría un stream, y Vercel cortaría la función igual sin
 * `maxDuration`.
 *
 * El pasado de cada fila (las fechas de las etapas ya cumplidas) NO está en el
 * tablero: está en la ficha de la orden. Lo trae `useRecorrido()`, que se
 * engancha al CONTENIDO del tablero y no a su reloj —vuelve a pedir las fichas
 * sólo cuando la planta se movió de verdad—, así que `GET /ordenes` no se pide
 * cada 3 s. El razonamiento completo está en `lib/use-recorrido.ts`.
 */
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { PasoTablero } from "@/lib/api/types"
import { useTablero, refrescarTablero } from "@/lib/use-tablero"
import { useRecorrido, refrescarRecorrido } from "@/lib/use-recorrido"
import { enPlantaDe, filasDeRecorrido, trabadasDe } from "@/lib/recorrido-ordenes"
import { AlertCircle, Loader2, RefreshCw, TriangleAlert } from "lucide-react"
import Link from "next/link"
import { useMemo } from "react"
import { Deposito } from "./_components/deposito"
import { TablaRecorrido } from "./_components/tabla-recorrido"

const nf = new Intl.NumberFormat("es-AR")

/** Identidad estable para el caso «el tablero todavía no contestó». */
const SIN_PASOS: PasoTablero[] = []

export default function PlanificacionPage() {
  const { datos, falló, mensaje, cargando } = useTablero()

  // `normalizar()` en `use-tablero` garantiza los cinco pasos y en orden.
  //
  // Memoizado y con un vacío de módulo: `datos?.pasos ?? []` devuelve un array
  // nuevo en cada render mientras el tablero no contestó, y eso dispara el
  // `useMemo` de las filas y el de la firma de `useRecorrido` a cada vuelta.
  const pasos = useMemo(() => datos?.pasos ?? SIN_PASOS, [datos])
  const { fichas } = useRecorrido(pasos)

  const filas = useMemo(() => filasDeRecorrido(pasos, fichas), [pasos, fichas])

  const enPlanta = enPlantaDe(pasos)
  const trabadas = trabadasDe(pasos)
  // Cada paso manda las 20 más recientes, así que la tabla puede estar
  // recortada. Si no se dice, la pantalla parece estar perdiendo trabajo —el
  // bug que este tablero ya pagó una vez.
  const total = pasos.reduce((n, p) => n + p.total, 0)
  const canceladas = datos?.resumen.canceladas ?? 0

  // «Venus y Taurus»: cuáles son, no sólo cuántas. Sale de las máquinas que
  // el tablero ya manda sin orden encima.
  const nombresLibres = (datos?.maquinas ?? []).filter((m) => m.orden === null).map((m) => m.nombre)
  const libresTexto =
    nombresLibres.length === 0
      ? "Todas están trabajando"
      : nombresLibres.length === 1
        ? nombresLibres[0]
        : `${nombresLibres.slice(0, -1).join(", ")} y ${nombresLibres[nombresLibres.length - 1]}`

  const notas: string[] = []
  if (filas.length < total) {
    notas.push(`Se ven ${nf.format(filas.length)} de ${nf.format(total)} órdenes: las más recientes de cada paso.`)
  }
  if (canceladas > 0) {
    notas.push(
      canceladas === 1
        ? "1 orden cancelada no se muestra."
        : `${nf.format(canceladas)} órdenes canceladas no se muestran.`,
    )
  }

  return (
    <PageContainer>
      <PageHeader
        title="Tablero de planta"
        subtitle="Una fila por orden, una columna por paso: cuándo pasó cada etapa, quién la hizo y en qué máquina"
        actions={
          <Button
            variant="outline"
            onClick={() => {
              refrescarTablero()
              refrescarRecorrido()
            }}
            className="gap-2"
          >
            <RefreshCw aria-hidden="true" className={`size-4 ${cargando ? "animate-spin" : ""}`} />
            Actualizar
          </Button>
        }
      />

      {datos && (
        <div
          className={`grid gap-5 sm:grid-cols-2 ${
            datos.sin_ubicar.length > 0
              ? "lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)]"
              : "lg:grid-cols-3"
          }`}
        >
          <Kpi
            label={enPlanta === 1 ? "Trabajo en la planta" : "Trabajos en la planta"}
            valor={enPlanta}
            detalle="En extrusión, impresión y troquelado"
          />
          {/* La etiqueta sirve para 1 y para muchas sin cambiarla, así que no
              hay plural que armar. */}
          <Kpi
            label="Esperando la etapa siguiente"
            valor={trabadas}
            alerta={trabadas > 0}
            detalle="Terminaron un paso y nadie las escaneó en el siguiente"
          />
          <Kpi
            label={datos.resumen.libres === 1 ? "Impresora libre" : "Impresoras libres"}
            valor={datos.resumen.libres}
            detalle={libresTexto}
          />

          {/* Alarma aparte de las trabadas, y no se mezclan: una orden trabada
              está en un paso conocido y sólo falta escanearla en el siguiente.
              Estas no están en ninguna máquina y el tablero no sabe dónde
              quedaron. */}
          {datos.sin_ubicar.length > 0 && (
            <section className="flex gap-3.5 rounded-3xl bg-card p-[1.25rem_1.375rem] shadow-card sm:col-span-2 lg:col-span-1">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-warn-soft text-warn">
                <TriangleAlert aria-hidden="true" className="size-[1.375rem]" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[1.0625rem] font-bold leading-tight text-foreground">
                  Ninguna máquina las tiene tomadas
                </h2>
                <p className="mt-1.5 text-[0.9375rem] leading-[1.45] text-foreground-2">
                  Están en producción pero ahora mismo no hay ninguna máquina trabajándolas:{" "}
                  {datos.sin_ubicar.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 && (i === datos.sin_ubicar.length - 1 ? " y " : ", ")}
                      <Link
                        href={`/ordenes?buscar=${o.numero}`}
                        className="ot-code whitespace-nowrap font-semibold text-lila hover:underline"
                      >
                        {o.numero}
                      </Link>
                    </span>
                  ))}
                </p>
              </div>
            </section>
          )}
        </div>
      )}

      {falló && mensaje && (
        <p className="flex items-center gap-2 rounded-2xl bg-bad-soft px-5 py-4 text-base font-semibold text-bad">
          <AlertCircle aria-hidden="true" className="size-5 shrink-0" />
          {mensaje}
        </p>
      )}

      {cargando && !datos ? (
        <p className="flex items-center gap-3 py-16 text-lg font-semibold text-foreground-2">
          <Loader2 aria-hidden="true" className="size-6 animate-spin" />
          Leyendo la planta…
        </p>
      ) : datos ? (
        <>
          <TablaRecorrido filas={filas} nota={notas.join(" ") || null} />
          <Deposito stock={datos.stock} />
        </>
      ) : null}
    </PageContainer>
  )
}

/**
 * Una tarjeta KPI: la etiqueta arriba, el número grande y una línea que dice a
 * qué se refiere.
 *
 * `alerta` sólo para el que pide una acción —las órdenes trabadas—: si todos
 * podrían encenderse, encenderse no querría decir nada.
 */
function Kpi({
  label, valor, detalle, alerta,
}: { label: string; valor: number; detalle: string; alerta?: boolean }) {
  return (
    <section className="flex flex-col gap-1.5 rounded-3xl bg-card p-[1.25rem_1.375rem] shadow-card">
      <h2 className="text-base font-semibold text-foreground-2">{label}</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2.5">
        <p className="stat-num font-normal text-foreground">{nf.format(valor)}</p>
        {alerta && <Badge variant="warn">Revisar</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{detalle}</p>
    </section>
  )
}
