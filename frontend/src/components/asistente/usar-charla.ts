"use client"

/**
 * La charla con el asistente: qué se dijo, qué está esperando respuesta y cómo
 * se habla con el servidor.
 *
 * Hay dos historias en paralelo. `renglones` es lo que ve la persona.
 * `historial` es lo que necesita Claude, y sólo se le AGREGA: tocarle algo del
 * medio le hace perder el hilo.
 */

import { useCallback, useRef, useState } from "react"
import type { Enlace, EventoAsistente, FilaTarjeta, MensajeApi, PedidoAsistente, Tarjeta } from "@/lib/asistente/tipos"
import { llenarOrden, ordenEnPantalla } from "@/lib/orden-en-pantalla"
import { loQueSePierde } from "@/lib/sin-guardar"

export type Hecho = { ok: boolean | null; texto: string; enlace?: Enlace }

export type Renglon =
  | { id: number; de: "persona"; texto: string }
  | { id: number; de: "asistente"; texto: string }
  | { id: number; de: "tarjetas"; tarjetas: Tarjeta[]; estado: "espera" | "guardando" | "cancelada" | "lista"; hechos: Record<string, Hecho> }
  /** `aviso`: qué se pierde si se toca. */
  | { id: number; de: "enlace"; enlace: Enlace; aviso?: string }
  /** Casilleros que llenó en la orden que está en pantalla. */
  | { id: number; de: "llenado"; filas: FilaTarjeta[]; completa: boolean }
  | { id: number; de: "error"; texto: string; reintentar?: string }

type Pendiente = { renglon: number; tarjetas: Tarjeta[]; resultados: unknown[]; confirma?: boolean | null }

const SE_CORTO = "Se cortó la conexión. Probá de nuevo."
const NO_SE_SABE = "Se cortó la conexión y no sabemos si se guardó. Fijate antes de repetirlo."

const limpio = (t: string) =>
  t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim()

const SI = /^(si|dale|confirmo|confirma|confirmar|ok|okey|listo|perfecto|correcto|esta bien|guardalo|guarda|hacelo|de una)( (si|dale|confirmo|confirmar|gracias|guardalo|hacelo|esta bien|por favor|perfecto|correcto))*$/
const NO = /^(no|cancela|cancelar|cancelalo|no gracias|dejalo|no no|para)$/

/** ¿Contestó que sí o que no a la tarjeta? Cualquier otra cosa es un pedido nuevo. */
export const leerRespuesta = (texto: string): boolean | null =>
  SI.test(limpio(texto)) ? true : NO.test(limpio(texto)) ? false : null

interface Opciones {
  pantalla: string
  /** Se guardó algo: lo que está abajo puede haber quedado viejo. */
  alGuardar: () => void
  /** Abre una pantalla. Si hay algo a medio cargar no se mueve y devuelve qué se perdería. */
  irA: (ruta: string) => string | null
  /** Terminó de contestar: para leerlo en voz alta. */
  alContestar: (texto: string) => void
}

