"use client"

/**
 * EL desplegable del ERP. Uno solo, mismo aspecto en toda la aplicación.
 *
 * POR QUÉ NO USAR `<select>`: el navegador delega la lista de opciones al
 * SISTEMA OPERATIVO. En Mac sale oscura y queda bien; en Windows sale blanca
 * con fuente chica, ignora el tema del ERP y no hay CSS que la toque — es una
 * ventana del sistema, no HTML. La planta trabaja en Windows.
 *
 * Lo que NO se pierde al dejar el nativo (y por eso está todo esto acá):
 * teclado completo, búsqueda por letra, lectores de pantalla y cerrar al tocar
 * afuera. Un div con un onClick se ve igual pero deja afuera a quien navega
 * con Tab.
 *
 * POR QUÉ EL PANEL VA EN UN PORTAL AL BODY, y no `absolute` al lado del
 * disparador: hay dos contenedores en la app que se lo comerían.
 *
 *   · `DataTable` envuelve la tabla en `overflow-hidden` + `overflow-x-auto`:
 *     un panel `absolute` adentro de una fila queda recortado por el borde.
 *   · `DialogContent` se centra con `translate-x-[-50%]`. Un `transform` crea
 *     BLOQUE CONTENEDOR, así que adentro de un diálogo `position: fixed` deja
 *     de ser relativo a la pantalla y las coordenadas salen corridas.
 *
 * Sacándolo al `<body>` —que no tiene transform ni overflow— las coordenadas
 * de `getBoundingClientRect()` valen siempre. El precio es el cierre del
 * diálogo de Radix, resuelto abajo en `frenarCierreDelDialogo`.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronDown, Check } from "lucide-react"

import { cn } from "@/lib/utils"

export interface OpcionSelector {
  /** Lo que se guarda. Cadena vacía = la opción “sin elegir”. */
  valor: string
  /** Lo que se lee en pantalla. */
  label: string
  /** Se muestra pero no se puede elegir. */
  disabled?: boolean
}

/**
 * Cómo se dibuja el disparador. El panel de opciones es el MISMO en las dos:
 * lo que cambia es el campo, para que haga juego con los `<Input>` que tiene al
 * lado. Un desplegable que no se parece al campo de al lado se lee como un error.
 */
export type VarianteSelector =
  /** Caja, igual que `<Input>`. Es lo normal. */
  | "campo"
  /** Renglón subrayado y grande, el de las pantallas de carga de órdenes. */
  | "linea"

interface Props {
  opciones: OpcionSelector[]
  valor: string
  onCambio: (valor: string) => void
  /** Texto del disparador cuando no hay nada elegido. */
  placeholder?: string
  /** Nombre del campo para quien usa lector de pantalla. */
  etiqueta?: string
  disabled?: boolean
  autoFocus?: boolean
  variante?: VarianteSelector
  /**
   * Se aplica al CONTENEDOR, que tiene al disparador como único hijo. Las
   * hojas de estilo que visten el desplegable para un contexto lo usan así
   * —`.ficha-selector > button`, en la hoja blanca de la orden—: si esta
   * clase pasara al botón, esas reglas dejan de alcanzarlo y en la hoja
   * blanca quedaba texto blanco sobre papel blanco (pasó).
   */
  className?: string
  /** Se aplica al botón que abre la lista. */
  claseDisparador?: string
  /**
   * Se aplica a la raíz del panel de opciones. Hace falta aparte porque el
   * panel vive en el `<body>`, AFUERA del contenedor: una regla del tipo
   * `.algo li` escrita para el contenedor no llega a las opciones.
   */
  clasePanel?: string
}

/** Alto máximo del panel. Más que esto y tapa media pantalla. */
const ALTO_MAXIMO = 320
/** Aire entre el disparador y el panel. */
const SEPARACION = 6
/** Aire contra el filo derecho de la pantalla cuando el panel se ensancha. */
const MARGEN_PANTALLA = 8
/** Ventana para encadenar letras en la búsqueda por teclado, en ms. */
const VENTANA_TIPEO = 600

