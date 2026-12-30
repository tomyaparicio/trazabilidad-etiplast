"use client"

/**
 * El escaneo, paso a paso: qué orden es → qué paso → listo.
 *
 * Cada etapa pregunta en qué máquina se hace y, si corresponde, qué salió:
 * los kilos de cada bobina en extrusión, los colores en impresión. Lo que se
 * carga además de la máquina es opcional: la planta no se traba por un dato.
 *
 * Abajo de las tres etapas está el CIERRE, que no es un paso más: termina el
 * pedido y lo saca de la planta. Por eso va separado, con un rótulo propio, con
 * una confirmación de por medio y contando cuántas se hicieron.
 *
 * Las reglas (qué falta antes de cada paso) las decide el servidor. Acá se
 * avisan de antemano para que nadie llegue a un error que ya se veía venir.
 *
 * Pensada para un celular en la planta, con las manos ocupadas: texto grande,
 * negrita, mucho contraste y botones que se aciertan sin apuntar.
 *
 * Rediseño 2027: tarjetas bento sobre el fondo del tema, columna de ancho de
 * celular (centrada en escritorio) y objetivos táctiles de 64px o más. El
 * color de cada estado sale de los tokens (`ok`, `warn`, `bad`), que ya
 * cumplen contraste en claro y oscuro: el texto va siempre en `foreground`
 * o en el token del estado, nunca en un color suelto.
 */