export function useCharla({ pantalla, alGuardar, irA, alContestar }: Opciones) {
  const [renglones, setRenglones] = useState<Renglon[]>([])
  const [paso, setPaso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const historial = useRef<MensajeApi[]>([])
  const pendiente = useRef<Pendiente | null>(null)
  const corte = useRef<AbortController | null>(null)
  const numero = useRef(0)

  type SinId = Renglon extends infer R ? (R extends Renglon ? Omit<R, "id"> : never) : never
  const agregar = useCallback((r: SinId) => {
    const id = ++numero.current
    setRenglones((x) => [...x, { ...r, id } as Renglon])
    return id
  }, [])
  const enTarjetas = useCallback((id: number, f: (r: Extract<Renglon, { de: "tarjetas" }>) => Partial<Extract<Renglon, { de: "tarjetas" }>>) => {
    setRenglones((x) => x.map((r) => (r.id === id && r.de === "tarjetas" ? { ...r, ...f(r) } : r)))
  }, [])

  const mandar = useCallback(async (mensaje?: string, confirma?: boolean, hablado = false) => {
    if (corte.current) return
    const p = pendiente.current
    if (p && p.confirma === undefined) p.confirma = confirma ?? false
    const guarda = p?.confirma === true
    const ac = new AbortController()
    corte.current = ac
    setPaso(guarda ? "Guardando" : "Pensando")
    setGuardando(guarda)
    if (p) enTarjetas(p.renglon, () => ({ estado: guarda ? "guardando" : p.confirma === null ? "lista" : "cancelada" }))

    const dichos: string[] = []
    const hechos = new Set<string>()
    let termino = false
    let guardo = false

    const atender = (e: EventoAsistente) => {
      switch (e.tipo) {
        case "paso": setPaso(e.texto); break
        case "historial":
          historial.current = [...historial.current, ...e.mensajes]
          // La respuesta a las tarjetas ya quedó anotada en la charla.
          if (p && pendiente.current === p) pendiente.current = null
          break
        case "texto": dichos.push(e.texto); agregar({ de: "asistente", texto: e.texto }); break
        case "confirmar": {
          const renglon = agregar({ de: "tarjetas", tarjetas: e.tarjetas, estado: "espera", hechos: {} })
          pendiente.current = { renglon, tarjetas: e.tarjetas, resultados: e.resultados }
          dichos.push(e.tarjetas.some((t) => t.clase === "borrado")
            ? "Fijate los datos. Para borrar, tocá el botón rojo."
            : "Fijate los datos. Si está bien, tocá el botón.")
          break
        }
        case "hecho":
          hechos.add(e.id)
          if (e.ok !== false) guardo = true
          if (p) enTarjetas(p.renglon, (r) => ({ estado: "lista", hechos: { ...r.hechos, [e.id]: { ok: e.ok, texto: e.texto, enlace: e.enlace } } }))
          break
        case "ir": {
          const aviso = irA(e.enlace.ruta)
          if (aviso) agregar({ de: "enlace", enlace: { ruta: e.enlace.ruta, texto: `Salir y abrir ${e.enlace.texto}` }, aviso: `${aviso} Si salís, se pierde lo que cargaste.` })
          break
        }
        case "enlace": agregar({ de: "enlace", enlace: e.enlace }); break
        case "rellenar":
          llenarOrden(e.llenar)
          agregar({ de: "llenado", filas: e.filas, completa: e.completa })
          break
        case "error": agregar({ de: "error", texto: e.texto, reintentar: mensaje }); break
        case "fin": termino = true
      }
    }

    try {
      const pedido: PedidoAsistente = {
        historial: historial.current,
        ...(mensaje && { mensaje }),
        ...(hablado && { hablado }),
        pantalla,
        ...(loQueSePierde() && { sinGuardar: true }),
        ...(ordenEnPantalla() && { orden: ordenEnPantalla()!.leer() }),
        ...(p && { pendiente: { confirma: p.confirma ?? null, tarjetas: p.tarjetas, resultados: p.resultados } }),
      }
      const res = await fetch("/api/ai/asistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pedido),
        signal: ac.signal,
      })
      if (!res.ok || !res.body) {
        const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null
        if (!cuerpo?.error) throw new Error("corte")
        // Lo rechazó antes de empezar: no se guardó nada y la tarjeta sigue valiendo.
        termino = true
        if (p) {
          p.confirma = undefined
          enTarjetas(p.renglon, () => ({ estado: "espera" }))
        }
        agregar({ de: "error", texto: cuerpo.error, reintentar: mensaje })
        return
      }
      const lector = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let resto = ""
      for (;;) {
        const { done, value } = await lector.read()
        if (done) break
        const lineas = (resto + value).split("\n")
        resto = lineas.pop() ?? ""
        for (const l of lineas) if (l.trim()) atender(JSON.parse(l) as EventoAsistente)
      }
      if (!termino) throw new Error("corte")
    } catch {
      const faltan = guarda ? p!.tarjetas.filter((t) => !hechos.has(t.id)) : []
      if (faltan.length) {
        // Se confirmó y no volvió la respuesta: puede haberse guardado. No se repite solo.
        guardo = true
        if (pendiente.current === p) p!.confirma = null
        enTarjetas(p!.renglon, (r) => ({
          estado: "lista",
          hechos: { ...r.hechos, ...Object.fromEntries(faltan.map((t) => [t.id, { ok: null, texto: NO_SE_SABE }])) },
        }))
      } else if (!ac.signal.aborted) {
        agregar({ de: "error", texto: SE_CORTO, reintentar: mensaje })
      }
    } finally {
      if (corte.current === ac) {
        corte.current = null
        setPaso(null)
        setGuardando(false)
      }
      if (guardo) alGuardar()
      if (dichos.length && !ac.signal.aborted) alContestar(dichos.join("\n"))
    }
  }, [agregar, enTarjetas, pantalla, irA, alGuardar, alContestar])

  /**
   * `hablado`: vino por el micrófono. Un «dale» dicho al lado no puede guardar
   * nada, así que hablando sólo se cancela: para confirmar hay que tocar.
   */
  const decir = useCallback((texto: string, hablado = false) => {
    const t = texto.trim()
    if (!t || corte.current) return
    agregar({ de: "persona", texto: t })
    const p = pendiente.current
    if (p && p.confirma === undefined) {
      const r = leerRespuesta(t)
      const borra = p.tarjetas.some((x) => x.clase === "borrado")
      if (r === true && (borra || hablado)) {
        const aviso = borra ? "Para borrar hace falta que toques el botón rojo de la tarjeta." : "Para guardar, tocá el botón de la tarjeta."
        agregar({ de: "asistente", texto: aviso })
        alContestar(aviso)
        return
      }
      if (r !== null) { void mandar(undefined, r); return }
    }
    void mandar(t, undefined, hablado)
  }, [agregar, mandar, alContestar])

  const responder = useCallback((confirma: boolean) => {
    if (pendiente.current && pendiente.current.confirma === undefined) void mandar(undefined, confirma)
  }, [mandar])

  /** Repite algo que falló, sin volver a escribirlo en la charla. */
  const reintentar = useCallback((renglon: number, texto: string) => {
    if (corte.current) return
    setRenglones((x) => x.filter((r) => r.id !== renglon))
    void mandar(texto)
  }, [mandar])

  /** Frenar sirve mientras piensa; lo que ya se confirmó se deja terminar. */
  const frenar = useCallback(() => {
    corte.current?.abort()
  }, [])

  const nueva = useCallback(() => {
    corte.current?.abort()
    corte.current = null
    historial.current = []
    pendiente.current = null
    setRenglones([])
    setPaso(null)
    setGuardando(false)
  }, [])

  return { renglones, paso, ocupado: paso !== null, guardando, decir, responder, reintentar, frenar, nueva }
}
