/**
 * Lo que se revisa y se muestra ANTES de guardar algo.
 *
 * Todo acá es cuenta pura (sin red ni sesión): entra lo que pidió Claude y sale
 * o un error que Claude puede corregir, o los renglones que lee la persona.
 */

import { obligatoriosDe, type Accion, type Campo } from "./acciones"
import type { FilaTarjeta } from "./tipos"

export type Datos = Record<string, unknown>

const vacio = (v: unknown) => v === null || v === undefined || v === ""

// ── Revisar lo que mandó Claude ──────────────────────────────────────────────

function esFecha(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

function revisarValor(nombre: string, campo: Campo, v: unknown): string | null {
  switch (campo.type) {
    case "integer":
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) return `${nombre} tiene que ser un número`
      if (campo.type === "integer" && !Number.isInteger(v)) return `${nombre} tiene que ser un número entero`
      if (v < 0) return `${nombre} no puede ser negativo`
      return null
    case "boolean":
      return typeof v === "boolean" ? null : `${nombre} tiene que ser true o false`
    case "array": {
      if (!Array.isArray(v)) return `${nombre} tiene que ser una lista`
      for (const [i, x] of v.entries()) {
        const mal = campo.items && revisarValor(`${nombre}[${i}]`, campo.items, x)
        if (mal) return mal
      }
      return null
    }
    case "object":
      if (typeof v !== "object" || v === null || Array.isArray(v)) return `${nombre} tiene que ser un objeto`
      return revisarObjeto(campo.properties ?? {}, campo.required ?? [], v as Datos, `${nombre}.`)
    default:
      if (typeof v !== "string") return `${nombre} tiene que ser texto`
      if (v === "") return null // vaciar un dato
      if (campo.enum && !campo.enum.includes(v)) return `${nombre} tiene que ser uno de: ${campo.enum.join(", ")}`
      if (campo.format === "date" && !esFecha(v)) return `${nombre} tiene que ser una fecha AAAA-MM-DD`
      return null
  }
}

function revisarObjeto(campos: Record<string, Campo>, obligatorios: readonly string[], datos: Datos, prefijo = ""): string | null {
  for (const k of Object.keys(datos)) {
    if (!Object.hasOwn(campos, k)) return `No existe el dato «${prefijo}${k}». Los que hay: ${Object.keys(campos).join(", ") || "ninguno"}`
  }
  for (const k of obligatorios) if (vacio(datos[k])) return `Falta «${prefijo}${k}»`
  for (const [k, v] of Object.entries(datos)) {
    const mal = revisarValor(prefijo + k, campos[k], v)
    if (mal) return mal
    if ((k === "id" || k.endsWith("_id")) && typeof v === "number" && v < 1) return `«${prefijo}${k}» no es un id válido`
  }
  return null
}

/** `null` si está bien; si no, qué corregir (lo lee Claude). */
export function revisar(accion: Accion, datos: unknown): string | null {
  if (typeof datos !== "object" || datos === null || Array.isArray(datos)) return "Los datos llegaron mal. Mandalos de nuevo."
  return revisarObjeto(accion.campos ?? {}, obligatoriosDe(accion), datos as Datos)
}

// ── Cómo se nombra cada dato en pantalla ─────────────────────────────────────