import { api, ApiError } from "@/lib/api/client"
import { MarcaAgua } from "@/components/marca-agua"
import { VolverPasoDialog } from "@/components/volver-paso-dialog"
import { destinosVolver, faltaAntesDe, leCorresponde, type PasoElegible } from "@/lib/pasos-orden"
import { AREA, CamposCierre, useCierre } from "@/components/cierre-orden"
import type { EscaneoEtapaRequest, EtapaEscaneable, EtapaProduccion, Maquina, OrdenTrabajo } from "@/lib/api/types"
import { fechaCorta } from "@/lib/fechas"
import { refrescarTablero } from "@/lib/use-tablero"
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ListChecks, Loader2, PackageCheck, ScanLine, Wrench } from "lucide-react"
import { AvisoCargando, Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { LogoMark } from "@/components/logo-mark"
import { useCallback, useEffect, useState } from "react"

const ESTADO_LABEL: Record<string, string> = {
  borrador: "Borrador", pendiente: "Pendiente", en_proceso: "En producción",
  completada: "Completada", cancelada: "Cancelada",
}

const ETAPAS: { valor: EtapaProduccion; label: string }[] = [
  { valor: "extrusion",  label: "Extrusión"  },
  { valor: "impresion",  label: "Impresión"  },
  { valor: "troquelado", label: "Troquelado" },
]

/**
 * El cuarto escaneo: el que cierra la orden.
 *
 * No está en `ETAPAS` porque no es una etapa de producción — no ocupa máquina y
 * no tiene columna `fecha_finalizado`; el cierre escribe `fecha_cierre` y
 * `operador_cierre`. Ver `EtapaEscaneable` en `lib/api/types.ts`.
 */
const CIERRE = "finalizado" as const

const etiqueta = (e: EtapaEscaneable) =>
  e === CIERRE ? "Finalizado" : ETAPAS.find((x) => x.valor === e)?.label ?? e

/** «extrusión», «extrusión e impresión», «extrusión, impresión y troquelado». */
const enLista = (etapas: EtapaProduccion[]) =>
  etapas.map((e) => etiqueta(e).toLowerCase()).join(", ")
    .replace(/, ([^,]*)$/, (_, u: string) => ` ${u.startsWith("i") ? "e" : "y"} ${u}`)

/**
 * «21,5 20 22» → [21.5, 20, 22]. La coma es el decimal, como se escribe acá: las
 * bobinas se separan con espacio. Devuelve lo que no se entendió, si algo no.
 */
function leerKilos(texto: string): { kg: number[]; malo?: string } {
  const trozos = texto.trim().split(/[;\s]+/).filter(Boolean)
  const kg = trozos.map((x) => Number(x.replace(",", ".")))
  return { kg, malo: trozos.find((_, i) => !(kg[i] > 0)) }
}

type RegistroAnterior = { operario?: string | null; maquina?: string | null; fecha?: string | null }

/**
 * Si esa etapa ya se escaneó, devuelve quién y cuándo. Si no, null.
 *
 * Sale de los campos que el escaneo llena en la orden (`fecha_*`, `operador_*`),
 * los mismos que salen impresos en la ficha.
 *
 * Toma `EtapaProduccion` y NO `EtapaEscaneable` a propósito: para el cierre no
 * hay `fecha_finalizado` que leer, así que `orden["fecha_finalizado"]` daría
 * `undefined` y el cierre se vería siempre como no hecho. Ese caso lo resuelve
 * `textoCierre`.
 */
function yaEscaneada(orden: OrdenTrabajo, etapa: EtapaProduccion): string | null {
  const fecha = orden[`fecha_${etapa}` as keyof OrdenTrabajo] as string | null
  if (!fecha) return null
  const quien = orden[`operador_${etapa}` as keyof OrdenTrabajo] as string | null
  // `fechaCorta` y no `new Date(fecha + "T00:00:00")`: las `fecha_*` son días
  // sueltos, pero `fecha_cierre` es un momento con offset y queremos una sola
  // forma de mostrar fechas en esta pantalla. Ya resuelve los dos formatos.
  const cuando = fechaCorta(fecha)
  return quien ? `${quien} · ${cuando}` : cuando
}

/**
 * Si la orden ya está cerrada, devuelve una línea lista para mostrar. Si no, null.
 *
 * Manda el ESTADO, no la fecha: una orden que se completó a mano desde Órdenes
 * de Trabajo está cerrada igual y no tiene `fecha_cierre` ni `operador_cierre`
 * — lo mismo que las que se cerraron antes de que existieran esas columnas. Por
 * eso cada combinación tiene su texto en vez de armar una frase con huecos.
 */
function textoCierre(orden: OrdenTrabajo): string | null {
  if (orden.estado !== "completada") return null
  const quien = orden.operador_cierre
  const cuando = orden.fecha_cierre ? fechaCorta(orden.fecha_cierre) : ""
  if (quien && cuando) return `Cerrada por ${quien} el ${cuando}`
  if (quien) return `Cerrada por ${quien}`
  if (cuando) return `Cerrada el ${cuando}`
  return "Cerrada desde Órdenes de Trabajo, sin registro de quién ni cuándo"
}

/** Lo que quedó registrado, para la pantalla de «listo». */
interface Registrado {
  maquina: string | null
  etapa: string
  cierre: boolean
  /** Quién quedó registrado en el escaneo (`operario` de la respuesta). */
  operario: string | null
  /** Ver `EscaneoEtapaResponse.advertencia`: se cerró sin ningún pase de planta. */
  advertencia: string | null
}

interface Props {
  ordenId: number
  etapaInicial: EtapaProduccion | null
}

export function EscanearCliente({ ordenId, etapaInicial }: Props) {
  const [orden, setOrden]         = useState<OrdenTrabajo | null>(null)
  const [maquinas, setMaquinas]   = useState<Maquina[]>([])
  const [etapa, setEtapa]         = useState<EtapaEscaneable | null>(etapaInicial)
  const [cargando, setCargando]   = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError]         = useState<string | null>(null)
  const [listo, setListo]         = useState<Registrado | null>(null)
  // Lo que se carga además de la máquina: kilos (RF-07), colores (RF-08) y, al
  // cerrar, cuántas se hicieron (CU-04).
  const [kilos, setKilos]     = useState("")
  const [colores, setColores] = useState<string | null>(null)
  const cierre = useCierre(orden?.cantidad)
  // CU-03: la etapa ya estaba registrada y hay que confirmar antes de pisarla.
  const [pisar, setPisar] = useState<{ maquina: Maquina | null; anterior: RegistroAnterior } | null>(null)
  // «Me equivoqué de paso»: el diálogo abierto, y el aviso de lo que se corrigió.
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [corregido, setCorregido]     = useState<string | null>(null)
  // Cierra el responsable de la orden o un administrador. Lo dice el servidor.
  const puedeCerrar = orden?.puede_cerrar !== false

  // La orden de nuevo, sin tapar la pantalla: después de escanear (para saber
  // qué se puede deshacer en la pantalla de «listo») y después de corregir.
  const recargar = useCallback(() => {
    api.ordenes.get(ordenId).then(setOrden).catch(() => { /* queda la que había */ })
  }, [ordenId])

  useEffect(() => {
    let vivo = true
    Promise.all([api.ordenes.get(ordenId), api.maquinas.list()])
      .then(([o, m]) => {
        if (!vivo) return
        setOrden(o)
        setMaquinas(m)
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudo abrir la orden"))
      .finally(() => vivo && setCargando(false))
    return () => { vivo = false }
  }, [ordenId])

  const registrar = async (maquina: Maquina | null, confirmar = false) => {
    if (!etapa) return
    const pedido: EscaneoEtapaRequest = {
      etapa,
      ...(maquina && { maquina_id: maquina.id }),
      ...(confirmar && { confirmar: true }),
      ...(etapa === CIERRE && cierre.datos),
    }
    if (etapa === "extrusion") {
      const { kg, malo } = leerKilos(kilos)
      if (malo !== undefined) {
        setError(`No entendí «${malo}». Escribí los kilos separados por un espacio. Ej.: 21,5 20 22`)
        return
      }
      if (kg.length) pedido.bobinas = kg.map((k) => ({ kg_bob: k }))
    }
    // Sólo si los tocó: si no, quedan los que cargó la oficina.
    if (etapa === "impresion" && colores !== null) {
      pedido.colores = colores.split(",").map((c) => c.trim()).filter(Boolean)
    }
    setGuardando(true)
    setError(null)
    try {
      const r = await api.ordenes.escanearEtapa(ordenId, pedido)
      // El tablero tiene que mostrar este movimiento sin esperar un tick.
      //
      // Ojo con lo que esto hace y lo que NO: el store es del navegador, así
      // que esto no despierta al tablero de la OFICINA —ése es otro navegador y
      // lo despierta el sondeo de `/produccion/version` cada 3 s—. Lo que
      // arregla es este navegador: esta pantalla no monta el tablero, pero deja
      // el store al día para cuando el operario vuelva al dashboard o a
      // `/planificacion`, que si no mostrarían la foto de antes del escaneo.
      refrescarTablero()
      recargar()
      setCorregido(null)
      setPisar(null)
      setKilos("")
      setColores(null)
      setListo({
        maquina: r.maquina?.nombre ?? null,
        etapa: etiqueta(r.etapa),
        cierre: r.etapa === CIERRE,
        operario: r.operario ?? null,
        // La advertencia del backend vive UNA sola vez, acá. Si se tira, nadie
        // se entera nunca de que ese pedido se cerró sin pasar por planta.
        advertencia: r.advertencia ?? null,
      })
    } catch (e) {
      if (e instanceof ApiError && e.body?.codigo === "requiere_confirmacion") {
        setPisar({ maquina, anterior: (e.body.registro_anterior ?? {}) as RegistroAnterior })
      } else {
        setPisar(null)
        setError(e instanceof Error ? e.message : "No se pudo registrar el escaneo")
      }
    } finally {
      setGuardando(false)
    }
  }

  /** Ya se volvió atrás en el servidor: de vuelta a la lista de pasos, con la orden nueva. */
  const alVolver = useCallback((paso: PasoElegible) => {
    setListo(null)
    setEtapa(null)
    setError(null)
    setCorregido(paso === "sin_arrancar"
      ? "Listo: la orden quedó sin arrancar."
      : `Listo: la orden quedó en ${etiqueta(paso)}.`)
    recargar()
  }, [recargar])

  /**
   * Volver al listado de pasos.
   *
   * Limpia el error a propósito: el cartel de un intento que ya no está en
   * pantalla no le sirve a nadie, y si no se limpia reaparece en la próxima
   * etapa que elija, como si hubiera fallado ésa.
   */
  const volver = useCallback(() => {
    setEtapa(null)
    setError(null)
  }, [])

  /* ── Pantallas completas ─────────────────────────────────────────────── */

  if (cargando) {
    return <MarcoMolde />
  }

  if (!orden) {
    return (
      <Pantalla>
        <AlertTriangle className="h-16 w-16 text-bad" />
        <p className="font-display text-2xl font-bold text-foreground">No se encontró la orden</p>
        <p className="max-w-sm text-center text-lg font-semibold text-muted-foreground">
          {error ?? "Revisá que el QR sea de una orden que todavía existe."}
        </p>
      </Pantalla>
    )
  }

  // Para el que tocó un paso de más. Se ofrece en la pantalla de «listo» (que
  // es donde se da cuenta) y debajo de la lista de pasos.
  const puedeVolver = destinosVolver(orden).length > 0
  const botonVolver = puedeVolver && (
    <button
      type="button"
      onClick={() => setCorrigiendo(true)}
      className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-[1.25rem] px-4 py-2.5 text-[1.125rem] font-semibold leading-tight text-foreground-2 ring-[1.5px] ring-inset ring-border transition active:scale-[0.98]"
    >
      <ListChecks className="size-[1.375rem] shrink-0" strokeWidth={2.2} />
      Me equivoqué de paso: elegir el correcto
    </button>
  )
  const dialogoVolver = (
    <VolverPasoDialog orden={orden} open={corrigiendo} onOpenChange={setCorrigiendo} onHecho={alVolver} />
  )

  if (listo) {
    return (
      <Marco orden={orden}>
        {/* Pantalla de «listo»: disco verde, título, frase y una tarjeta con
            lo que quedó registrado (etapa, máquina y quién). */}
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 py-6 text-center">
          <span className="grid size-[8.25rem] place-items-center rounded-full bg-ok-soft text-ok ring-12 ring-ok-soft/50">
            <Check className="size-16" strokeWidth={3} />
          </span>
          <h2 className="mt-3 font-display text-[2.5rem] font-bold leading-tight tracking-[-0.015em] text-foreground">
            {listo.cierre ? "Orden cerrada" : "Registrado"}
          </h2>
          <p className="text-[1.375rem] font-bold text-foreground">
            {listo.cierre ? "Salió de la planta. No hace falta escanear nada más." : "Ya podés arrancar."}
          </p>
          <div className="mt-3.5 flex items-center gap-3.5 rounded-[1.25rem] bg-card px-5 py-4 text-left shadow-card">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-lila-soft text-lila">
              {listo.cierre ? <PackageCheck className="size-6" strokeWidth={2.2} /> : <ScanLine className="size-6" strokeWidth={2.2} />}
            </span>
            <span className="min-w-0">
              <b className="block text-xl font-bold text-foreground">{listo.etapa}</b>
              {(listo.maquina || listo.operario) && (
                <span className="block text-[1.0625rem] font-medium text-foreground-2">
                  {[listo.maquina, listo.operario].filter(Boolean).join(" · ")}
                </span>
              )}
            </span>
          </div>
        </div>

        {/* La advertencia del backend, acá y en ningún otro lado.
            Ocupa media pantalla porque lo que dice es grave: o nadie escaneó en
            todo el pedido —y entonces el tablero vino mintiendo— o la orden
            nunca se produjo. Y éste es el único momento en que el que está
            parado al lado de la máquina puede averiguar cuál de las dos es. */}
        {listo.advertencia && (
          <div className="rounded-3xl bg-warn-soft px-6 py-6">
            <p className="flex items-center gap-3 text-xl font-extrabold text-foreground">
              <AlertTriangle className="h-8 w-8 shrink-0 text-warn" strokeWidth={2.5} />
              Se cerró sin paso por planta
            </p>
            <p className="mt-3 text-lg font-bold text-foreground">{listo.advertencia}</p>
            <p className="mt-3 text-lg font-semibold text-foreground">
              Avisá en la oficina antes de irte: dentro de dos días esta orden no
              se va a distinguir de una que recorrió la planta entera.
            </p>
          </div>
        )}

        {botonVolver}
        {dialogoVolver}
      </Marco>
    )
  }

  // Si el catálogo no tiene ninguna de esa etapa, la máquina es opcional.
  const deLaEtapa = maquinas.filter((m) => (m.tipo ?? "").toLowerCase() === etapa)

  // Cómo está la orden para el cierre: ya cerrada, cancelada, o se puede cerrar.
  const cerrada = textoCierre(orden)
  const cancelada = orden.estado === "cancelada"
  // Lo que traba el paso elegido, dicho antes de que lo diga un error.
  const falta = etapa ? faltaAntesDe(orden, etapa) : []
  const sinVerificar = etapa === CIERRE && !!orden.responsable_id && !orden.verificado_en

  // La primera etapa pendiente es la que se resalta: es la que sigue.
  const siguiente = ETAPAS.find((e) => !yaEscaneada(orden, e.valor) && leCorresponde(orden, e.valor))?.valor

  const tarjetasEtapa = ETAPAS.map((e) => {
    // Un solo QR para toda la orden, así que la pantalla tiene que decir qué
    // pasos ya pasaron: si no, el que llega al final no sabe si lo suyo ya lo
    // hizo otro.
    const hecha = yaEscaneada(orden, e.valor)
    const proxima = !hecha && e.valor === siguiente
    return (
      <button
        key={e.valor}
        type="button"
        onClick={() => setEtapa(e.valor)}
        className={`flex min-h-[5.5rem] w-full items-center gap-4 rounded-[1.5rem] bg-card px-[1.125rem] py-4 text-left shadow-card transition active:scale-[0.98] ${
          proxima ? "ring-2 ring-inset ring-lila" : ""
        }`}
      >
        <span className={`grid size-14 shrink-0 place-items-center rounded-full ${
          hecha ? "bg-ok-soft text-ok" : proxima ? "bg-primary text-primary-foreground" : "bg-subtle text-lila"
        }`}>
          {hecha ? <Check className="size-7" strokeWidth={2.2} /> : <ScanLine className="size-7" strokeWidth={2.2} />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-[1.375rem] font-bold leading-tight text-foreground">{e.label}</b>
          <small className={`text-[0.9375rem] ${hecha ? "font-semibold text-ok" : "font-medium text-foreground-2"}`}>
            {hecha ? `Ya escaneada · ${hecha}` : leCorresponde(orden, e.valor) ? "Pendiente" : "Esta orden no la lleva"}
          </small>
        </span>
        <ChevronRight className="size-[1.625rem] shrink-0 text-muted-foreground" strokeWidth={2.4} />
      </button>
    )
  })

  return (
    <Marco orden={orden}>
      {dialogoVolver}
      <Dialog open={pisar !== null} onOpenChange={(si) => { if (!si && !guardando) setPisar(null) }}>
        <DialogContent showCloseButton={false} className="max-w-md rounded-3xl">
          <DialogTitle className="text-2xl leading-tight">{etapa && etiqueta(etapa)} ya estaba registrada</DialogTitle>
          <DialogDescription className="text-lg text-foreground">
            {[pisar?.anterior.operario, pisar?.anterior.maquina, pisar?.anterior.fecha && fechaCorta(pisar.anterior.fecha)]
              .filter(Boolean).join(" · ") || "No dice quién la registró."}
            <span className="mt-2 block font-semibold">¿La reemplazás por la tuya?</span>
          </DialogDescription>
          <div className="mt-2 flex flex-col gap-3">
            <BotonGrande texto="Sí, reemplazar" cargando={guardando} tono="cierre" onClick={() => registrar(pisar!.maquina, true)} />
            <BotonBorde texto="No, dejarla como estaba" disabled={guardando} onClick={() => setPisar(null)} />
          </div>
        </DialogContent>
      </Dialog>
      {!etapa || cerrada ? (
        <>
          {corregido && (
            <p role="status" className="flex items-center gap-3 rounded-[1.5rem] bg-ok-soft px-5 py-4 text-[1.125rem] font-bold text-foreground">
              <Check className="size-6 shrink-0 text-ok" strokeWidth={2.6} />
              {corregido}
            </p>
          )}
          {cerrada ? (
            /* ── Orden YA CERRADA ────────────────────────────────────────
               No admite más escaneos (CU-03): el servidor los rechaza. Si se
               cerró por error está «Me equivoqué de paso», abajo; si el trabajo
               salió mal, la oficina abre el retrabajo con «Hay que rehacerla». */
            <>
              <div className="rounded-[1.5rem] bg-ok-soft p-5">
                <span className="flex items-center justify-between gap-3">
                  <span className="text-[1.375rem] font-bold text-foreground">
                    Orden finalizada
                  </span>
                  <PackageCheck className="size-8 shrink-0 text-ok" strokeWidth={2.5} />
                </span>
                <span className="mt-1 block text-[1.0625rem] font-semibold text-foreground">
                  {cerrada}
                </span>
              </div>

              <p className="mx-1 text-[1.0625rem] font-medium leading-snug text-foreground-2">
                Ya no se registran más etapas. Si el trabajo salió mal y hay que hacerlo de
                nuevo, avisá en la oficina.
              </p>
            </>
          ) : (
            <>
              {/* En una orden CANCELADA no se ofrece ninguna etapa: el servidor
                  las rechaza a todas. El panel de abajo dice qué pasa y qué
                  hacer, y es lo único que se muestra. */}
              {!cancelada && (
                <>
                  <Titulo>¿Qué vas a hacer?</Titulo>
                  {tarjetasEtapa}

                  {/* El cierre, separado de las tres etapas, con rótulo propio
                      para que no se lea como «un paso más». */}
                  <div
                    className="mx-1 mt-1.5 flex items-center gap-3 text-[0.9375rem] font-bold uppercase tracking-[0.04em] text-muted-foreground after:h-px after:flex-1 after:bg-border"
                    aria-hidden
                  >
                    Cierre
                  </div>
                </>
              )}

              {cancelada ? (
                /* El backend rechaza escanear una orden cancelada. Decirlo acá
                   es un viaje menos y un error menos en la cara del operario. */
                <div className="rounded-[1.5rem] bg-card p-5 shadow-card ring-[1.5px] ring-inset ring-border">
                  <span className="block text-[1.375rem] font-bold text-foreground">
                    Orden cancelada
                  </span>
                  <span className="mt-1 block text-[0.9375rem] font-medium text-foreground-2">
                    Una orden cancelada no se finaliza. Si es un error, hay que
                    reactivarla desde Órdenes de Trabajo.
                  </span>
                </div>
              ) : !puedeCerrar ? (
                <p className="px-1 text-[1.0625rem] font-semibold leading-snug text-foreground-2">
                  Cuando el trabajo esté terminado, la orden la finaliza su responsable o un administrador.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setEtapa(CIERRE)}
                  className="flex flex-col gap-1.5 rounded-[1.5rem] bg-card p-[1.125rem] text-left shadow-card ring-[1.5px] ring-inset ring-border transition active:scale-[0.98]"
                >
                  {/* La señal de que este botón CIERRA el pedido es el rótulo
                      rojo, no el color de fondo: no se lee como «un paso más». */}
                  <span className="inline-flex h-7 items-center self-start rounded-full bg-bad-soft px-3 text-sm font-semibold text-bad">
                    Cierra el pedido
                  </span>
                  <span className="flex items-center gap-3.5">
                    <span className="grid size-14 shrink-0 place-items-center rounded-full bg-bad-soft text-bad">
                      <Check className="size-7" strokeWidth={2.4} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <b className="text-[1.375rem] font-bold leading-tight text-foreground">
                        Finalizar la orden
                      </b>
                      <small className="text-[0.9375rem] font-medium text-foreground-2">
                        El trabajo está terminado y sale de la planta
                      </small>
                    </span>
                    <ChevronRight className="size-[1.625rem] shrink-0 text-muted-foreground" strokeWidth={2.4} />
                  </span>
                </button>
              )}
            </>
          )}

          {botonVolver}
        </>
      ) : etapa === CIERRE ? (
        /* ── Confirmación del cierre ──────────────────────────────────────
           Termina el pedido: primero se dice en palabras QUÉ orden se va a
           cerrar y qué implica, después se cuenta lo que se hizo, y el botón
           que cierra está abajo de todo eso. */
        <>
          <Titulo>¿Cerramos esta orden?</Titulo>

          <div className="flex flex-col gap-3.5 rounded-[1.5rem] bg-card p-5 shadow-card">
            <p className="text-lg leading-snug text-foreground">
              Vas a finalizar la orden <b className="font-mono text-base font-bold">{orden.numero}</b>
              {orden.producto_nombre && <> · {orden.producto_nombre}</>}
              {orden.cliente_nombre && <> · {orden.cliente_nombre}</>}
            </p>
            <p className="text-[1.0625rem] leading-snug text-foreground-2">
              Queda terminada y sale de la planta. No hay que escanear nada más.
            </p>
          </div>

          {falta.length > 0 ? (
            <Aviso>Todavía no se puede cerrar: falta registrar {enLista(falta)}.</Aviso>
          ) : sinVerificar ? (
            <Aviso>
              Todavía no se puede cerrar: falta que {orden.responsable_nombre ?? "el responsable"} revise
              la orden y la verifique.
            </Aviso>
          ) : (
            <CamposCierre orden={orden} cierre={cierre} disabled={guardando} />
          )}

          {/* El error va ACÁ, pegado al botón que lo provocó, y no arriba de
              todo: si el cierre falla mientras el operario mira «Sí,
              finalizar», el cartel al tope de la página le queda fuera del
              scroll — toca, no pasa nada visible, vuelve a tocar. */}
          {error && <CartelError texto={error} />}

          {!falta.length && !sinVerificar && (
            <BotonGrande
              texto={`Sí, finalizar ${orden.numero}`}
              cargando={guardando}
              disabled={!cierre.completo}
              onClick={() => registrar(null)}
              tono="cierre"
            />
          )}

          {/* Volver tiene que ser tan fácil de acertar como confirmar: el que
              llegó acá sin querer sale de un toque, no buscando un enlace. */}
          <BotonBorde texto="No, volver" disabled={guardando} onClick={volver} />
        </>
      ) : (
        <>
          <Titulo>{etiqueta(etapa)}</Titulo>

          {/* El aviso va acá y no sólo en la lista de pasos: si dos operarios
              escanean lo mismo, el segundo tiene que enterarse. Se avisa y se
              pide confirmar: a veces se vuelve a pasar y es legítimo. */}
          {yaEscaneada(orden, etapa) && (
            <Aviso>
              Esta etapa ya la escanearon: {yaEscaneada(orden, etapa)}. Si
              seguís, te vamos a preguntar antes de reemplazarla.
            </Aviso>
          )}

          {falta.length > 0 ? (
            <Aviso>
              Antes hay que registrar {enLista(falta)}. Tocá «Cambiar de paso» y empezá por ahí.
            </Aviso>
          ) : (
            <>
              {etapa === "extrusion" && (
                <label className="flex flex-col gap-2 rounded-[1.5rem] bg-card p-5 shadow-card">
                  <span className="text-lg font-bold text-foreground">
                    Kilos de cada bobina <span className="font-medium text-foreground-2">(opcional)</span>
                  </span>
                  <Input
                    value={kilos}
                    autoComplete="off"
                    disabled={guardando}
                    onChange={(e) => { setKilos(e.target.value); setError(null) }}
                    placeholder="Ej.: 21,5 20 22"
                    className="h-16 text-xl font-bold"
                  />
                  <span className="text-base font-medium text-foreground-2">Separalos con un espacio.</span>
                </label>
              )}

              {etapa === "impresion" && (
                <label className="flex flex-col gap-2 rounded-[1.5rem] bg-card p-5 shadow-card">
                  <span className="text-lg font-bold text-foreground">
                    Colores que usaste <span className="font-medium text-foreground-2">(opcional)</span>
                  </span>
                  <textarea
                    rows={2}
                    value={colores ?? (orden.impresion_colores ?? []).filter(Boolean).join(", ")}
                    autoComplete="off"
                    disabled={guardando}
                    onChange={(e) => setColores(e.target.value)}
                    placeholder="Ej.: rojo, azul, negro"
                    className={AREA}
                  />
                  <span className="text-base font-medium text-foreground-2">Separalos con una coma.</span>
                </label>
              )}

              {/* Igual que en el cierre: el error, al lado del botón que falló. */}
              {error && <CartelError texto={error} />}

              {deLaEtapa.length > 0 ? (
                <>
                  <h3 className="mx-1 mt-1 text-[1.375rem] font-bold text-foreground">¿En qué máquina?</h3>
                  {deLaEtapa.map((m) => (
                    <BotonGrande key={m.id} texto={m.nombre} cargando={guardando} onClick={() => registrar(m)} />
                  ))}
                </>
              ) : (
                <BotonGrande
                  texto={`Empezar ${etiqueta(etapa).toLowerCase()}`}
                  cargando={guardando}
                  onClick={() => registrar(null)}
                  icono="escaneo"
                />
              )}
            </>
          )}

          {/* Siempre, incluso si la etapa vino en el QR (`?etapa=`): si no, no
              habría forma de llegar al cierre ni de corregir un QR equivocado. */}
          <button
            type="button"
            disabled={guardando}
            onClick={volver}
            className="inline-flex min-h-14 items-center gap-2 self-center rounded-full px-[1.125rem] text-lg font-bold text-lila disabled:opacity-50"
          >
            <ChevronLeft className="size-[1.375rem]" strokeWidth={2.4} />
            Cambiar de paso
          </button>
        </>
      )}
    </Marco>
  )
}

/**
 * El marco de toda pantalla con una orden abierta: marca, cabecera azul con
 * el trabajo y, debajo, lo que toque. Columna de ancho de celular, centrada
 * en escritorio.
 */
function Marco({ orden, children }: { orden: OrdenTrabajo; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pb-10 pt-[1.125rem]">
      <div className="mx-auto flex w-full max-w-[28.75rem] flex-1 flex-col gap-4 md:max-w-[32rem]">

        {/* Marca */}
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-10 text-brand dark:text-white" />
          <span className="font-brand text-2xl font-bold lowercase leading-none text-foreground">etiplast</span>
        </div>

        {/* Qué trabajo es. Primero el producto: es lo que mira el operario. */}
        <header className="relative isolate flex flex-col gap-1.5 overflow-clip rounded-[1.75rem] bg-hero px-[1.375rem] py-5 text-white">
          <MarcaAgua />
          <div className="flex items-center justify-between gap-2.5">
            <p className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.015em]">Orden <span className="whitespace-nowrap">{orden.numero}</span></p>
            <span className="inline-flex h-[1.875rem] shrink-0 items-center gap-[0.4375rem] rounded-full bg-white/20 px-3 text-sm font-semibold">
              <span className="size-2 rounded-full bg-gold" />
              {ESTADO_LABEL[orden.estado] ?? orden.estado}
            </span>
          </div>
          <p className="text-xl font-semibold leading-tight">
            {orden.producto_nombre ?? "Sin producto cargado"}
          </p>
          <p className="text-[1.0625rem] text-white/85">{orden.cliente_nombre}</p>
          {(orden.cantidad != null || orden.lote) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 border-t border-white/25 pt-3 text-[1.0625rem] font-semibold">
              {orden.cantidad != null && <span>{orden.cantidad.toLocaleString("es-AR")} etiquetas</span>}
              {orden.lote && <span className="font-mono text-[0.9375rem] text-white/90">{orden.lote}</span>}
            </div>
          )}
        </header>

        {children}
      </div>
    </div>
  )
}

