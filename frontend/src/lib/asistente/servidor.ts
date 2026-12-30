/**
 * Lo que el asistente hace de verdad contra el backend. Sólo servidor.
 *
 * Todo viaja con la sesión de la persona, así que el backend aplica los mismos
 * permisos de siempre y la auditoría queda a su nombre.
 *
 * Un cambio tiene dos momentos y los dos pasan por `preparar`:
 *   1. Claude lo pide → se revisa, se buscan los nombres reales y se arma la
 *      tarjeta. No se guarda nada.
 *   2. La persona confirma → se prepara DE NUEVO y se compara con la tarjeta que
 *      vio. Si algo cambió en el medio, no se guarda.
 */

import type { SesionWeb } from "@/lib/api/sesion"
import { nombreDeProducto as nombreEnPantalla } from "@/lib/producto"
import { ACCIONES, buscarAccion, huecos, PANTALLAS, permitido, type Accion, type Permisos } from "./acciones"
import type { Cliente, EtapaEscaneable, OrdenTrabajo } from "@/lib/api/types"
import { fechaCorta } from "@/lib/fechas"
import { faltaAntesDe } from "@/lib/pasos-orden"
import { datosDelProducto, ordenDeArranque } from "./orden"
import { filas, nombreDe, paraClaude, plata, revisar, type Contexto, type Datos } from "./tarjetas"
import type { Enlace, EventoAsistente, Tarjeta } from "./tipos"

/** `api`: a qué sistema le habla. La demostración tiene el suyo. */
export type Sesion = { token: string; api: string; nombre: string; rol: string; permisos: Permisos }

/** Algo que Claude puede corregir o tiene que contar. Nunca llega crudo a la pantalla. */
export class ErrorParaClaude extends Error {}
/** El backend no contestó: en un cambio, no se sabe si quedó guardado. */
export class SinRespuesta extends Error {}

// ── El backend ───────────────────────────────────────────────────────────────

/** FastAPI manda el motivo como texto o como lista de campos mal. */
function motivo(cuerpo: unknown, status: number): string {
  const d = (cuerpo as { detail?: unknown } | null)?.detail
  if (typeof d === "string") return d
  if (Array.isArray(d)) return d.map((x) => `${(x.loc ?? []).slice(1).join(".")}: ${x.msg}`).join("; ")
  if (d) return JSON.stringify(d)
  return `El sistema contestó con un error (${status})`
}

async function pedir(s: Pick<Sesion, "token" | "api">, metodo: string, ruta: string, cuerpo?: Datos): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(`${s.api}${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${s.token}`, ...(cuerpo && { "Content-Type": "application/json" }) },
      ...(cuerpo && { body: JSON.stringify(cuerpo) }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new SinRespuesta("El sistema no contestó")
  }
  if (res.status >= 500) throw new SinRespuesta(`El sistema falló (${res.status})`)
  if (res.status === 403) throw new ErrorParaClaude("Tu usuario no tiene permiso para esto.")
  const json = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ErrorParaClaude(motivo(json, res.status))
  return json
}

const leer = (s: Sesion, ruta: string) => pedir(s, "GET", `/api${ruta}`) as Promise<Datos>

/** Quién está hablando. `null` = la sesión no vale. Lanza si el backend no contesta. */
export async function abrirSesion({ token, api }: SesionWeb): Promise<Sesion | null> {
  try {
    const [yo, rol] = (await Promise.all([
      pedir({ token, api }, "GET", "/auth/me"),
      pedir({ token, api }, "GET", "/api/roles/mias"),
    ])) as [Datos, Datos]
    return {
      token,
      api,
      nombre: String(yo.nombre || "").trim(),
      rol: String(rol.nombre || rol.clave || ""),
      permisos: {
        admin: rol.protegido === true || rol.clave === "admin",
        vistas: (rol.vistas as string[]) ?? [],
        acciones: (rol.acciones as string[]) ?? [],
      },
    }
  } catch (e) {
    if (e instanceof ErrorParaClaude) return null
    throw e
  }
}