const ETIQUETAS: Record<string, string> = {
  marca: "Marca", id_cliente: "N° de cliente", razon_social: "Razón social", cuit: "CUIT", rubro: "Rubro",
  provincia: "Provincia", localidad: "Localidad", domicilio: "Domicilio", pais: "País", telefono: "Teléfono",
  transporte: "Transporte", transporte_domicilio: "Domicilio del transporte", transporte_localidad: "Localidad del transporte",
  observaciones: "Observaciones", nombre: "Nombre", envase: "Envase", envase_codificado: "Código de envase",
  ubicacion: "Ubicación del envase", volumen_cantidad: "Volumen", volumen_unidad: "Unidad del volumen", lamina: "Lámina",
  muestra: "Muestra", alto: "Alto", cilindro: "Cilindro", cierre: "Cierre", maquina_impresora_id: "Impresora",
  cliente_id: "Cliente", cliente_producto_id: "Presentación", cantidad: "Cantidad", estado: "Estado", fecha: "Fecha",
  fecha_comprometida: "Plazo prometido", fecha_entrega: "Fecha de entrega", impresion_maquina: "Impresora",
  impresion_colores: "Colores", impresion_cilindro: "Cilindro", impresion_frente: "Frente", impresion_retroverso: "Retroverso",
  impresion_observaciones: "Observaciones de impresión", extrusion_espesor: "Micronaje", extrusion_color: "Color del film",
  extrusion_trat: "Tratamiento", extrusion_ancho: "Ancho del film", extrusion_cant_bob: "Cantidad de bobinas",
  extrusion_formulacion: "Lámina", extrusion_maquina: "Extrusora", extrusion_observaciones: "Observaciones de extrusión",
  troquelado_alto: "Alto de la etiqueta", troquelado_ancho: "Ancho de la etiqueta", troquelado_cierre: "Cierre",
  troquelado_envase: "Envase", troquelado_maquina: "Troqueladora", troquelado_observaciones: "Observaciones de troquelado",
  control_calidad: "Control de calidad", total_final: "Importe total", etapa: "Paso", maquina_id: "Máquina",
  bobinas: "Bobinas", colores: "Colores", cantidad_producida: "Se hicieron", diferencia_constancia: "Por qué no son las pedidas",
  operario: "Operario", notas: "Notas", motivo: "Motivo", lote: "Lote", resultado: "Resultado", plantilla_id: "Lista de control",
  prospecto_nombre: "A nombre de", validez_dias: "Validez", moneda: "Moneda", condiciones_pago: "Condiciones de pago",
  descuento_porcentaje: "Descuento", iva_porcentaje: "IVA", numero: "Número", tipo: "Tipo", orden_trabajo_id: "Orden",
  fecha_vencimiento: "Vencimiento", fecha_cobro: "Fecha de cobro", subtotal: "Importe sin IVA", importe: "Importe",
  medio: "Medio de pago", factura_id: "Factura", cheque_numero: "N° de cheque", cheque_banco: "Banco",
  cheque_fecha_pago: "Se cobra el", cheque_estado: "Estado del cheque", domicilio_entrega: "Domicilio de entrega",
  codigo: "Código", categoria: "Categoría", unidad: "Unidad", stock_minimo: "Stock mínimo", stock_actual: "Cantidad actual",
  activa: "Activa", ficha_colores: "Colores en la hoja", ficha_tipo: "Tipo de hoja", valor: "Valor",
}

const VALORES: Record<string, string> = {
  borrador: "Borrador", pendiente: "Pendiente", en_proceso: "En proceso", completada: "Completada", cancelada: "Cancelada",
  extrusion: "Extrusión", impresion: "Impresión", troquelado: "Troquelado", finalizado: "Terminada", sin_arrancar: "Sin arrancar",
  cobrada: "Cobrada", anulada: "Anulada", anulado: "Anulado", despachado: "Despachado", entregado: "Entregado",
  enviado: "Enviado", aprobado: "Aprobado", rechazado: "Rechazado", vencido: "Vencido", observado: "Observado",
  en_cartera: "En cartera", depositado: "Depositado", acreditado: "Acreditado",
  efectivo: "Efectivo", transferencia: "Transferencia", cheque: "Cheque",
  materia_prima: "Materia prima", producto_terminado: "Producto terminado", insumo: "Insumo",
  ingreso: "Entrada", egreso: "Salida", ajuste: "Ajuste", film: "Film", autoadhesiva: "Autoadhesiva",
  ARS: "Pesos", USD: "Dólares",
}

const UNIDADES: Record<string, string> = {
  alto: " cm", troquelado_alto: " cm", cilindro: " mm", cierre: " mm", impresion_cilindro: " mm", troquelado_cierre: " mm",
  troquelado_ancho: " mm", extrusion_espesor: " µ", descuento_porcentaje: " %", iva_porcentaje: " %", validez_dias: " días",
}
const PLATA = new Set(["subtotal", "importe", "total_final", "precio_unitario"])
/** Números que son un nombre, no una cantidad: van sin punto de miles. */
const SIN_PUNTOS = new Set(["id_cliente", "numero"])

