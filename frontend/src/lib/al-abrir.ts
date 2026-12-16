"use client"

/**
 * «Al llegar, abrí tal cosa»: la búsqueda de la barra pide, por ejemplo, el
 * formulario de presupuesto nuevo, y la página de Presupuestos lo abre.
 *
 * POR QUÉ ASÍ: un evento suelto se pierde si la página destino todavía no está
 * montada (se mandaba a los 250 ms y nadie lo escuchaba: el botón sólo
 * navegaba). Ahora el pedido queda anotado en sessionStorage y la página lo
 * levanta al montarse; si ya estabas ahí, el evento lo abre en el acto.
 */

import { useEffect, useRef } from "react"

const PREFIJO = "eti:al-abrir:"

export function pedirAlAbrir(clave: string) {
  try {
    sessionStorage.setItem(PREFIJO + clave, "1")
  } catch {
    /* sin sessionStorage: queda sólo el evento */
  }
  window.dispatchEvent(new CustomEvent(PREFIJO + clave))
}

export function useAlAbrir(clave: string, abrir: () => void) {
  const abrirRef = useRef(abrir)
  useEffect(() => {
    abrirRef.current = abrir
  })

  useEffect(() => {
    const atender = () => {
      try {
        sessionStorage.removeItem(PREFIJO + clave)
      } catch {
        /* nada que limpiar */
      }
      abrirRef.current()
    }
    let pendiente = false
    try {
      pendiente = sessionStorage.getItem(PREFIJO + clave) !== null
    } catch {
      /* sin sessionStorage */
    }
    if (pendiente) atender()
    window.addEventListener(PREFIJO + clave, atender)
    return () => window.removeEventListener(PREFIJO + clave, atender)
  }, [clave])
}