export const accionesDe = (p: Permisos) => ACCIONES.filter((a) => permitido(a.requiere, p))
export const pantallasDe = (p: Permisos) => Object.entries(PANTALLAS).filter(([, x]) => permitido(x, p))

const rellenar = (ruta: string, datos: Datos) =>
  ruta.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String(datos[k])))

/** La fecha de hoy en Argentina: el servidor vive en otro huso. */
export const hoyAr = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" })

/** La acción que pidió Claude, si existe, está permitida y los datos cierran. */
export function accionPedida(s: Sesion, nombre: string, datos: unknown): Accion {
  const accion = buscarAccion(nombre)
  if (!accion || !permitido(accion.requiere, s.permisos)) {
    throw new ErrorParaClaude("Esa acción no existe o tu usuario no tiene permiso.")
  }
  const mal = revisar(accion, datos)
  if (mal) throw new ErrorParaClaude(mal)
  return accion
}

// ── Consultar ────────────────────────────────────────────────────────────────

export async function consultar(s: Sesion, accion: Accion, datos: Datos): Promise<string> {
  const enRuta = huecos(accion.ruta)
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(datos)) {
    if (!enRuta.includes(k) && v !== "" && v !== null && v !== undefined) q.set(k, String(v))
  }
  const cola = q.size ? `?${q}` : ""
  return paraClaude(await leer(s, rellenar(accion.ruta, datos) + cola), accion.resumen)
}

// ── Preparar un cambio ───────────────────────────────────────────────────────

/** Busca una fila en una lista del backend, recorriendo las páginas. */
async function enLista(s: Sesion, ruta: string, clave: string, valor: unknown): Promise<Datos> {
  for (let page = 1; page <= 20; page++) {
    const r = await leer(s, `${ruta}?per_page=100&page=${page}`)
    const lista = (Array.isArray(r) ? r : r.data) as Datos[]
    const hallada = lista.find((x) => x[clave] === valor)
    if (hallada) return hallada
    if (Array.isArray(r) || page >= Number(r.total_pages ?? 1)) break
  }
  throw new ErrorParaClaude("No encontré ese registro. Buscalo de nuevo para tener el id correcto.")
}

/** Con el mismo nombre que en los desplegables. */
const nombreDeProducto = (p: Datos) =>
  nombreEnPantalla(p.nombre as string | null, p as Parameters<typeof nombreEnPantalla>[1], "sin nombre")

const productosDe = (cliente: Datos) => (cliente.productos as Datos[] | undefined) ?? []

function productoDe(cliente: Datos, id: unknown): Datos {
  const p = productosDe(cliente).find((x) => x.id === id)
  if (p) return p
  const hay = productosDe(cliente).map((x) => `${x.id}: ${nombreDeProducto(x)}`).join("; ")
  throw new ErrorParaClaude(`Esa presentación no es de ${nombreDe(cliente)}. Las que tiene: ${hay || "ninguna"}`)
}

/** Cambia cada id por el nombre de lo que señala. Un id que no existe corta acá, no al guardar. */
async function ponerNombres(s: Sesion, cuerpo: Datos, cliente?: Datos): Promise<Record<string, string>> {
  const n: Record<string, string> = {}
  const tareas: Promise<void>[] = []
  const buscar = (k: string, f: (id: unknown) => Promise<string>) => {
    if (typeof cuerpo[k] === "number") tareas.push(f(cuerpo[k]).then((x) => { n[k] = x }))
  }
  const maquina = (id: unknown) => enLista(s, "/maquinas", "id", id).then(nombreDe)
  buscar("cliente_id", async (id) => nombreDe(cliente?.id === id ? cliente : await leer(s, `/clientes/${id}`)))
  buscar("orden_trabajo_id", async (id) => nombreDe(await leer(s, `/ordenes/${id}`)))
  buscar("factura_id", async (id) => {
    const f = await leer(s, `/facturas/${id}`)
    return [f.numero || "Sin número", f.cliente_nombre, plata(Number(f.total))].filter(Boolean).join(" · ")
  })
  buscar("maquina_id", maquina)
  buscar("maquina_impresora_id", maquina)
  buscar("plantilla_id", async (id) => nombreDe(await enLista(s, "/calidad/plantillas", "id", id)))
  buscar("cliente_producto_id", async (id) => {
    if (!cliente) throw new ErrorParaClaude("Para elegir una presentación hace falta el cliente.")
    return nombreDeProducto(productoDe(cliente, id))
  })
  // Los renglones también señalan órdenes y presentaciones: que existan.
  for (const r of Array.isArray(cuerpo.items) ? (cuerpo.items as Datos[]) : []) {
    if (typeof r.orden_trabajo_id === "number") tareas.push(leer(s, `/ordenes/${r.orden_trabajo_id}`).then(() => {}))
    if (typeof r.cliente_producto_id === "number") {
      if (!cliente) throw new ErrorParaClaude("Para elegir una presentación hace falta el cliente.")
      productoDe(cliente, r.cliente_producto_id)
    }
  }
  await Promise.all(tareas)
  return n
}

