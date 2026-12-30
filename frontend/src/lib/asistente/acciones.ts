/**
 * Todo lo que el asistente puede hacer, en una sola lista.
 *
 * Cada acción es un pedido al backend de siempre, con la sesión de la persona:
 * el asistente nunca puede más que quien lo usa. Las de `clase: "lectura"` se
 * hacen solas; las de `cambio` y `borrado` SIEMPRE pasan por una tarjeta que la
 * persona confirma (ver `servidor.ts`). Las de `pantalla` llenan casilleros a la
 * vista de la persona y no guardan nada.
 *
 * LO QUE NO ESTÁ, no está a propósito:
 *  - usuarios, contraseñas y roles: deciden quién entra y qué puede tocar, y una
 *    contraseña no se escribe en un chat;
 *  - borrar razones sociales y máquinas: la pantalla pregunta qué pasa con lo
 *    que cuelga de ellas (marcas, productos, órdenes);
 *  - fotos y PDF: hay que elegir un archivo.
 * Para todo eso existe `abrir_pantalla`.
 *
 * Los nombres empiezan por el módulo (`ordenes_…`): Claude busca por ahí las que
 * no tiene cargadas.
 */

export type Campo = {
  type: "string" | "integer" | "number" | "boolean" | "array" | "object"
  description?: string
  format?: "date"
  enum?: readonly string[]
  items?: Campo
  properties?: Record<string, Campo>
  required?: readonly string[]
}

export type Accion = {
  nombre: string
  clase: "lectura" | "cambio" | "borrado" | "pantalla"
  metodo: "GET" | "POST" | "PUT" | "DELETE"
  /** Ruta del backend. Lo que va entre llaves es un campo obligatorio más. Vacía en las de `pantalla`. */
  ruta: string
  /** Qué tiene que tener el rol. `admin` = sólo administradores. */
  requiere: { vista?: string; accion?: string; admin?: boolean }
  /** Título de la tarjeta (cambios) o lo que se ve mientras trabaja (lecturas). */
  titulo: string
  boton?: string
  descripcion: string
  campos?: Record<string, Campo>
  obligatorios?: readonly string[]
  /** Dónde leer el registro que se toca, para nombrarlo y mostrar antes → después. */
  registro?: { ruta: string } | { lista: string; clave?: string }
  /** Lo que va en la ruta y el backend pide también en el cuerpo. */
  repite?: string
  /** Pantalla que muestra el resultado. */
  pantalla?: { ruta: string; texto: string; /** El id sale de lo que se creó, no de lo que se pidió. */ nuevo?: boolean }
  /** Al listar, sólo estos campos: el resto es ruido que se paga. */
  resumen?: readonly string[]
  aviso?: string
  /** Claude la tiene siempre a mano; las demás las busca. */
  aMano?: boolean
}

// ── Atajos para escribir los campos ──────────────────────────────────────────
const texto = (description?: string): Campo => ({ type: "string", ...(description && { description }) })
const entero = (description?: string): Campo => ({ type: "integer", ...(description && { description }) })
const numero = (description?: string): Campo => ({ type: "number", ...(description && { description }) })
const siNo = (description?: string): Campo => ({ type: "boolean", ...(description && { description }) })
const fecha = (description: string): Campo =>
  ({ type: "string", format: "date", description: `${description} (AAAA-MM-DD)` })
const uno = (opciones: readonly string[], description?: string): Campo =>
  ({ type: "string", enum: opciones, ...(description && { description }) })
const lista = (properties: Record<string, Campo>, description: string, required?: readonly string[]): Campo =>
  ({ type: "array", description, items: { type: "object", properties, ...(required && { required }) } })

const pagina = entero("Página, desde 1. Cada página trae 20.")
const idCliente = entero("id interno del cliente (sale de clientes_buscar; NO es el N° de cliente)")
const idOrden = entero("id interno de la orden (sale de ordenes_buscar; NO es el número OT-0000)")

export const ESTADOS_ORDEN = ["borrador", "pendiente", "en_proceso", "completada", "cancelada"] as const
const ETAPAS = ["extrusion", "impresion", "troquelado"] as const
const ESTADOS_CHEQUE = ["en_cartera", "depositado", "acreditado", "rechazado"] as const

// ── Campos que comparten el alta y la modificación ───────────────────────────
const CLIENTE: Record<string, Campo> = {
  marca: texto("Marca: el nombre con el que se conoce al cliente"),
  id_cliente: entero("N° de cliente"),
  razon_social: texto(),
  cuit: texto(),
  rubro: texto("Nombre del rubro"),
  provincia: texto(),
  localidad: texto(),
  domicilio: texto(),
  pais: texto(),
  telefono: texto(),
  transporte: texto(),
  transporte_domicilio: texto(),
  transporte_localidad: texto(),
  observaciones: texto(),
}

const PRODUCTO: Record<string, Campo> = {
  nombre: texto("Nombre de la presentación. Ej: Agua sin gas"),
  envase: texto("Ej: Botella, Sachet 1 lt"),
  envase_codificado: texto("Código del envase. Ej: E-38"),
  ubicacion: texto("Dónde está guardado el envase. Ej: A-3"),
  volumen_cantidad: numero(),
  volumen_unidad: texto("Ej: ml, lt, cc"),
  lamina: texto("Material y ancho. Ej: Blco 54"),
  muestra: texto(),
  alto: numero("Alto de la etiqueta en CENTÍMETROS"),
  cilindro: numero("Cilindro en mm"),
  cierre: numero("Cierre en mm"),
  maquina_impresora_id: entero("id de la impresora (sale de maquinas_listar, tipo impresion)"),
}

const ORDEN: Record<string, Campo> = {
  cliente_producto_id: entero("id de la presentación del cliente (sale de clientes_ver → productos)"),
  cantidad: entero("Cantidad de etiquetas"),
  estado: uno(ESTADOS_ORDEN),
  fecha: fecha("Fecha de la orden"),
  fecha_comprometida: fecha("Plazo prometido al cliente. Sólo si la persona lo dijo"),
  fecha_entrega: fecha("Fecha de entrega"),
  impresion_maquina: texto("Nombre exacto de la impresora, como figura en maquinas_listar"),
  impresion_colores: { type: "array", items: { type: "string" }, description: "Colores de impresión, hasta 6" },
  impresion_cilindro: numero("Cilindro en mm"),
  impresion_frente: texto(),
  impresion_retroverso: texto(),
  impresion_observaciones: texto(),
  extrusion_espesor: numero("Micronaje en µ"),
  extrusion_color: texto("Ej: Blanco, Cristal"),
  extrusion_trat: uno(["Con", "Sin"], "Tratamiento corona"),
  extrusion_ancho: numero("Ancho del film"),
  extrusion_cant_bob: entero("Cantidad de bobinas"),
  extrusion_formulacion: texto("Lámina. Ej: 2045/208"),
  extrusion_maquina: texto(),
  extrusion_observaciones: texto(),
  troquelado_alto: numero("Alto de la etiqueta en CENTÍMETROS"),
  troquelado_ancho: numero("Ancho en mm"),
  troquelado_cierre: numero("Cierre en mm"),
  troquelado_envase: texto("Tipo de envase"),
  troquelado_maquina: texto(),
  troquelado_observaciones: texto(),
  control_calidad: texto(),
  total_final: numero("Importe total en pesos"),
  observaciones: texto(),
}