/** La misma pantalla mientras llega la orden: el bloque azul y los tres pasos. */
function MarcoMolde() {
  const hueco = "rounded-full bg-white/20"
  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pb-10 pt-[1.125rem]">
      <AvisoCargando>Abriendo la orden…</AvisoCargando>
      <div className="mx-auto flex w-full max-w-[28.75rem] flex-1 flex-col gap-4 md:max-w-[32rem]">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-10 text-brand dark:text-white" />
          <span className="font-brand text-2xl font-bold lowercase leading-none text-foreground">etiplast</span>
        </div>
        <div className="flex flex-col gap-3.5 rounded-[1.75rem] bg-hero px-[1.375rem] py-5">
          <div className="flex items-center justify-between gap-2.5">
            <Skeleton className={`h-7 w-2/5 ${hueco}`} />
            <Skeleton className={`h-[1.875rem] w-28 ${hueco}`} />
          </div>
          <Skeleton className={`h-5 w-4/5 ${hueco}`} />
          <Skeleton className={`h-4 w-3/5 ${hueco}`} />
        </div>
        <Skeleton className="mx-1 mt-2 h-8 w-3/5 rounded-xl" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex min-h-[5.5rem] items-center gap-4 rounded-[1.5rem] bg-card px-[1.125rem] py-4 shadow-card">
            <Skeleton className="size-14 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2.5">
              <Skeleton className="h-5 w-2/5 rounded-full" />
              <Skeleton className="h-3.5 w-3/5 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Título de cada paso (el `es-h` de la maqueta). */
function Titulo({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mx-1 mt-2 font-display text-[1.875rem] font-bold leading-[1.1] tracking-[-0.015em] text-foreground">
      {children}
    </h2>
  )
}

/** «Ojo con esto»: lo que no bloquea pero hay que leer antes de tocar. */
function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-3 rounded-[1.125rem] bg-warn-soft px-4 py-3.5 text-[1.0625rem] font-bold leading-snug text-foreground">
      <AlertTriangle className="mt-0.5 size-6 shrink-0 text-warn" strokeWidth={2.2} />
      <span>{children}</span>
    </p>
  )
}