/** El nombre exacto de la impresora, como lo escribe el catálogo. */
async function impresora(s: Sesion, nombre: string): Promise<string> {
  const todas = ((await leer(s, "/maquinas")) as unknown as Datos[]).filter((m) => m.tipo === "impresion" && m.activa !== false)
  const hallada = todas.find((m) => String(m.nombre).trim().toLowerCase() === nombre.trim().toLowerCase())
  if (hallada) return String(hallada.nombre)
  throw new ErrorParaClaude(`No hay una impresora «${nombre}». Las que hay: ${todas.map((m) => m.nombre).join(", ")}. Preguntá cuál va.`)
}

/** Completa una orden nueva como lo hace el formulario. Devuelve qué puso el sistema. */
async function completarOrdenNueva(s: Sesion, datos: Datos, cliente: Datos): Promise<{ cuerpo: Datos; automaticos: Set<string> }> {
  const esBorrador = datos.estado === "borrador"
  const productos = productosDe(cliente)
  let productoId = datos.cliente_producto_id
  if (productoId == null && productos.length === 1) productoId = productos[0].id
  if (productoId == null && productos.length > 1 && !esBorrador) {
    const hay = productos.map((p) => `${p.id}: ${nombreDeProducto(p)}`).join("; ")
    throw new ErrorParaClaude(`${nombreDe(cliente)} tiene ${productos.length} presentaciones. Preguntá cuál es. Las que hay: ${hay}`)
  }
  const delProducto = productoId == null ? {} : datosDelProducto(productoDe(cliente, productoId))
  const cuerpo: Datos = {
    ...ordenDeArranque(hoyAr()),
    ...delProducto,
    ...(productoId != null && { cliente_producto_id: productoId }),
    ...datos,
  }
  if (cuerpo.impresion_maquina) cuerpo.impresion_maquina = await impresora(s, String(cuerpo.impresion_maquina))
  else if (!esBorrador) {
    throw new ErrorParaClaude("Falta la impresora: esta presentación no la tiene cargada. Mirá maquinas_listar y preguntá en cuál se hace.")
  }
  return { cuerpo, automaticos: new Set(Object.keys(cuerpo).filter((k) => !(k in datos) && k !== "cliente_producto_id" && k !== "impresion_maquina")) }
}

/**
 * Lo que pide el servidor para registrar un paso, revisado antes de mostrar la
 * tarjeta: que falte algo se pregunta en el chat, no se descubre al confirmar.
 * Devuelve quién y cuándo, si ese paso ya estaba registrado.
 */