/** Los casilleros de la carga de una orden: SÓLO los que se ven. Un dato en un campo oculto se guardaría sin que nadie lo lea. */
const CASILLEROS_ORDEN: Record<string, Campo> = {
  cliente_id: idCliente,
  cliente_producto_id: ORDEN.cliente_producto_id,
  cantidad: ORDEN.cantidad,
  fecha_comprometida: ORDEN.fecha_comprometida,
  estado: uno(["borrador", "en_proceso"], "borrador = queda a medio cargar y no entra a producción"),
  impresion_maquina: ORDEN.impresion_maquina,
  troquelado_alto: ORDEN.troquelado_alto,
  extrusion_ancho: numero("Ancho del film en mm"),
  extrusion_espesor: ORDEN.extrusion_espesor,
  extrusion_color: uno(["Blanco", "Cristal"], "Color del film"),
  impresion_cilindro: ORDEN.impresion_cilindro,
  impresion_retroverso: texto("Qué se imprime atrás"),
  troquelado_cierre: ORDEN.troquelado_cierre,
  troquelado_envase: ORDEN.troquelado_envase,
  control_calidad: texto("Observaciones de control de calidad"),
  observaciones: texto("Observaciones generales"),
}

const RENGLON_PRESUPUESTO = lista({
  descripcion: texto(),
  cliente_producto_id: entero("Sólo si es una presentación ya cargada del cliente"),
  cantidad: numero(),
  unidad: texto("Ej: un, kg, millar"),
  precio_unitario: numero("Precio por unidad, sin IVA"),
}, "Renglones. Al modificar, la lista REEMPLAZA a la anterior: mandala completa.", ["descripcion", "cantidad", "precio_unitario"])

const PRESUPUESTO: Record<string, Campo> = {
  cliente_id: idCliente,
  prospecto_nombre: texto("Nombre, si todavía no es cliente"),
  fecha: fecha("Fecha"),
  validez_dias: entero("Días de validez"),
  estado: uno(["borrador", "enviado", "aprobado", "rechazado", "vencido"]),
  moneda: uno(["ARS", "USD"]),
  condiciones_pago: texto(),
  descuento_porcentaje: numero(),
  iva_porcentaje: numero(),
  observaciones: texto(),
  items: RENGLON_PRESUPUESTO,
}

const FACTURA: Record<string, Campo> = {
  numero: texto("Número real de la factura. Si no se sabe, no lo mandes"),
  tipo: uno(["A", "B", "C", "X"]),
  cliente_id: idCliente,
  orden_trabajo_id: idOrden,
  fecha: fecha("Fecha de la factura"),
  fecha_vencimiento: fecha("Vencimiento"),
  estado: uno(["pendiente", "cobrada", "anulada"]),
  fecha_cobro: fecha("Cuándo se cobró"),
  subtotal: numero("Importe SIN IVA"),
  iva_porcentaje: numero("21 si no dicen otra cosa"),
  observaciones: texto(),
}

const COBRANZA: Record<string, Campo> = {
  cliente_id: idCliente,
  importe: numero("Importe cobrado"),
  medio: uno(["efectivo", "transferencia", "cheque"]),
  fecha: fecha("Fecha del cobro"),
  factura_id: entero("id de la factura que se cobra"),
  orden_trabajo_id: idOrden,
  cheque_numero: texto(),
  cheque_banco: texto(),
  cheque_fecha_pago: fecha("Cuándo se puede cobrar el cheque. Obligatoria si el medio es cheque"),
  cheque_estado: uno(ESTADOS_CHEQUE),
  observaciones: texto(),
}

const REMITO: Record<string, Campo> = {
  cliente_id: idCliente,
  fecha: fecha("Fecha"),
  transporte: texto(),
  domicilio_entrega: texto(),
  observaciones: texto(),
  items: lista({
    orden_trabajo_id: idOrden,
    descripcion: texto(),
    cantidad: numero(),
    unidad: texto("Ej: un, kg"),
    lote: texto(),
  }, "Renglones. Al modificar, la lista REEMPLAZA a la anterior: mandala completa.", ["descripcion", "cantidad"]),
}

const STOCK: Record<string, Campo> = {
  nombre: texto(),
  codigo: texto(),
  tipo: uno(["materia_prima", "producto_terminado", "insumo"]),
  categoria: texto(),
  unidad: texto("Ej: kg, un, m"),
  stock_minimo: numero("Por debajo de esto, avisa"),
}

const RAZON_SOCIAL: Record<string, Campo> = {
  razon_social: texto("Nombre legal de la empresa"),
  cuit: texto(),
  numero: entero("N° de cliente de la empresa"),
  domicilio: texto(),
  localidad: texto(),
  provincia: texto(),
  pais: texto(),
  telefono: texto(),
  transporte: texto(),
  transporte_domicilio: texto(),
  transporte_localidad: texto(),
}

const MAQUINA: Record<string, Campo> = {
  nombre: texto(),
  tipo: uno(["extrusion", "impresion", "troquelado"]),
  activa: siNo(),
  ficha_colores: entero("Cuántos colores entran en su hoja (1 a 12)"),
  ficha_tipo: uno(["film", "autoadhesiva"]),
}

const RANGO = { desde: fecha("Desde"), hasta: fecha("Hasta") }

const VER_ORDEN = { ruta: "/ordenes/{id}", texto: "Ver la orden" }
const VER_CLIENTE = { ruta: "/clientes/{id}", texto: "Ver el cliente" }
const VER_ORDEN_NUEVA = { ...VER_ORDEN, nuevo: true }