const numeroAr = (n: number, decimales = 4) => n.toLocaleString("es-AR", { maximumFractionDigits: decimales })
export const plata = (n: number) =>
  `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`

export function mostrar(clave: string, campo: Campo | undefined, v: unknown): string {
  if (vacio(v) || (Array.isArray(v) && v.length === 0)) return "vacío"
  if (typeof v === "boolean") return v ? "Sí" : "No"
  if (Array.isArray(v)) return v.map((x) => (typeof x === "object" ? renglon(x as Datos) : String(x))).join(" · ")
  if (campo?.format === "date") {
    const [a, m, d] = String(v).slice(0, 10).split("-")
    return d ? `${d}/${m}/${a}` : String(v)
  }
  if (campo?.type === "number" || campo?.type === "integer") {
    const n = Number(v)
    if (!Number.isFinite(n)) return String(v)
    if (PLATA.has(clave)) return plata(n)
    return (SIN_PUNTOS.has(clave) ? String(n) : numeroAr(n)) + (UNIDADES[clave] ?? "")
  }
  return campo?.enum ? (VALORES[String(v)] ?? String(v)) : String(v)
}

/** Un renglón de presupuesto, remito o control de calidad, en una línea. */
function renglon(r: Datos): string {
  if (!vacio(r.item_descripcion)) {
    const detalle = [r.valor, r.observacion].filter((x) => !vacio(x)).join(", ")
    return `${r.item_descripcion}: ${r.cumple ? "cumple" : "NO cumple"}${detalle ? ` (${detalle})` : ""}`
  }
  if (!vacio(r.kg_bob)) return `${numeroAr(Number(r.kg_bob))} kg`
  const cantidad = vacio(r.cantidad) ? "" : `${numeroAr(Number(r.cantidad))} ${r.unidad || "un"} de `
  const precio = vacio(r.precio_unitario) ? "" : ` a ${plata(Number(r.precio_unitario))} cada una`
  return `${cantidad}${r.descripcion ?? ""}${precio}${vacio(r.lote) ? "" : ` (lote ${r.lote})`}`
}

function igual(campo: Campo | undefined, a: unknown, b: unknown): boolean {
  if (vacio(a) && vacio(b)) return true
  if (vacio(a) || vacio(b)) return false
  if (campo?.format === "date") return String(a).slice(0, 10) === String(b).slice(0, 10)
  if (campo?.type === "number" || campo?.type === "integer") return Number(a) === Number(b)
  if (campo?.items?.type === "object") return mostrar("", campo, a) === mostrar("", campo, b)
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
  return typeof a === "string" ? a.trim() === String(b).trim() : a === b
}

// ── Los renglones de la tarjeta ──────────────────────────────────────────────

export type Contexto = {
  /** El registro como está hoy: con esto se muestra antes → después. */
  antes?: Datos
  /** El nombre de cada id: `{ cliente_id: "Aurora" }`. Un número suelto no le dice nada a nadie. */
  nombres?: Record<string, string>
  /** Cómo se llama hoy lo que un cambio de id reemplaza. */
  nombresAntes?: Record<string, string>
  /** Otro nombre para un dato, cuando la pantalla lo llama distinto. */
  etiquetas?: Record<string, string>
  /** Mostrar también lo que queda vacío: la persona pidió borrarlo. */
  conVacios?: boolean
  /** Datos que completó el sistema. */
  automaticos?: ReadonlySet<string>
}

/**
 * Los renglones que ve la persona. En un cambio, sólo lo que cambia de verdad:
 * si no queda ninguno, no hay nada para confirmar.
 */