async function revisarPaso(s: Sesion, cuerpo: Datos, orden: Datos): Promise<string | null> {
  const paso = cuerpo.etapa as EtapaEscaneable
  const falta = faltaAntesDe(orden as unknown as OrdenTrabajo, paso)
  if (falta.length) throw new ErrorParaClaude(`Antes hay que registrar: ${falta.join(", ")}. No se puede saltear.`)
  if (paso === "finalizado") {
    if (orden.cantidad && cuerpo.cantidad_producida == null) {
      throw new ErrorParaClaude(`Falta cuántas etiquetas se hicieron (se pidieron ${orden.cantidad}). Preguntalo.`)
    }
    if (orden.cantidad && cuerpo.cantidad_producida !== orden.cantidad && !cuerpo.diferencia_constancia) {
      throw new ErrorParaClaude(`Se pidieron ${orden.cantidad} y se hicieron ${cuerpo.cantidad_producida}: preguntá por qué.`)
    }
    return null
  }
  if (cuerpo.maquina_id == null) {
    const hay = ((await leer(s, "/maquinas")) as unknown as Datos[]).filter((m) => m.tipo === paso && m.activa !== false)
    if (hay.length) {
      throw new ErrorParaClaude(`Falta la máquina. Preguntá en cuál: ${hay.map((m) => `${m.id}: ${m.nombre}`).join("; ")}`)
    }
  }
  if (!orden[`fecha_${paso}`]) return null
  return [orden[`operador_${paso}`], orden[`${paso}_maquina`], fechaCorta(String(orden[`fecha_${paso}`]))].filter(Boolean).join(" · ")
}

/** Lo que el sistema borra junto con un cliente. Quien confirma tiene que verlo con números. */
async function arrastra(s: Sesion, cliente: Datos): Promise<string> {
  const cuantos = async (ruta: string, uno: string, varios: string) => {
    try {
      const n = Number((await leer(s, `${ruta}?cliente_id=${cliente.id}&per_page=1`)).total)
      return n ? `${n} ${n === 1 ? uno : varios}` : null
    } catch (e) {
      // Sin permiso para contarlos, se avisa igual: se borran lo mismo.
      if (e instanceof ErrorParaClaude) return `sus ${varios}`
      throw e
    }
  }
  const n = productosDe(cliente).length
  const partes = await Promise.all([
    cuantos("/ordenes", "orden de trabajo", "órdenes de trabajo"),
    cuantos("/remitos", "remito", "remitos"),
    cuantos("/cobranzas", "cobro", "cobros"),
  ])
  return [...partes, n ? `${n} ${n === 1 ? "presentación" : "presentaciones"}` : null].filter(Boolean).join(" · ")
}

export type Preparado = { tarjeta: Omit<Tarjeta, "id">; ruta: string; cuerpo?: Datos }