/** Compara sin acentos ni mayúsculas: «Cañón» tiene que encontrarse con «can». */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
}

interface Coordenadas {
  izquierda: number
  /** Ancho del disparador: el panel nunca es más angosto que él. */
  ancho: number
  /** Lo que queda hasta el filo derecho de la pantalla. */
  anchoMaximo: number
  /** Medido desde arriba de la pantalla. */
  arriba: number
  /** Alto disponible, ya recortado a lo que entra. */
  alto: number
}

export function Selector({
  opciones,
  valor,
  onCambio,
  placeholder = "Elegir…",
  etiqueta,
  disabled = false,
  autoFocus = false,
  variante = "campo",
  className = "",
  claseDisparador = "",
  clasePanel = "",
}: Props) {
  const [abierto, setAbierto] = useState(false)
  /** Opción marcada con el teclado, que todavía no se eligió. */
  const [marcada, setMarcada] = useState(0)
  const [coords, setCoords] = useState<Coordenadas | null>(null)

  const disparador = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const tipeo = useRef({ texto: "", momento: 0 })
  const idLista = useId()

  const elegida = opciones.find((o) => o.valor === valor)

  /**
   * Mide el disparador y decide si el panel abre para abajo o para arriba.
   *
   * Es una LECTURA pura, no toca estado: se la llama al abrir y al moverse la
   * página. Medir adentro de un efecto obligaría a pintar el panel una vez en
   * 0,0 y acomodarlo después — se ve el salto, y el linter lo marca con razón.
   */
  const medir = useCallback((): Coordenadas | null => {
    const caja = disparador.current?.getBoundingClientRect()
    if (!caja) return null
    const abajo = window.innerHeight - caja.bottom - SEPARACION
    const arriba = caja.top - SEPARACION
    // Para arriba sólo si abajo no entra y arriba entra mejor: abrir hacia
    // arriba por costumbre marea, abrir hacia un lugar que no entra, peor.
    const haciaArriba = abajo < Math.min(ALTO_MAXIMO, arriba) && arriba > abajo
    const alto = Math.max(120, Math.min(ALTO_MAXIMO, haciaArriba ? arriba : abajo))
    return {
      izquierda: caja.left,
      ancho: caja.width,
      anchoMaximo: Math.max(caja.width, window.innerWidth - caja.left - MARGEN_PANTALLA),
      arriba: haciaArriba ? caja.top - SEPARACION - alto : caja.bottom + SEPARACION,
      alto,
    }
  }, [])

  // Seguir al disparador si la página se mueve abajo del panel. `capture` para
  // enterarse también del scroll de un contenedor interno, que no burbujea.
  useEffect(() => {
    if (!abierto) return
    const alMover = () => setCoords(medir())
    window.addEventListener("scroll", alMover, true)
    window.addEventListener("resize", alMover)
    return () => {
      window.removeEventListener("scroll", alMover, true)
      window.removeEventListener("resize", alMover)
    }
  }, [abierto, medir])

  // Cerrar al tocar afuera. En `mousedown` y no en `click`: si se cierra recién
  // en el click, un botón que esté debajo del panel recibe el suyo igual.
  useEffect(() => {
    if (!abierto) return
    const alTocarAfuera = (e: MouseEvent) => {
      const destino = e.target as Node
      if (panel.current?.contains(destino)) return
      if (disparador.current?.contains(destino)) return
      setAbierto(false)
    }
    document.addEventListener("mousedown", alTocarAfuera)
    return () => document.removeEventListener("mousedown", alTocarAfuera)
  }, [abierto])

  /**
   * El panel vive en el `<body>`, o sea FUERA del diálogo de Radix. Radix
   * escucha `pointerdown` en `document` y cierra el diálogo cuando el toque no
   * cayó adentro suyo: sin esto, elegir una opción cerraría el formulario
   * entero y se perdería lo cargado.
   *
   * Se corta en fase de CAPTURA sobre el panel, antes de que el evento llegue a
   * `document`. Un `stopPropagation` de React no alcanza: React engancha sus
   * handlers en la raíz de la app y el portal cuelga del body, afuera.
   *
   * OJO CON QUÉ SE CORTA. React 18 escucha los eventos de un portal en el nodo
   * donde cuelga —acá el `<body>`—, así que frenar el `mousedown` también se
   * come el de React: el `onMouseDown` de las opciones nunca se dispararía y el
   * desplegable quedaría mirando sin dejar elegir nada (pasó: el resaltado al
   * pasar el mouse andaba y el click no hacía nada). Por eso las opciones se
   * eligen en `click`, que no se frena, y acá sólo se frenan los eventos de
   * «apretar» que son los que Radix mira para cerrar.
   */
  const frenarCierreDelDialogo = useCallback((nodo: HTMLDivElement | null) => {
    panel.current = nodo
    if (!nodo) return
    const frenar = (e: Event) => e.stopPropagation()
    nodo.addEventListener("pointerdown", frenar, true)
    nodo.addEventListener("mousedown", frenar, true)
    nodo.addEventListener("touchstart", frenar, true)
  }, [])

  // Que la opción marcada quede siempre a la vista al moverse con las flechas.
  useEffect(() => {
    if (!abierto) return
    lista.current?.children[marcada]?.scrollIntoView({ block: "nearest" })
  }, [abierto, marcada])

  /** Abre con la marca puesta en lo que ya está elegido, no en la primera. */
  const abrir = () => {
    const i = opciones.findIndex((o) => o.valor === valor)
    setMarcada(i >= 0 ? i : 0)
    setCoords(medir())
    setAbierto(true)
  }

  const cerrar = () => {
    setAbierto(false)
    disparador.current?.focus()
  }

  const elegir = (i: number) => {
    const o = opciones[i]
    if (!o || o.disabled) return
    onCambio(o.valor)
    cerrar()
  }

  /** Salta a la primera opción que empieza con lo tecleado, como el nativo. */
  const buscarPorLetra = (letra: string) => {
    const ahora = Date.now()
    const texto =
      ahora - tipeo.current.momento < VENTANA_TIPEO ? tipeo.current.texto + letra : letra
    tipeo.current = { texto, momento: ahora }
    const buscado = normalizar(texto)
    const i = opciones.findIndex((o) => !o.disabled && normalizar(o.label).startsWith(buscado))
    if (i >= 0) setMarcada(i)
  }

  /** Salta la opción deshabilitada en vez de frenar la flecha ahí. */
  const mover = (desde: number, paso: 1 | -1) => {
    for (let i = desde + paso; i >= 0 && i < opciones.length; i += paso) {
      if (!opciones[i].disabled) return i
    }
    return desde
  }

  const alTeclear = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (!abierto) {
      // Abrir también con flechas: es lo que espera quien viene de un <select>.
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault()
        abrir()
      }
      return
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault()
        setMarcada((i) => mover(i, 1))
        break
      case "ArrowUp":
        e.preventDefault()
        setMarcada((i) => mover(i, -1))
        break
      case "Home":
        e.preventDefault()
        setMarcada(mover(-1, 1))
        break
      case "End":
        e.preventDefault()
        setMarcada(mover(opciones.length, -1))
        break
      case "Enter":
      case " ":
        e.preventDefault()
        elegir(marcada)
        break
      case "Escape":
        e.preventDefault()
        cerrar()
        break
      case "Tab":
        setAbierto(false)
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          buscarPorLetra(e.key)
        }
    }
  }

  const esCampo = variante === "campo"

  return (
    <div className={cn("relative", className)}>
      <button
        ref={disparador}
        type="button"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={abierto ? idLista : undefined}
        aria-haspopup="listbox"
        aria-label={etiqueta}
        disabled={disabled}
        autoFocus={autoFocus}
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        onKeyDown={alTeclear}
        className={cn(
          "flex w-full items-center gap-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          esCampo
            ? // Mismos valores que `<Input>` — si cambia uno, cambian los dos.
              "h-12 min-w-0 rounded-2xl border border-border bg-subtle px-4 py-2 text-base outline-none focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/40"
            : "border-b-[1.5px] border-input px-0.5 pb-2 text-[1.1875rem] hover:border-foreground/40 focus-visible:border-gold focus-visible:outline-none",
          claseDisparador
        )}
      >
        <span
          className={cn(
            "flex-1 truncate",
            esCampo ? "" : "text-[1.1875rem]",
            elegida ? "font-semibold text-foreground" : "font-medium text-muted-foreground"
          )}
        >
          {elegida?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn(
            "shrink-0 text-muted-foreground transition-transform",
            esCampo ? "size-5" : "h-[1.125rem] w-[1.125rem]",
            abierto && "rotate-180"
          )}
        />
      </button>

      {/* `typeof document` y no un estado de «ya montó»: el panel sólo existe
          después de un click, así que nunca está abierto durante la hidratación
          y no hay desajuste posible entre servidor y navegador. */}
      {abierto &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={frenarCierreDelDialogo}
            // z arriba del overlay del diálogo (z-50), que si no lo tapa.
            className={cn("fixed z-[100]", clasePanel)}
            style={{
              left: coords.izquierda,
              top: coords.arriba,
              // Como el nativo: nunca más angosto que el campo, pero si las
              // opciones no entran se ensancha en vez de partirlas en dos
              // renglones (la columna «OT» de un remito mide 128px y ahí
              // «Texto libre» quedaba cortado al medio).
              minWidth: coords.ancho,
              width: "max-content",
              maxWidth: coords.anchoMaximo,
              // Mientras hay un diálogo modal abierto, Radix le pone
              // `pointer-events: none` al <body> para que no se pueda tocar
              // nada de atrás. El panel cuelga del body, así que HEREDA ese
              // apagón: se ve, pero ninguna opción se deja clickear. Se lo
              // devuelve acá, que es lo único que tiene que seguir vivo.
              pointerEvents: "auto",
            }}
          >
            <ul
              ref={lista}
              id={idLista}
              role="listbox"
              aria-label={etiqueta}
              tabIndex={-1}
              onKeyDown={alTeclear}
              style={{ maxHeight: coords.alto }}
              className="w-full overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover p-1.5 shadow-xl"
            >
              {opciones.map((o, i) => {
                const esElegida = o.valor === valor
                return (
                  <li
                    key={o.valor || `vacio-${i}`}
                    role="option"
                    aria-selected={esElegida}
                    aria-disabled={o.disabled || undefined}
                    // En `click` y no en `mousedown`: el panel frena el
                    // mousedown en captura (ver `frenarCierreDelDialogo`) y ese
                    // freno también le tapa el evento a React.
                    onClick={() => elegir(i)}
                    onMouseEnter={() => !o.disabled && setMarcada(i)}
                    // Alto cómodo a propósito: esto lo usa gente grande en planta.
                    className={cn(
                      "flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2.5 text-[1.0625rem]",
                      o.disabled
                        ? "cursor-not-allowed text-muted-foreground/50"
                        : "cursor-pointer",
                      i === marcada && !o.disabled && "bg-subtle",
                      esElegida
                        ? "font-bold text-foreground"
                        : !o.disabled && "font-medium text-secondary-foreground"
                    )}
                  >
                    <Check
                      className={cn(
                        "h-[1.125rem] w-[1.125rem] shrink-0 text-lila",
                        !esElegida && "invisible"
                      )}
                      strokeWidth={2.6}
                    />
                    <span className="flex-1">{o.label}</span>
                  </li>
                )
              })}
            </ul>
          </div>,
          document.body
        )}
    </div>
  )
}