export function filas(accion: Accion, cuerpo: Datos, ctx: Contexto = {}): FilaTarjeta[] {
  const campos = accion.campos ?? {}
  // Primero lo que dijo la persona, en el orden de la ficha; después lo automático.
  const orden = Object.keys(campos).filter((k) => k in cuerpo)
  const auto = (k: string) => ctx.automaticos?.has(k) ?? false
  const salida: FilaTarjeta[] = []
  for (const k of [...orden.filter((k) => !auto(k)), ...orden.filter(auto)]) {
    const campo = campos[k]
    if (ctx.antes && igual(campo, ctx.antes[k], cuerpo[k])) continue
    if (!ctx.antes && !ctx.conVacios && (vacio(cuerpo[k]) || (Array.isArray(cuerpo[k]) && !(cuerpo[k] as unknown[]).length))) continue
    salida.push({
      etiqueta: campo.items?.type === "object" ? "Renglones" : (ctx.etiquetas?.[k] ?? ETIQUETAS[k] ?? k),
      ...(ctx.antes && { antes: ctx.nombresAntes?.[k] ?? mostrar(k, campo, ctx.antes[k]) }),
      despues: ctx.nombres?.[k] ?? mostrar(k, campo, cuerpo[k]),
      ...(auto(k) && { automatica: true }),
    })
  }
  return salida
}

/** Cómo se llama un registro cualquiera del sistema. */
export function nombreDe(r: Datos | null | undefined): string {
  if (!r) return ""
  const propio = r.numero && typeof r.numero === "string" ? r.numero : (r.marca ?? r.nombre ?? r.razon_social ?? r.prospecto_nombre)
  const partes = [propio, r.cliente_nombre, vacio(r.importe) ? null : plata(Number(r.importe))]
  if (vacio(propio) && !vacio(r.total)) partes.push(plata(Number(r.total)))
  return [...new Set(partes.filter((x) => !vacio(x)).map(String))].join(" · ")
}

// ── Lo que se le contesta a Claude ───────────────────────────────────────────

const LIMITE = 14_000

/** Sin los vacíos: ocupan, se pagan y no dicen nada. */
export function sinVacios(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sinVacios)
  if (typeof v !== "object" || v === null) return v
  return Object.fromEntries(
    Object.entries(v).filter(([, x]) => !vacio(x) && !(Array.isArray(x) && x.length === 0)).map(([k, x]) => [k, sinVacios(x)]),
  )
}

/** Deja sólo los campos pedidos; `productos.id` entra en la lista `productos`. */
export function resumir(v: Datos, claves: readonly string[]): Datos {
  const salida: Datos = {}
  for (const clave of claves) {
    const [k, sub] = clave.split(".")
    if (!sub) { if (k in v) salida[k] = v[k]; continue }
    const lista = v[k]
    if (!Array.isArray(lista)) continue
    const destino = (salida[k] ??= lista.map(() => ({}))) as Datos[]
    lista.forEach((x: Datos, i) => { if (sub in x) destino[i][sub] = x[sub] })
  }
  return salida
}

/** El resultado de una consulta, listo para Claude y nunca más largo que el límite. */
export function paraClaude(resultado: unknown, resumen?: readonly string[]): string {
  let r = resultado
  const filasDe = (x: unknown) => (Array.isArray(x) ? x : (x as { data?: unknown })?.data)
  if (resumen && Array.isArray(filasDe(r))) {
    const cortas = (filasDe(r) as Datos[]).map((x) => resumir(x, resumen))
    r = Array.isArray(r) ? cortas : { ...(r as Datos), data: cortas }
  }
  r = sinVacios(r)
  let texto = JSON.stringify(r) ?? "null"
  if (texto.length <= LIMITE) return texto

  // Se saca de a renglones enteros, y se dice: un dato cortado al medio miente.
  const todas = filasDe(r)
  if (Array.isArray(todas)) {
    let n = todas.length
    while (n > 1 && texto.length > LIMITE) {
      n = Math.max(1, Math.min(n - 1, Math.floor((n * LIMITE) / texto.length)))
      const recorte = { ...(Array.isArray(r) ? {} : (r as Datos)), data: todas.slice(0, n), recortado: `Se muestran ${n} de ${todas.length} de esta página: filtrá más para ver el resto.` }
      texto = JSON.stringify(recorte)
    }
    if (texto.length <= LIMITE) return texto
  }
  return `${texto.slice(0, LIMITE)}… [recortado: el resto no entra]`
}