export async function preparar(s: Sesion, accion: Accion, datos: Datos): Promise<Preparado> {
  const enRuta = huecos(accion.ruta)
  let cuerpo: Datos = Object.fromEntries(Object.entries(datos).filter(([k]) => !enRuta.includes(k)))

  // El registro que se toca, como está hoy.
  let registro: Datos | undefined
  if (accion.registro) {
    if ("ruta" in accion.registro) registro = await leer(s, rellenar(accion.registro.ruta, datos))
    else {
      const campo = accion.registro.clave ?? "id"
      registro = await enLista(s, accion.registro.lista, campo === "clave" ? "clave" : "id", datos[campo])
    }
  }
  const producto = enRuta.includes("producto_id") ? productoDe(registro!, datos.producto_id) : undefined

  // El cliente que hace falta para nombrar (y completar) presentaciones.
  const clienteId = cuerpo.cliente_id ?? (cuerpo.cliente_producto_id != null || Array.isArray(cuerpo.items) ? registro?.cliente_id : undefined)
  const cliente = typeof clienteId === "number" ? await leer(s, `/clientes/${clienteId}`) : undefined

  let automaticos: Set<string> | undefined
  if (accion.nombre === "ordenes_crear") {
    ;({ cuerpo, automaticos } = await completarOrdenNueva(s, cuerpo, cliente!))
  } else if (accion.nombre === "ordenes_modificar") {
    // Otra presentación trae otro cilindro, otro alto y otra impresora: van juntos.
    if (cuerpo.cliente_producto_id != null && cuerpo.cliente_producto_id !== registro!.cliente_producto_id) {
      cuerpo = { ...datosDelProducto(productoDe(cliente!, cuerpo.cliente_producto_id)), ...cuerpo }
    }
    if (cuerpo.impresion_maquina) cuerpo.impresion_maquina = await impresora(s, String(cuerpo.impresion_maquina))
  }
  const yaRegistrada = accion.nombre === "ordenes_registrar_paso" ? await revisarPaso(s, cuerpo, registro!) : null

  const nombres = await ponerNombres(s, cuerpo, cliente)
  const ctx: Contexto = { nombres, automaticos }
  const esEdicion = accion.metodo === "PUT"
  if (esEdicion) {
    const antes = producto ?? registro!
    ctx.antes = antes
    ctx.nombresAntes = {
      ...("cliente_nombre" in antes && { cliente_id: String(antes.cliente_nombre ?? "vacío") }),
      ...("producto_nombre" in antes && { cliente_producto_id: String(antes.producto_nombre ?? "vacío") }),
      ...("orden_numero" in antes && { orden_trabajo_id: String(antes.orden_numero ?? "vacío") }),
      ...("maquina_impresora_nombre" in antes && { maquina_impresora_id: String(antes.maquina_impresora_nombre ?? "vacío") }),
      ...(antes.factura_id != null && { factura_id: `Factura ${antes.factura_numero || "sin número"}` }),
    }
  }

  const renglones = accion.clase === "borrado" ? [] : filas(accion, cuerpo, ctx)
  if (esEdicion && renglones.length === 0) {
    throw new ErrorParaClaude("No hay nada para cambiar: ya está así, o no mandaste ningún dato.")
  }

  if (yaRegistrada) {
    // La tarjeta ES la confirmación que pide el servidor para pisar un registro.
    renglones.push({ etiqueta: "Reemplaza lo registrado", despues: yaRegistrada })
    cuerpo.confirmar = true
  }

  if (accion.nombre === "clientes_borrar") {
    const junto = await arrastra(s, registro!)
    if (junto) renglones.push({ etiqueta: "También se borran", despues: junto })
  }

  // La plata se mira con IVA: es el número que figura en la factura de papel.
  if (accion.nombre === "facturas_crear") {
    const total = Number(cuerpo.subtotal) * (1 + Number(cuerpo.iva_porcentaje ?? 21) / 100)
    renglones.push({ etiqueta: "Total con IVA", despues: plata(total) })
  }
  if (accion.nombre === "stock_mover") {
    const hay = Number(registro!.stock_actual), n = Number(cuerpo.cantidad)
    const queda = cuerpo.tipo === "ajuste" ? n : cuerpo.tipo === "ingreso" ? hay + n : hay - n
    if (queda < 0) throw new ErrorParaClaude(`No alcanza: hay ${hay} ${registro!.unidad ?? ""} de ${registro!.nombre}.`)
    const con = (x: number) => `${x.toLocaleString("es-AR", { maximumFractionDigits: 4 })} ${registro!.unidad ?? ""}`.trim()
    renglones.push({ etiqueta: "En stock", antes: con(hay), despues: con(queda) })
  }

  const destino = [registro && nombreDe(registro), producto && nombreDeProducto(producto)].filter(Boolean).join(" · ")
  if (accion.repite) cuerpo[accion.repite] = datos[accion.repite]
  const lleva = accion.metodo !== "DELETE" && (Object.keys(cuerpo).length > 0 || esEdicion)
  return {
    tarjeta: {
      clase: accion.clase === "borrado" ? "borrado" : "cambio",
      titulo: accion.titulo,
      ...(destino && { destino }),
      filas: renglones,
      ...(accion.aviso && { aviso: accion.aviso }),
      boton: accion.boton ?? "Confirmar",
    },
    ruta: `/api${rellenar(accion.ruta, datos)}`,
    ...(lleva && { cuerpo }),
  }
}

// ── Llenar los casilleros de la orden que está en pantalla ───────────────────

const igualado = (t: unknown) =>
  String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim()

/** El envase como está en el catálogo: el casillero es una lista, no texto libre. */
async function envase(s: Sesion, dicho: string): Promise<string> {
  const todos = ((await leer(s, "/dashboard/filtros")).envases as string[] | undefined) ?? []
  const hallado = todos.find((e) => igualado(e) === igualado(dicho))
  if (hallado) return hallado
  const palabras = igualado(dicho).split(" ")
  const parecidos = todos.filter((e) => palabras.some((p) => p.length > 2 && igualado(e).includes(p))).slice(0, 15)
  throw new ErrorParaClaude(`No hay un envase «${dicho}» en la lista. ${parecidos.length ? `Parecidos: ${parecidos.join(", ")}. ` : ""}Preguntá cuál va.`)
}