export const ACCIONES: readonly Accion[] = [
  // ── Clientes ───────────────────────────────────────────────────────────────
  {
    nombre: "clientes_buscar", clase: "lectura", metodo: "GET", ruta: "/clientes", aMano: true,
    requiere: { vista: "clientes" }, titulo: "Buscando clientes",
    descripcion: "Busca clientes por marca, razón social, N° de cliente, localidad o producto. Devuelve el id interno que piden las demás acciones y las presentaciones (productos) de cada uno.",
    campos: { search: texto("Lo que se busca"), rubro: texto(), provincia: texto(), page: pagina },
    resumen: ["id", "id_cliente", "marca", "razon_social", "rubro", "localidad", "provincia", "telefono", "productos.id", "productos.nombre", "productos.volumen_cantidad", "productos.volumen_unidad"],
  },
  {
    nombre: "clientes_ver", clase: "lectura", metodo: "GET", ruta: "/clientes/{id}", aMano: true,
    requiere: { vista: "clientes" }, titulo: "Mirando el cliente",
    descripcion: "Ficha completa de un cliente: datos, contacto, transporte y todas sus presentaciones con alto, cilindro, lámina e impresora.",
    campos: { id: idCliente },
  },
  {
    nombre: "clientes_crear", clase: "cambio", metodo: "POST", ruta: "/clientes",
    requiere: { accion: "clientes:crear" }, titulo: "Cliente nuevo", boton: "Crear cliente",
    descripcion: "Da de alta un cliente (alta, agregar, cargar cliente). Antes buscá que no exista.",
    campos: CLIENTE, obligatorios: ["marca"], pantalla: { ...VER_CLIENTE, nuevo: true },
  },
  {
    nombre: "clientes_modificar", clase: "cambio", metodo: "PUT", ruta: "/clientes/{id}",
    requiere: { accion: "clientes:editar" }, titulo: "Cambiar datos del cliente", boton: "Guardar cambios",
    descripcion: "Cambia datos de un cliente: teléfono, domicilio, localidad, rubro, CUIT, transporte. Mandá sólo lo que cambia.",
    campos: { id: idCliente, ...CLIENTE }, registro: { ruta: "/clientes/{id}" }, pantalla: VER_CLIENTE,
  },
  {
    nombre: "clientes_borrar", clase: "borrado", metodo: "DELETE", ruta: "/clientes/{id}",
    requiere: { accion: "clientes:borrar" }, titulo: "Borrar cliente", boton: "Borrar cliente",
    descripcion: "Elimina un cliente.", campos: { id: idCliente }, registro: { ruta: "/clientes/{id}" },
    aviso: "Deja de verse en el sistema, pero queda guardado.",
  },
  {
    nombre: "clientes_producto_agregar", clase: "cambio", metodo: "POST", ruta: "/clientes/{cliente_id}/productos",
    requiere: { accion: "clientes:editar" }, titulo: "Presentación nueva", boton: "Agregar presentación",
    descripcion: "Le agrega una presentación (producto, etiqueta) a un cliente.",
    campos: { cliente_id: idCliente, ...PRODUCTO }, obligatorios: ["nombre"],
    registro: { ruta: "/clientes/{cliente_id}" }, pantalla: { ruta: "/clientes/{cliente_id}", texto: "Ver el cliente" },
  },
  {
    nombre: "clientes_producto_modificar", clase: "cambio", metodo: "PUT", ruta: "/clientes/{cliente_id}/productos/{producto_id}",
    requiere: { accion: "clientes:editar" }, titulo: "Cambiar la presentación", boton: "Guardar cambios",
    descripcion: "Cambia una presentación (producto) de un cliente: lámina, alto, cilindro, cierre, envase, impresora. Mandá sólo lo que cambia.",
    campos: { cliente_id: idCliente, producto_id: entero("id de la presentación (sale de clientes_ver)"), ...PRODUCTO },
    registro: { ruta: "/clientes/{cliente_id}" }, pantalla: { ruta: "/clientes/{cliente_id}", texto: "Ver el cliente" },
  },
  {
    nombre: "clientes_producto_borrar", clase: "borrado", metodo: "DELETE", ruta: "/clientes/{cliente_id}/productos/{producto_id}",
    requiere: { accion: "clientes:editar" }, titulo: "Borrar la presentación", boton: "Borrar presentación",
    descripcion: "Elimina una presentación (producto) de un cliente.",
    campos: { cliente_id: idCliente, producto_id: entero("id de la presentación (sale de clientes_ver)") },
    registro: { ruta: "/clientes/{cliente_id}" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },

  // ── Órdenes de trabajo y planta ────────────────────────────────────────────
  {
    nombre: "ordenes_buscar", clase: "lectura", metodo: "GET", ruta: "/ordenes", aMano: true,
    requiere: { vista: "ordenes" }, titulo: "Buscando órdenes",
    descripcion: "Busca órdenes de trabajo (OT, pedidos) por número, cliente o texto; se puede filtrar por estado o por cliente. Devuelve el id interno que piden las demás acciones.",
    campos: { search: texto("Número (OT-0042), cliente o texto"), estado: uno(ESTADOS_ORDEN), cliente_id: idCliente, page: pagina },
    resumen: ["id", "numero", "cliente_id", "cliente_nombre", "producto_nombre", "estado", "fecha", "fecha_comprometida", "fecha_entrega", "cantidad", "impresion_maquina", "lote", "rehacer"],
  },
  {
    nombre: "ordenes_ver", clase: "lectura", metodo: "GET", ruta: "/ordenes/{id}", aMano: true,
    requiere: { vista: "ordenes" }, titulo: "Mirando la orden",
    descripcion: "Una orden de trabajo completa: extrusión, impresión, troquelado, fechas, responsables y observaciones.",
    campos: { id: idOrden },
  },
  {
    nombre: "planta_tablero", clase: "lectura", metodo: "GET", ruta: "/produccion/tablero", aMano: true,
    requiere: { vista: "ordenes" }, titulo: "Mirando la planta",
    descripcion: "Dónde está cada pedido ahora: en qué paso, en qué máquina y desde cuándo. Usala para «dónde está la orden de…» o «qué hay en la impresora».",
  },
  {
    nombre: "ordenes_crear", clase: "cambio", metodo: "POST", ruta: "/ordenes", aMano: true,
    requiere: { accion: "ordenes:crear" }, titulo: "Orden de trabajo nueva", boton: "Crear orden",
    descripcion: "Carga una orden de trabajo. Con el cliente, la presentación y la cantidad alcanza: alto, cilindro, cierre, envase, lámina, impresora y micronaje los completa el sistema desde la ficha de la presentación. Mandá los demás datos SÓLO si la persona los dijo. Si el cliente tiene varias presentaciones y no está claro cuál, preguntá.",
    campos: { cliente_id: idCliente, ...ORDEN }, obligatorios: ["cliente_id", "cantidad"], pantalla: VER_ORDEN_NUEVA,
  },
  {
    nombre: "ordenes_rellenar", clase: "pantalla", metodo: "GET", ruta: "", aMano: true,
    requiere: { accion: "ordenes:crear" }, titulo: "Llenando la orden",
    descripcion: "Llena los casilleros de la pantalla donde se carga o edita una orden, sin guardar. Usala SIEMPRE que la persona tenga esa pantalla abierta, o si pide llenar la orden en la pantalla (si está cerrada, la abre). Mandá lo que dijo apenas lo tengas, aunque falten datos: se puede llamar de nuevo para sumar o corregir. Al elegir la presentación, el sistema trae solo alto, cilindro, cierre, envase, lámina e impresora: no los mandes. Mandá sólo lo que la persona dijo.",
    campos: CASILLEROS_ORDEN,
  },
  {
    nombre: "ordenes_modificar", clase: "cambio", metodo: "PUT", ruta: "/ordenes/{id}",
    requiere: { accion: "ordenes:editar" }, titulo: "Cambiar la orden", boton: "Guardar cambios",
    descripcion: "Cambia datos de una orden de trabajo: cantidad, estado, plazo, colores, impresora, observaciones. Mandá sólo lo que cambia. Pasarla a completada sólo lo puede el responsable de la orden o un administrador. Para mover la orden entre pasos de la planta usá ordenes_registrar_paso u ordenes_volver_paso.",
    campos: { id: idOrden, ...ORDEN }, registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
  },
  {
    nombre: "ordenes_registrar_paso", clase: "cambio", metodo: "POST", ruta: "/ordenes/{id}/etapa",
    requiere: { accion: "ordenes:editar" }, titulo: "Pasar la orden de paso", boton: "Registrar paso",
    descripcion: "Registra que una orden entró a un paso de la planta (extrusión, impresión, troquelado) o que se terminó (finalizado, que sólo lo puede el responsable de la orden o un administrador). Es lo mismo que escanear el QR. En los tres pasos hace falta la máquina. Para terminarla hay que decir cuántas etiquetas se hicieron; si no son las pedidas, por qué. No se puede saltear un paso ni registrar en una orden ya terminada.",
    campos: {
      id: idOrden, etapa: uno([...ETAPAS, "finalizado"], "A qué paso entra"),
      maquina_id: entero("id de la máquina (maquinas_listar) del mismo tipo que el paso: extrusora, impresora o troqueladora. No va en finalizado"),
      bobinas: lista({ kg_bob: numero("Kilos de la bobina") }, "Sólo en extrusión, si lo dijo: una por cada bobina que salió", ["kg_bob"]),
      colores: { type: "array", items: { type: "string" }, description: "Sólo en impresión, si los dijo: colores que se usaron" },
      cantidad_producida: entero("Sólo en finalizado: cuántas etiquetas se hicieron. Preguntalo, no lo supongas"),
      diferencia_constancia: texto("Sólo en finalizado, si se hicieron más o menos que las pedidas: por qué"),
      operario: texto("Quién lo hace, si no es quien está usando el sistema"), notas: texto(),
    },
    obligatorios: ["etapa"], registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
  },
  {
    nombre: "ordenes_volver_paso", clase: "cambio", metodo: "POST", ruta: "/ordenes/{id}/volver-etapa",
    requiere: { accion: "ordenes:editar" }, titulo: "Volver la orden a un paso anterior", boton: "Volver el paso",
    descripcion: "Deshace pasos de la planta que se registraron de más y deja la orden en un paso anterior.",
    campos: { id: idOrden, etapa: uno([...ETAPAS, "sin_arrancar"], "Paso donde QUEDA la orden"), motivo: texto() },
    obligatorios: ["etapa"], registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
    aviso: "Se borran los pasos registrados después de ese.",
  },
  {
    nombre: "ordenes_devolver", clase: "cambio", metodo: "POST", ruta: "/ordenes/{id}/devolver",
    requiere: { accion: "ordenes:editar" }, titulo: "Devolver una etapa para corregir", boton: "Devolver etapa",
    descripcion: "Le devuelve al operario una etapa que cargó mal, con lo que tiene que corregir. No borra nada: le llega un aviso y la registra de nuevo.",
    campos: { id: idOrden, etapa: uno(ETAPAS, "La etapa mal cargada"), motivo: texto("Qué hay que corregir") },
    obligatorios: ["etapa", "motivo"], registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
    aviso: "Le llega un aviso a quien la registró, y hay que volver a verificar la orden.",
  },
  {
    nombre: "ordenes_rehacer", clase: "cambio", metodo: "POST", ruta: "/ordenes/{id}/rehacer",
    requiere: { accion: "ordenes:editar" }, titulo: "Rehacer la orden", boton: "Rehacer orden",
    descripcion: "Marca que una orden salió mal y abre una orden nueva para rehacerla. Pide el motivo.",
    campos: { id: idOrden, motivo: texto("Qué salió mal") }, obligatorios: ["motivo"],
    registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN_NUEVA, aviso: "Se abre una orden nueva de retrabajo.",
  },
  {
    nombre: "ordenes_verificar", clase: "cambio", metodo: "POST", ruta: "/ordenes/{id}/verificar",
    requiere: { accion: "ordenes:editar" }, titulo: "Verificar la orden", boton: "Verificar",
    descripcion: "El responsable de la orden (o un administrador) da por revisadas las etapas cargadas. Queda firmado a nombre de quien usa el sistema.",
    campos: { id: idOrden }, registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
    aviso: "Queda firmada a tu nombre.",
  },
  {
    nombre: "ordenes_quitar_verificacion", clase: "cambio", metodo: "DELETE", ruta: "/ordenes/{id}/verificar",
    requiere: { accion: "ordenes:editar" }, titulo: "Quitar la verificación", boton: "Quitar verificación",
    descripcion: "Da marcha atrás la verificación de una orden.",
    campos: { id: idOrden }, registro: { ruta: "/ordenes/{id}" }, pantalla: VER_ORDEN,
  },
  {
    nombre: "ordenes_borrar", clase: "borrado", metodo: "DELETE", ruta: "/ordenes/{id}",
    requiere: { accion: "ordenes:borrar" }, titulo: "Borrar la orden", boton: "Borrar orden",
    descripcion: "Elimina una orden de trabajo. Si sólo se cayó el pedido, conviene cancelarla con ordenes_modificar.",
    campos: { id: idOrden }, registro: { ruta: "/ordenes/{id}" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },
  {
    nombre: "trazabilidad_buscar", clase: "lectura", metodo: "GET", ruta: "/trazabilidad",
    requiere: {}, titulo: "Siguiendo el lote",
    descripcion: "Todo el recorrido de un lote: orden, bobinas, controles y entregas.",
    campos: { lote: texto("Número de lote. Ej: L-20261215-0013") }, obligatorios: ["lote"],
  },

  // ── Calidad ────────────────────────────────────────────────────────────────
  {
    nombre: "calidad_plantillas", clase: "lectura", metodo: "GET", ruta: "/calidad/plantillas",
    requiere: { accion: "calidad:ver" }, titulo: "Mirando los controles de calidad",
    descripcion: "Listas de control de calidad por etapa, con los puntos que se revisan.",
    campos: { etapa: uno(ETAPAS) },
  },
  {
    nombre: "calidad_de_orden", clase: "lectura", metodo: "GET", ruta: "/ordenes/{id}/calidad",
    requiere: { accion: "calidad:ver" }, titulo: "Mirando los controles de la orden",
    descripcion: "Controles de calidad ya registrados de una orden.", campos: { id: idOrden },
  },
  {
    nombre: "calidad_registrar", clase: "cambio", metodo: "POST", ruta: "/ordenes/{orden_trabajo_id}/calidad",
    requiere: { accion: "calidad:crear" }, titulo: "Control de calidad", boton: "Registrar control",
    descripcion: "Registra un control de calidad sobre una orden. Sacá los puntos de calidad_plantillas y preguntá cómo dio cada uno; no los des por buenos.",
    campos: {
      orden_trabajo_id: idOrden, etapa: uno(ETAPAS), resultado: uno(["aprobado", "rechazado", "observado"]),
      plantilla_id: entero("id de la plantilla usada"), observaciones: texto(),
      items: lista({
        item_descripcion: texto("El punto que se revisó"), cumple: siNo(), valor: texto("Medida, si corresponde"), observacion: texto(),
      }, "Un renglón por punto revisado", ["item_descripcion", "cumple"]),
    },
    obligatorios: ["etapa", "resultado"], repite: "orden_trabajo_id", registro: { ruta: "/ordenes/{orden_trabajo_id}" },
    pantalla: { ruta: "/ordenes/{orden_trabajo_id}", texto: "Ver la orden" },
  },

  // ── Presupuestos ───────────────────────────────────────────────────────────
  {
    nombre: "presupuestos_buscar", clase: "lectura", metodo: "GET", ruta: "/presupuestos",
    requiere: { vista: "presupuestos" }, titulo: "Buscando presupuestos",
    descripcion: "Busca presupuestos (cotizaciones) por número, cliente o estado.",
    campos: { search: texto(), estado: uno(["borrador", "enviado", "aprobado", "rechazado", "vencido", "convertido"]), cliente_id: idCliente, page: pagina },
  },
  {
    nombre: "presupuestos_ver", clase: "lectura", metodo: "GET", ruta: "/presupuestos/{id}",
    requiere: { vista: "presupuestos" }, titulo: "Mirando el presupuesto",
    descripcion: "Un presupuesto con todos sus renglones.", campos: { id: entero("id del presupuesto") },
  },
  {
    nombre: "presupuestos_crear", clase: "cambio", metodo: "POST", ruta: "/presupuestos",
    requiere: { accion: "presupuestos:crear" }, titulo: "Presupuesto nuevo", boton: "Crear presupuesto",
    descripcion: "Carga un presupuesto (cotización) para un cliente o para alguien que todavía no lo es. El precio lo dice la persona: nunca lo inventes.",
    campos: PRESUPUESTO, obligatorios: ["items"], pantalla: { ruta: "/presupuestos", texto: "Ver presupuestos" },
  },
  {
    nombre: "presupuestos_modificar", clase: "cambio", metodo: "PUT", ruta: "/presupuestos/{id}",
    requiere: { accion: "presupuestos:editar" }, titulo: "Cambiar el presupuesto", boton: "Guardar cambios",
    descripcion: "Cambia un presupuesto: estado, validez, descuento, renglones. Mandá sólo lo que cambia.",
    campos: { id: entero("id del presupuesto"), ...PRESUPUESTO }, registro: { ruta: "/presupuestos/{id}" },
    pantalla: { ruta: "/presupuestos", texto: "Ver presupuestos" },
  },
  {
    nombre: "presupuestos_convertir", clase: "cambio", metodo: "POST", ruta: "/presupuestos/{id}/convertir",
    requiere: { accion: "presupuestos:aprobar" }, titulo: "Pasar el presupuesto a orden", boton: "Crear la orden",
    descripcion: "Convierte un presupuesto en orden de trabajo (queda en borrador).",
    campos: { id: entero("id del presupuesto") }, registro: { ruta: "/presupuestos/{id}" },
    pantalla: VER_ORDEN_NUEVA, aviso: "La orden queda en borrador para completarla.",
  },
  {
    nombre: "presupuestos_borrar", clase: "borrado", metodo: "DELETE", ruta: "/presupuestos/{id}",
    requiere: { accion: "presupuestos:borrar" }, titulo: "Borrar el presupuesto", boton: "Borrar presupuesto",
    descripcion: "Elimina un presupuesto.", campos: { id: entero("id del presupuesto") },
    registro: { ruta: "/presupuestos/{id}" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },

  // ── Facturas y cobranzas ───────────────────────────────────────────────────
  {
    nombre: "facturas_buscar", clase: "lectura", metodo: "GET", ruta: "/facturas",
    requiere: { accion: "facturas:ver" }, titulo: "Buscando facturas",
    descripcion: "Busca facturas por número, cliente, estado, año o mes. Trae también el monto total y el cobrado del filtro.",
    campos: { search: texto(), estado: uno(["pendiente", "cobrada", "anulada"]), cliente_id: idCliente, year: entero("Año"), month: entero("Mes, 1 a 12"), page: pagina },
  },
  {
    nombre: "facturas_crear", clase: "cambio", metodo: "POST", ruta: "/facturas",
    requiere: { accion: "facturas:crear" }, titulo: "Factura nueva", boton: "Cargar factura",
    descripcion: "Carga una factura en el sistema (no la emite en ARCA). El importe lo dice la persona: nunca lo inventes.",
    campos: FACTURA, obligatorios: ["cliente_id", "subtotal"], pantalla: { ruta: "/facturas", texto: "Ver facturas" },
  },
  {
    nombre: "facturas_modificar", clase: "cambio", metodo: "PUT", ruta: "/facturas/{id}",
    requiere: { accion: "facturas:editar" }, titulo: "Cambiar la factura", boton: "Guardar cambios",
    descripcion: "Cambia una factura: marcarla cobrada o anulada, vencimiento, número, importe. Mandá sólo lo que cambia.",
    campos: { id: entero("id de la factura"), ...FACTURA }, registro: { ruta: "/facturas/{id}" },
    pantalla: { ruta: "/facturas", texto: "Ver facturas" },
  },
  {
    nombre: "facturas_borrar", clase: "borrado", metodo: "DELETE", ruta: "/facturas/{id}",
    requiere: { accion: "facturas:borrar" }, titulo: "Borrar la factura", boton: "Borrar factura",
    descripcion: "Elimina una factura. Si fue un error, conviene anularla con facturas_modificar.",
    campos: { id: entero("id de la factura") }, registro: { ruta: "/facturas/{id}" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },
  {
    nombre: "cobranzas_buscar", clase: "lectura", metodo: "GET", ruta: "/cobranzas",
    requiere: { accion: "cobranzas:ver" }, titulo: "Buscando cobranzas",
    descripcion: "Busca cobros y cheques por cliente, medio, estado del cheque o fechas.",
    campos: { search: texto(), cliente_id: idCliente, medio: uno(["efectivo", "transferencia", "cheque"]), cheque_estado: uno(ESTADOS_CHEQUE), ...RANGO, page: pagina },
  },
  {
    nombre: "cobranzas_resumen", clase: "lectura", metodo: "GET", ruta: "/cobranzas/resumen",
    requiere: { accion: "cobranzas:ver" }, titulo: "Sumando las cobranzas",
    descripcion: "Cuánto entró, cuánto falta cobrar y los cheques por venir.",
    campos: { year: entero("Año"), month: entero("Mes, 1 a 12") },
  },
  {
    nombre: "cobranzas_crear", clase: "cambio", metodo: "POST", ruta: "/cobranzas",
    requiere: { accion: "cobranzas:crear" }, titulo: "Cobro nuevo", boton: "Registrar cobro",
    descripcion: "Anota un cobro que ya entró (pago de un cliente, cheque recibido). No mueve plata: sólo lo registra.",
    campos: COBRANZA, obligatorios: ["cliente_id", "importe", "medio"], pantalla: { ruta: "/cobranzas", texto: "Ver cobranzas" },
  },
  {
    nombre: "cobranzas_modificar", clase: "cambio", metodo: "PUT", ruta: "/cobranzas/{id}",
    requiere: { accion: "cobranzas:editar" }, titulo: "Cambiar el cobro", boton: "Guardar cambios",
    descripcion: "Cambia un cobro: estado del cheque (depositado, acreditado, rechazado), importe, fecha. Mandá sólo lo que cambia.",
    campos: { id: entero("id del cobro"), ...COBRANZA }, registro: { lista: "/cobranzas" },
    pantalla: { ruta: "/cobranzas", texto: "Ver cobranzas" },
  },
  {
    nombre: "cobranzas_borrar", clase: "borrado", metodo: "DELETE", ruta: "/cobranzas/{id}",
    requiere: { accion: "cobranzas:borrar" }, titulo: "Borrar el cobro", boton: "Borrar cobro",
    descripcion: "Elimina un cobro registrado.", campos: { id: entero("id del cobro") },
    registro: { lista: "/cobranzas" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },

  // ── Remitos y stock ────────────────────────────────────────────────────────
  {
    nombre: "remitos_buscar", clase: "lectura", metodo: "GET", ruta: "/remitos",
    requiere: { vista: "remitos" }, titulo: "Buscando remitos",
    descripcion: "Busca remitos (entregas) por número, cliente o estado.",
    campos: { search: texto(), estado: uno(["pendiente", "despachado", "entregado", "anulado"]), cliente_id: idCliente, page: pagina },
  },
  {
    nombre: "remitos_crear", clase: "cambio", metodo: "POST", ruta: "/remitos",
    requiere: { accion: "remitos:crear" }, titulo: "Remito nuevo", boton: "Crear remito",
    descripcion: "Carga un remito de entrega. Queda pendiente hasta despacharlo.",
    campos: REMITO, obligatorios: ["cliente_id", "items"], pantalla: { ruta: "/remitos", texto: "Ver remitos" },
  },
  {
    nombre: "remitos_modificar", clase: "cambio", metodo: "PUT", ruta: "/remitos/{id}",
    requiere: { accion: "remitos:editar" }, titulo: "Cambiar el remito", boton: "Guardar cambios",
    descripcion: "Cambia un remito: transporte, domicilio, renglones, o marcarlo entregado o anulado. Mandá sólo lo que cambia. Para despacharlo usá remitos_despachar.",
    campos: { id: entero("id del remito"), ...REMITO, estado: uno(["pendiente", "entregado", "anulado"]) },
    registro: { ruta: "/remitos/{id}" }, pantalla: { ruta: "/remitos", texto: "Ver remitos" },
  },
  {
    nombre: "remitos_despachar", clase: "cambio", metodo: "POST", ruta: "/remitos/{id}/despachar",
    requiere: { accion: "remitos:editar" }, titulo: "Despachar el remito", boton: "Despachar",
    descripcion: "Despacha un remito pendiente: descuenta el stock y avisa.",
    campos: { id: entero("id del remito") }, registro: { ruta: "/remitos/{id}" },
    pantalla: { ruta: "/remitos", texto: "Ver remitos" }, aviso: "Descuenta el stock de lo que se entrega.",
  },
  {
    nombre: "remitos_borrar", clase: "borrado", metodo: "DELETE", ruta: "/remitos/{id}",
    requiere: { accion: "remitos:borrar" }, titulo: "Borrar el remito", boton: "Borrar remito",
    descripcion: "Elimina un remito pendiente.", campos: { id: entero("id del remito") },
    registro: { ruta: "/remitos/{id}" }, aviso: "Deja de verse en el sistema, pero queda guardado.",
  },
  {
    nombre: "stock_buscar", clase: "lectura", metodo: "GET", ruta: "/stock",
    requiere: { vista: "stock" }, titulo: "Mirando el stock",
    descripcion: "Busca materiales, insumos y productos terminados, con cuánto hay y el mínimo.",
    campos: { search: texto(), tipo: uno(["materia_prima", "producto_terminado", "insumo"]), bajo_minimo: siNo("Sólo lo que está por debajo del mínimo"), page: pagina },
  },
  {
    nombre: "stock_movimientos", clase: "lectura", metodo: "GET", ruta: "/stock/{id}/movimientos",
    requiere: { vista: "stock" }, titulo: "Mirando los movimientos",
    descripcion: "Entradas y salidas de un material.", campos: { id: entero("id del ítem de stock"), page: pagina },
  },
  {
    nombre: "stock_mover", clase: "cambio", metodo: "POST", ruta: "/stock/{stock_item_id}/movimientos",
    requiere: { accion: "stock:editar" }, titulo: "Movimiento de stock", boton: "Registrar movimiento",
    descripcion: "Anota una entrada (ingreso: compra) o una salida (egreso: consumo) de un material. Con ajuste, la cantidad es la que QUEDA después de contar.",
    campos: {
      stock_item_id: entero("id del ítem de stock"), tipo: uno(["ingreso", "egreso", "ajuste"]),
      cantidad: numero("En la unidad del ítem"), motivo: texto(), lote: texto(), orden_trabajo_id: idOrden, observaciones: texto(),
    },
    obligatorios: ["tipo", "cantidad"], repite: "stock_item_id", registro: { lista: "/stock", clave: "stock_item_id" },
    pantalla: { ruta: "/stock", texto: "Ver stock" },
  },
  {
    nombre: "stock_crear", clase: "cambio", metodo: "POST", ruta: "/stock",
    requiere: { accion: "stock:crear" }, titulo: "Ítem de stock nuevo", boton: "Crear ítem",
    descripcion: "Da de alta un material, insumo o producto terminado en el stock.",
    campos: { ...STOCK, stock_actual: numero("Cuánto hay ahora") }, obligatorios: ["nombre", "tipo"],
    pantalla: { ruta: "/stock", texto: "Ver stock" },
  },
  {
    nombre: "stock_modificar", clase: "cambio", metodo: "PUT", ruta: "/stock/{id}",
    requiere: { accion: "stock:editar" }, titulo: "Cambiar el ítem de stock", boton: "Guardar cambios",
    descripcion: "Cambia nombre, mínimo, categoría o unidad de un ítem. La cantidad se cambia con stock_mover.",
    campos: { id: entero("id del ítem de stock"), ...STOCK }, registro: { lista: "/stock" },
    pantalla: { ruta: "/stock", texto: "Ver stock" },
  },
  {
    nombre: "stock_borrar", clase: "borrado", metodo: "DELETE", ruta: "/stock/{id}",
    requiere: { accion: "stock:borrar" }, titulo: "Dar de baja el ítem de stock", boton: "Dar de baja",
    descripcion: "Da de baja un ítem del stock. Sus movimientos quedan guardados.",
    campos: { id: entero("id del ítem de stock") }, registro: { lista: "/stock" },
  },

  // ── Panel y reportes ───────────────────────────────────────────────────────
  {
    nombre: "panel_numeros", clase: "lectura", metodo: "GET", ruta: "/dashboard/stats",
    requiere: { vista: "panel" }, titulo: "Mirando el panel",
    descripcion: "Números generales: clientes, órdenes por estado, últimas órdenes. Trae sólo lo que el rol puede ver.",
  },
  {
    nombre: "panel_finanzas", clase: "lectura", metodo: "GET", ruta: "/dashboard/finanzas",
    requiere: { vista: "panel_administrativo" }, titulo: "Mirando las finanzas",
    descripcion: "Facturación: cuánto se facturó, cobró y falta cobrar, por año y mes.",
    campos: { year: entero("Año"), month: entero("Mes, 1 a 12") },
  },
  {
    nombre: "reportes_resumen", clase: "lectura", metodo: "GET", ruta: "/reportes/resumen",
    requiere: { vista: "reportes" }, titulo: "Armando el resumen",
    descripcion: "Resumen de producción de un período.", campos: RANGO,
  },
  {
    nombre: "reportes_produccion", clase: "lectura", metodo: "GET", ruta: "/reportes/produccion",
    requiere: { vista: "reportes" }, titulo: "Mirando la producción",
    descripcion: "Producción de un período, agrupada.", campos: { ...RANGO, agrupar: texto("Ej: dia, semana, mes, maquina") },
  },
  {
    nombre: "reportes_tiempos", clase: "lectura", metodo: "GET", ruta: "/reportes/tiempos",
    requiere: { vista: "reportes" }, titulo: "Midiendo los tiempos",
    descripcion: "Cuántos días tarda en promedio cada etapa.", campos: RANGO,
  },
  {
    nombre: "reportes_atrasos", clase: "lectura", metodo: "GET", ruta: "/reportes/estimaciones",
    requiere: { vista: "reportes" }, titulo: "Buscando atrasos",
    descripcion: "Fecha estimada de fin de cada orden abierta, índice de riesgo (1 o más: demorada) y estado del plazo: en término, en riesgo o demorada.", campos: RANGO,
  },
  {
    nombre: "reportes_esperas", clase: "lectura", metodo: "GET", ruta: "/reportes/esperas",
    requiere: { vista: "reportes" }, titulo: "Buscando cuellos de botella",
    descripcion: "Dónde esperan más las órdenes (cuellos de botella).",
    campos: { ...RANGO, agrupar: uno(["etapa", "maquina", "turno", "mes"], "Cómo juntarlas. Si no, por etapa") },
  },
  {
    nombre: "reportes_ordenes_por_mes", clase: "lectura", metodo: "GET", ruta: "/reportes/ordenes-series",
    requiere: { vista: "reportes" }, titulo: "Contando órdenes por mes",
    descripcion: "Cuántas órdenes hubo cada mes.", campos: { meses: entero("Cuántos meses para atrás") },
  },
  {
    nombre: "reportes_mejores_clientes", clase: "lectura", metodo: "GET", ruta: "/reportes/clientes-top",
    requiere: { vista: "reportes" }, titulo: "Buscando los mejores clientes",
    descripcion: "Clientes con más órdenes.", campos: { limit: entero("Cuántos") },
  },

  // ── Catálogos y administración ─────────────────────────────────────────────
  {
    nombre: "maquinas_listar", clase: "lectura", metodo: "GET", ruta: "/maquinas", aMano: true,
    requiere: {}, titulo: "Mirando las máquinas",
    descripcion: "Máquinas activas (extrusoras, impresoras, troqueladoras) con su id y nombre exacto.",
  },
  {
    nombre: "maquinas_crear", clase: "cambio", metodo: "POST", ruta: "/admin/maquinas",
    requiere: { admin: true }, titulo: "Máquina nueva", boton: "Crear máquina",
    descripcion: "Agrega una máquina.", campos: MAQUINA, obligatorios: ["nombre", "tipo"],
    pantalla: { ruta: "/admin/maquinas", texto: "Ver máquinas" },
  },
  {
    nombre: "maquinas_modificar", clase: "cambio", metodo: "PUT", ruta: "/admin/maquinas/{id}",
    requiere: { admin: true }, titulo: "Cambiar la máquina", boton: "Guardar cambios",
    descripcion: "Cambia nombre, tipo o la hoja de una máquina, o la pone activa o inactiva.",
    campos: { id: entero("id de la máquina"), ...MAQUINA }, registro: { lista: "/admin/maquinas" },
    pantalla: { ruta: "/admin/maquinas", texto: "Ver máquinas" },
  },
  {
    nombre: "parametros_listar", clase: "lectura", metodo: "GET", ruta: "/parametros",
    requiere: {}, titulo: "Mirando los parámetros",
    descripcion: "Valores por defecto de producción (ej.: micronaje por defecto).",
  },
  {
    nombre: "parametros_cambiar", clase: "cambio", metodo: "PUT", ruta: "/admin/parametros/{clave}",
    requiere: { admin: true }, titulo: "Cambiar el parámetro", boton: "Guardar cambio",
    descripcion: "Cambia un valor por defecto de producción.",
    campos: { clave: texto("clave del parámetro (sale de parametros_listar)"), valor: numero() }, obligatorios: ["valor"],
    registro: { lista: "/parametros", clave: "clave" }, aviso: "Vale para todas las órdenes nuevas.",
  },
  {
    nombre: "razones_sociales_buscar", clase: "lectura", metodo: "GET", ruta: "/razones-sociales",
    requiere: { admin: true }, titulo: "Buscando razones sociales",
    descripcion: "Busca empresas (razones sociales): CUIT, N° y cuántas marcas tienen.",
    campos: { search: texto(), page: pagina },
  },
  {
    nombre: "razones_sociales_ver", clase: "lectura", metodo: "GET", ruta: "/razones-sociales/{id}",
    requiere: { admin: true }, titulo: "Mirando la razón social",
    descripcion: "Una razón social con sus marcas.", campos: { id: entero("id de la razón social") },
  },
  {
    nombre: "razones_sociales_crear", clase: "cambio", metodo: "POST", ruta: "/razones-sociales",
    requiere: { admin: true }, titulo: "Razón social nueva", boton: "Crear razón social",
    descripcion: "Da de alta una empresa (razón social).", campos: RAZON_SOCIAL, obligatorios: ["razon_social"],
    pantalla: { ruta: "/admin/razones-sociales", texto: "Ver razones sociales" },
  },
  {
    nombre: "razones_sociales_modificar", clase: "cambio", metodo: "PUT", ruta: "/razones-sociales/{id}",
    requiere: { admin: true }, titulo: "Cambiar la razón social", boton: "Guardar cambios",
    descripcion: "Cambia datos de una razón social. Sus marcas heredan domicilio, teléfono y transporte. Mandá sólo lo que cambia.",
    campos: { id: entero("id de la razón social"), ...RAZON_SOCIAL }, registro: { ruta: "/razones-sociales/{id}" },
    pantalla: { ruta: "/admin/razones-sociales", texto: "Ver razones sociales" },
    aviso: "También cambia para las marcas de esta empresa.",
  },
  {
    nombre: "rubros_listar", clase: "lectura", metodo: "GET", ruta: "/admin/rubros",
    requiere: { admin: true }, titulo: "Mirando los rubros", descripcion: "Rubros con cuántos clientes tiene cada uno.",
  },
  {
    nombre: "rubros_crear", clase: "cambio", metodo: "POST", ruta: "/admin/rubros",
    requiere: { admin: true }, titulo: "Rubro nuevo", boton: "Crear rubro",
    descripcion: "Agrega un rubro.", campos: { nombre: texto() }, obligatorios: ["nombre"],
  },
  {
    nombre: "rubros_renombrar", clase: "cambio", metodo: "PUT", ruta: "/admin/rubros/{id}",
    requiere: { admin: true }, titulo: "Cambiar el rubro", boton: "Guardar cambios",
    descripcion: "Le cambia el nombre a un rubro.", campos: { id: entero("id del rubro"), nombre: texto() }, obligatorios: ["nombre"],
    registro: { lista: "/admin/rubros" },
  },
  {
    nombre: "envases_listar", clase: "lectura", metodo: "GET", ruta: "/admin/envases",
    requiere: { admin: true }, titulo: "Mirando los envases", descripcion: "Envases con cuántos productos usa cada uno.",
  },
  {
    nombre: "envases_crear", clase: "cambio", metodo: "POST", ruta: "/admin/envases",
    requiere: { admin: true }, titulo: "Envase nuevo", boton: "Crear envase",
    descripcion: "Agrega un envase al catálogo.", campos: { nombre: texto() }, obligatorios: ["nombre"],
  },
  {
    nombre: "envases_renombrar", clase: "cambio", metodo: "PUT", ruta: "/admin/envases/{id}",
    requiere: { admin: true }, titulo: "Cambiar el envase", boton: "Guardar cambios",
    descripcion: "Le cambia el nombre a un envase.", campos: { id: entero("id del envase"), nombre: texto() }, obligatorios: ["nombre"],
    registro: { lista: "/admin/envases" },
  },
  {
    nombre: "provincias_listar", clase: "lectura", metodo: "GET", ruta: "/provincias",
    requiere: { admin: true }, titulo: "Mirando las provincias", descripcion: "Provincias con cuántos clientes y razones sociales usan cada una.",
  },
  {
    nombre: "provincias_crear", clase: "cambio", metodo: "POST", ruta: "/provincias",
    requiere: { admin: true }, titulo: "Provincia nueva", boton: "Crear provincia",
    descripcion: "Agrega una provincia al catálogo.", campos: { nombre: texto() }, obligatorios: ["nombre"],
  },
  {
    nombre: "provincias_renombrar", clase: "cambio", metodo: "PUT", ruta: "/provincias/{id}",
    requiere: { admin: true }, titulo: "Cambiar la provincia", boton: "Guardar cambios",
    descripcion: "Le cambia el nombre a una provincia.", campos: { id: entero("id de la provincia"), nombre: texto() }, obligatorios: ["nombre"],
    registro: { lista: "/provincias" },
  },
  {
    nombre: "auditoria_buscar", clase: "lectura", metodo: "GET", ruta: "/admin/auditoria",
    requiere: { admin: true }, titulo: "Mirando el historial",
    descripcion: "Quién hizo qué y cuándo en el sistema (auditoría, historial de cambios).",
    campos: { entidad: texto("Ej: orden_trabajo, cliente, factura"), entidad_id: entero(), page: pagina },
  },
  {
    nombre: "notificaciones_ver", clase: "lectura", metodo: "GET", ruta: "/notificaciones",
    requiere: {}, titulo: "Mirando los avisos", descripcion: "Avisos (notificaciones) de quien usa el sistema.",
    campos: { solo_no_leidas: siNo(), page: pagina },
  },
]

const POR_NOMBRE = new Map(ACCIONES.map((a) => [a.nombre, a]))
export const buscarAccion = (nombre: string) => POR_NOMBRE.get(nombre)

// ── Pantallas ────────────────────────────────────────────────────────────────

type Pantalla = { ruta: string; nombre: string; vista?: string; accion?: string; admin?: boolean; hoja?: boolean }

export const PANTALLAS: Record<string, Pantalla> = {
  inicio: { ruta: "/", nombre: "Inicio", vista: "panel" },
  clientes: { ruta: "/clientes", nombre: "Clientes", vista: "clientes" },
  cliente: { ruta: "/clientes/{id}", nombre: "la ficha del cliente", vista: "clientes" },
  ordenes: { ruta: "/ordenes", nombre: "Órdenes", vista: "ordenes" },
  orden: { ruta: "/ordenes/{id}", nombre: "la orden", vista: "ordenes" },
  orden_nueva: { ruta: "/ordenes/nueva", nombre: "la carga de una orden", accion: "ordenes:crear" },
  orden_editar: { ruta: "/ordenes/{id}/editar", nombre: "la edición de la orden", accion: "ordenes:editar" },
  planta: { ruta: "/planificacion", nombre: "el tablero de planta", vista: "ordenes" },
  presupuestos: { ruta: "/presupuestos", nombre: "Presupuestos", vista: "presupuestos" },
  facturas: { ruta: "/facturas", nombre: "Facturas", vista: "facturas" },
  cobranzas: { ruta: "/cobranzas", nombre: "Cobranzas", vista: "cobranzas" },
  stock: { ruta: "/stock", nombre: "Stock", vista: "stock" },
  remitos: { ruta: "/remitos", nombre: "Remitos", vista: "remitos" },
  reportes: { ruta: "/reportes", nombre: "Reportes", vista: "reportes" },
  trazabilidad: { ruta: "/trazabilidad", nombre: "Trazabilidad" },
  mi_perfil: { ruta: "/perfil", nombre: "Mi perfil" },
  usuarios: { ruta: "/admin/usuarios", nombre: "Usuarios", admin: true },
  roles: { ruta: "/admin/roles", nombre: "Roles y permisos", admin: true },
  razones_sociales: { ruta: "/admin/razones-sociales", nombre: "Razones sociales", admin: true },
  rubros: { ruta: "/admin/rubros", nombre: "Rubros", admin: true },
  envases: { ruta: "/admin/envases", nombre: "Envases", admin: true },
  maquinas: { ruta: "/admin/maquinas", nombre: "Máquinas", admin: true },
  calidad: { ruta: "/admin/calidad", nombre: "Calidad", admin: true },
  auditoria: { ruta: "/admin/auditoria", nombre: "Auditoría", admin: true },
  hoja_orden: { ruta: "/print/ordenes/{id}", nombre: "Abrir la hoja de la orden", vista: "ordenes", hoja: true },
  hoja_remito: { ruta: "/print/remitos/{id}", nombre: "Abrir la hoja del remito", vista: "remitos", hoja: true },
  hoja_presupuesto: { ruta: "/print/presupuestos/{id}", nombre: "Abrir la hoja del presupuesto", vista: "presupuestos", hoja: true },
}

// ── Permisos ─────────────────────────────────────────────────────────────────

export type Permisos = { admin: boolean; vistas: readonly string[]; acciones: readonly string[] }

export function permitido(r: { vista?: string; accion?: string; admin?: boolean }, p: Permisos): boolean {
  if (p.admin) return true
  if (r.admin) return false
  if (r.vista && !p.vistas.includes(r.vista)) return false
  if (r.accion && !p.acciones.includes(r.accion)) return false
  return true
}

/** Los `{id}` de una ruta. */
export const huecos = (ruta: string): string[] => [...ruta.matchAll(/\{(\w+)\}/g)].map((m) => m[1])

/** Todo lo que hay que mandar sí o sí: lo de la ruta más lo del cuerpo. */
export const obligatoriosDe = (a: Accion): string[] => [...new Set([...huecos(a.ruta), ...(a.obligatorios ?? [])])]
