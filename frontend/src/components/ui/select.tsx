"use client"

/**
 * `<Select>` — la cara vieja del desplegable, para no tocar 15 pantallas.
 *
 * QUÉ ES ESTO. Antes este archivo envolvía un `<select>` NATIVO: le daba el
 * borde y el fondo de `<Input>` y quedaba lindo… hasta que se abría. La LISTA
 * de un `<select>` no la dibuja el navegador, la dibuja el SISTEMA OPERATIVO:
 * en Mac sale oscura y pasa desapercibido, en Windows sale blanca, con fuente
 * chica y ajena al tema del ERP. No hay CSS que la alcance. La planta trabaja
 * en Windows. (La prueba de que ya molestaba: el dashboard pintaba cada
 * `<option>` a mano con colores inline para que se leyeran.)
 *
 * Así que adentro ya no hay nada nativo: esto traduce a `<Selector>`, el
 * desplegable propio, que es HTML y se ve igual en los dos sistemas.
 *
 * SE MANTIENE LA FORMA DE AFUERA —`value`, `onChange` con `e.target.value` y
 * los `<option>` como children— para que las pantallas que ya lo usaban no
 * cambien una línea. Para algo nuevo, usá `<Selector>` directo: recibe un
 * arreglo de opciones y te devuelve el valor pelado, sin evento de mentira.
 *
 * LÍMITE CONOCIDO: el evento que recibe `onChange` NO es un evento del DOM, es
 * un objeto con `target.value` y nada más. Alcanza porque las 15 pantallas sólo
 * leen eso (verificado), y no hay ningún `<Select>` dentro de un `<form>` que
 * se envíe solo: todos son controlados. Si algún día hace falta `name`,
 * `required` o envío nativo, se agrega un `<input type="hidden">` acá adentro,
 * no se vuelve al `<select>`.
 */

import * as React from "react"

import { Selector, type OpcionSelector, type VarianteSelector } from "@/components/ui/selector"

/**
 * El `onChange` de siempre, pero el `target` es de mentira: sólo trae `value`.
 * Se exporta para que un handler suelto se pueda tipar con esto en vez de con
 * `React.ChangeEvent<HTMLSelectElement>`, que ya no es lo que llega.
 */
export type CambioSelect = { target: { value: string } }

interface Props {
  value?: string | number
  onChange?: (e: CambioSelect) => void
  disabled?: boolean
  autoFocus?: boolean
  className?: string
  "aria-label"?: string
  variante?: VarianteSelector
  children?: React.ReactNode
}

/** El texto de un `<option>`: puede venir partido («{nombre}{sufijo}»). */
function textoDe(nodo: React.ReactNode): string {
  if (nodo === null || nodo === undefined || typeof nodo === "boolean") return ""
  if (typeof nodo === "string" || typeof nodo === "number") return String(nodo)
  if (Array.isArray(nodo)) return nodo.map(textoDe).join("")
  if (React.isValidElement(nodo)) {
    return textoDe((nodo.props as { children?: React.ReactNode }).children)
  }
  return ""
}

/**
 * Junta los `<option>` que haya abajo, estén donde estén: sueltos, dentro de un
 * `.map()`, de un fragmento o de un `&&` que no se cumplió.
 */
function juntarOpciones(children: React.ReactNode, salida: OpcionSelector[] = []): OpcionSelector[] {
  React.Children.forEach(children, (hijo) => {
    if (!React.isValidElement(hijo)) return
    const props = hijo.props as {
      value?: string | number
      disabled?: boolean
      children?: React.ReactNode
    }
    if (hijo.type === "option") {
      const label = textoDe(props.children)
      salida.push({
        // Sin `value`, el nativo usa el texto. Se copia esa regla.
        valor: props.value !== undefined ? String(props.value) : label,
        label,
        disabled: props.disabled,
      })
      return
    }
    // Fragmentos y cualquier otro envoltorio: seguir bajando.
    if (props.children) juntarOpciones(props.children, salida)
  })
  return salida
}

function Select({
  value,
  onChange,
  disabled,
  autoFocus,
  className,
  variante,
  children,
  ...resto
}: Props) {
  const opciones = React.useMemo(() => juntarOpciones(children), [children])
  const actual = value === undefined || value === null ? "" : String(value)

  return (
    <Selector
      opciones={opciones}
      valor={actual}
      onCambio={(v) => onChange?.({ target: { value: v } })}
      etiqueta={resto["aria-label"]}
      disabled={disabled}
      autoFocus={autoFocus}
      variante={variante}
      // Como el `<select>` de antes: lo que se le pasaba como `className`
      // vestía al campo mismo, así que va al disparador, no al contenedor.
      className="w-full min-w-0"
      claseDisparador={className}
      // El nativo sin elección muestra la primera opción, no un placeholder.
      placeholder={opciones[0]?.label ?? "Elegir…"}
    />
  )
}

export { Select }