/** Lo que el formulario suelta al cambiar de cliente (`handleSelectCliente`). */
const DEL_CLIENTE_ANTERIOR = { cliente_producto_id: undefined, impresion_cilindro: undefined, troquelado_alto: undefined, troquelado_envase: undefined }

/** Los casilleros de una orden ya guardada, como los va a mostrar la pantalla de edición. */
export async function casillerosDe(s: Sesion, id: unknown): Promise<Datos> {
  const o = await leer(s, `/ordenes/${id}`)
  const campos = Object.keys(buscarAccion("ordenes_rellenar")!.campos!)
  return { orden_id: o.id, ...Object.fromEntries(campos.filter((k) => o[k] != null && o[k] !== "").map((k) => [k, o[k]])) }
}

export type OrdenLlena = {
  evento: Extract<EventoAsistente, { tipo: "rellenar" }>
  /** Cómo quedan los casilleros, para el próximo pedido. */
  queda: Datos
  /** Qué falta para poder guardarla. */
  faltan: string[]
}

/** `antes`: los casilleros como están ahora. No guarda nada: sólo dice qué poner en cada uno. */
export async function rellenarOrden(s: Sesion, accion: Accion, pedido: Datos, antes: Datos): Promise<OrdenLlena> {
  const datos: Datos = { ...pedido }
  if (!datos.impresion_maquina) delete datos.impresion_maquina
  if (!Object.keys(datos).length) throw new ErrorParaClaude("No mandaste ningún dato para llenar.")

  const clienteId = datos.cliente_id ?? antes.cliente_id
  if (datos.cliente_producto_id != null && clienteId == null) throw new ErrorParaClaude("Para elegir la presentación hace falta el cliente.")
  const [cliente] = await Promise.all([
    typeof clienteId === "number" ? leer(s, `/clientes/${clienteId}`) : undefined,
    datos.impresion_maquina && impresora(s, String(datos.impresion_maquina)).then((x) => { datos.impresion_maquina = x }),
    datos.troquelado_envase && envase(s, String(datos.troquelado_envase)).then((x) => { datos.troquelado_envase = x }),
  ])
  const productos = cliente ? productosDe(cliente) : []
  const otroCliente = datos.cliente_id != null && datos.cliente_id !== antes.cliente_id
  if (otroCliente && datos.cliente_producto_id == null && productos.length === 1) datos.cliente_producto_id = productos[0].id
  const producto = datos.cliente_producto_id != null ? productoDe(cliente!, datos.cliente_producto_id) : undefined
  const otroProducto = !!producto && (otroCliente || producto.id !== antes.cliente_producto_id)

  const cambios: Datos = { ...(otroProducto && datosDelProducto(producto)), ...datos }
  const queda: Datos = { ...antes, ...(otroCliente && DEL_CLIENTE_ANTERIOR), ...cambios }
  const falta = (k: string) => queda[k] == null || queda[k] === "" || queda[k] === 0
  const faltan = [
    falta("cliente_id") && "el cliente",
    !falta("cliente_id") && falta("cliente_producto_id") && productos.length > 1 &&
      `la presentación (tiene ${productos.map((p) => `${p.id}: ${nombreDeProducto(p)}`).join("; ")})`,
    falta("cantidad") && "la cantidad",
    falta("impresion_maquina") && queda.estado !== "borrador" && antes.orden_id == null && "la impresora",
  ].filter((x): x is string => !!x)

  return {
    evento: {
      tipo: "rellenar",
      llenar: {
        datos,
        ...((otroCliente || otroProducto) && { cliente: cliente as unknown as Cliente }),
        claves: Object.keys(cambios),
      },
      filas: filas(accion, cambios, {
        nombres: {
          ...(cliente && { cliente_id: nombreDe(cliente) }),
          ...(producto && { cliente_producto_id: nombreDeProducto(producto) }),
        },
        etiquetas: { cliente_id: "Marca", cliente_producto_id: "Producto", cantidad: "Cantidad de etiquetas", fecha_comprometida: "Fecha comprometida" },
        automaticos: new Set(Object.keys(cambios).filter((k) => !(k in pedido) && k !== "cliente_producto_id")),
        conVacios: true,
      }),
      completa: faltan.length === 0,
    },
    queda,
    faltan,
  }
}