/** Lo mismo que `Aviso` pero en rojo: algo falló y no quedó registrado. */
function CartelError({ texto }: { texto: string }) {
  return (
    <p className="flex items-start gap-3 rounded-[1.125rem] bg-bad-soft px-4 py-3.5 text-[1.0625rem] font-bold leading-snug text-bad" role="alert">
      <AlertTriangle className="mt-0.5 size-6 shrink-0" strokeWidth={2.2} />
      <span>{texto}</span>
    </p>
  )
}

/** El «no» de una confirmación: tan fácil de acertar como el «sí». */
function BotonBorde({ texto, disabled, onClick }: { texto: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-[4.25rem] w-full items-center justify-center rounded-full px-5 text-xl font-bold text-foreground ring-2 ring-inset ring-border transition active:scale-[0.98] disabled:opacity-50"
    >
      {texto}
    </button>
  )
}

function BotonGrande(
  { texto, cargando, disabled = false, onClick, tono = "paso", icono = "maquina" }:
  {
    texto: string; cargando: boolean; disabled?: boolean; onClick: () => void
    tono?: "paso" | "cierre"; icono?: "maquina" | "escaneo"
  },
) {
  // El del cierre va relleno y centrado: es el único botón de la pantalla que
  // hace algo que no se puede «desescanear», y no puede verse igual que el
  // «empezar tal etapa» de las otras tres, que son tarjetas con ícono.
  if (tono === "cierre") {
    return (
      <button
        type="button"
        disabled={cargando || disabled}
        onClick={onClick}
        className="flex min-h-[4.25rem] w-full items-center justify-center gap-2.5 rounded-full bg-primary px-5 text-xl font-bold text-primary-foreground transition active:scale-[0.98] disabled:opacity-60"
      >
        {cargando && <Loader2 className="size-6 shrink-0 animate-spin" />}
        {texto}
      </button>
    )
  }

  const Icono = icono === "escaneo" ? ScanLine : Wrench
  return (
    <button
      type="button"
      disabled={cargando || disabled}
      onClick={onClick}
      className="flex min-h-20 w-full items-center justify-between gap-3.5 rounded-[1.5rem] bg-card py-3 pl-7 pr-6 text-left text-[1.4375rem] font-bold text-foreground shadow-card transition active:scale-[0.98] disabled:opacity-60"
    >
      <span className="flex min-w-0 items-center gap-3.5">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <Icono className="size-[1.625rem]" strokeWidth={2.2} />
        </span>
        <span className="min-w-0">{texto}</span>
      </span>
      {cargando
        ? <Loader2 className="size-[1.625rem] shrink-0 animate-spin text-primary" />
        : <ChevronRight className="size-[1.625rem] shrink-0 text-muted-foreground" strokeWidth={2.4} />}
    </button>
  )
}

function Pantalla({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6">
      {children}
    </div>
  )
}
