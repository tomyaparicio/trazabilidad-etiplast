import type { ComponentProps } from "react"

interface Props extends Omit<ComponentProps<"a">, "id" | "href" | "target" | "rel"> {
  tipo: "ordenes" | "remitos" | "presupuestos"
  id: number
}

/**
 * Enlace a la hoja para imprimir, en una pestaña nueva.
 *
 * Es un `<a>` de verdad y no un botón con `window.open`: los bloqueadores de
 * ventanas emergentes frenan `window.open` sin avisar y el botón parecía roto
 * («no le abre la orden»). Un enlace lo tocó la persona, y lo dejan pasar.
 *
 * `rel="opener"` a propósito (la hoja es nuestra): así el «Cerrar» de la hoja
 * puede seguir cerrando la pestaña, igual que cuando la abría `window.open`.
 *
 * No es `<Link>`: en una tabla, Next saldría a precargar la hoja de cada fila.
 */
export function EnlaceHoja({ tipo, id, ...props }: Props) {
  return <a {...props} href={`/print/${tipo}/${id}`} target="_blank" rel="opener" />
}