// ── Guardar lo confirmado ────────────────────────────────────────────────────

export type Hecho = { ok: boolean | null; pantalla: string; claude: string; enlace?: Enlace }

const mismaTarjeta = (a: Omit<Tarjeta, "id">, b: Tarjeta | undefined) =>
  !!b && a.titulo === b.titulo && a.destino === b.destino && JSON.stringify(a.filas) === JSON.stringify(b.filas)

export async function guardar(s: Sesion, nombre: string, datos: unknown, vista: Tarjeta | undefined): Promise<Hecho> {
  let listo: Preparado
  let accion: Accion
  try {
    accion = accionPedida(s, nombre, datos)
    if (accion.clase === "lectura" || accion.clase === "pantalla") throw new ErrorParaClaude("Eso no es un cambio.")
    listo = await preparar(s, accion, datos as Datos)
  } catch (e) {
    const porque = e instanceof ErrorParaClaude ? e.message : "El sistema no contesta en este momento."
    return { ok: false, pantalla: `No se guardó: ${porque}`, claude: `NO se guardó. ${porque}` }
  }
  if (!mismaTarjeta(listo.tarjeta, vista)) {
    return {
      ok: false,
      pantalla: "No se guardó: los datos cambiaron mientras tanto.",
      claude: "NO se guardó: los datos del sistema cambiaron desde que se mostró la tarjeta. Volvé a pedir la acción para mostrar una tarjeta nueva.",
    }
  }

  const { tarjeta } = listo
  let r: Datos | null
  try {
    r = (await pedir(s, accion.metodo, listo.ruta, listo.cuerpo)) as Datos | null
  } catch (e) {
    if (e instanceof ErrorParaClaude) return { ok: false, pantalla: `No se guardó: ${e.message}`, claude: `NO se guardó. ${e.message}` }
    return {
      ok: null,
      pantalla: "No sabemos si se guardó: el sistema no contestó. Fijate antes de repetirlo.",
      claude: "NO SE SABE si se guardó: el sistema no contestó. No lo repitas. Buscá primero si el cambio está hecho y contalo.",
    }
  }

  const creado = (r?.nueva as Datos | undefined) ?? r
  const nuevo = accion.pantalla?.nuevo ?? false
  const id = { ...datos as Datos, ...(nuevo && { id: creado?.id }) }
  const como = nuevo || !tarjeta.destino ? nombreDe(creado) || tarjeta.destino : tarjeta.destino
  return {
    ok: true,
    pantalla: [tarjeta.titulo, como].filter(Boolean).join(": "),
    claude: tarjeta.clase === "borrado" ? "Borrado." : `Guardado. ${paraClaude(r).slice(0, 3000)}`,
    ...(accion.pantalla && { enlace: { ruta: rellenar(accion.pantalla.ruta, id), texto: accion.pantalla.texto } }),
  }
}

// ── Abrir una pantalla ───────────────────────────────────────────────────────

export function abrirPantalla(s: Sesion, datos: unknown): Enlace {
  const { pantalla, id } = (datos ?? {}) as { pantalla?: string; id?: unknown }
  const p = pantalla && Object.hasOwn(PANTALLAS, pantalla) ? PANTALLAS[pantalla] : undefined
  if (!p || !permitido(p, s.permisos)) throw new ErrorParaClaude("Esa pantalla no existe o tu usuario no tiene permiso.")
  if (p.ruta.includes("{id}") && !(Number.isInteger(id) && Number(id) > 0)) throw new ErrorParaClaude("Para esa pantalla hace falta el id.")
  return { ruta: rellenar(p.ruta, { id }), texto: p.nombre, ...(p.hoja && { nuevaPestana: true }) }
}
