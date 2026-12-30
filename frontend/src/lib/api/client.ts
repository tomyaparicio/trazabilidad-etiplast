"use client"

/**
 * Cliente API: usa el proxy /api/backend para enviar el token desde la cookie httpOnly.
 * Importar desde @/lib/api para usar las acciones centralizadas.
 */

import type {
  EtapaProduccion,
  Cliente, ClienteProducto, ClientesFiltros, ClientesListParams, ClientesListResponse, FotoEtiqueta,
  DashboardStats, DashboardFinanzas, Filtros,
  RazonSocial,
  UserAdmin, CreateUserRequest, UpdateUserRequest,
  OrdenTrabajo, OrdenesListResponse, OrdenesListParams, CreateOrdenRequest,
  Paginated, Maquina, Parametro,
  Presupuesto, StockItem, StockMovimiento, Remito, Factura, FacturasListResponse,
  Cobranza, CobranzasListParams, CobranzasListResponse, CobranzasResumen,
  QcPlantilla, QcRegistro, Notificacion, AuditEntry,
  RoleCatalogo, RolePermisos, MisPermisos, RoleInput,
  ReporteResumen, ReporteProduccion, ReporteTiempos, ReporteOrdenesSeries,
  ReporteClientesTop, ReporteStockResumen, Trazabilidad,
  ReporteEstimaciones, ReporteEsperas, EsperaAgrupacion, RehacerResponse,
  EscaneoEtapaRequest, EscaneoEtapaResponse, VolverEtapaRequest, VolverEtapaResponse, TableroProduccion, VersionProduccion,
} from "./types"
import type { RazonSocialSimilar } from "@/types/database"

const PROXY = "/api/backend"

function buildPath(path: string, params?: Record<string, string | number | undefined>): string {
  const base = path.startsWith("/api/") ? path.replace(/^\/api\//, "") : path
  if (!params) return `${PROXY}/${base}`
  const sp = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "") sp.set(k, String(v))
  })
  const q = sp.toString()
  return `${PROXY}/${base}${q ? `?${q}` : ""}`
}

/** El error del backend con su código HTTP. Mirar el texto para saber qué pasó
 *  es adivinar: el mismo 409 puede ser "ya existe con ese nombre exacto" o
 *  "parece la misma empresa, confirmá", y una pantalla necesita distinguirlos
 *  para ofrecer la confirmación. Sigue siendo un Error: quien sólo lee
 *  `.message` no se entera de nada. */
export class ApiError extends Error {
  /** El cuerpo JSON de la respuesta, si lo había: ahí viaja el `codigo` legible
   *  por máquina (p. ej. `requiere_confirmacion`) y sus datos. */
  constructor(message: string, readonly status: number, readonly body?: Record<string, unknown>) {
    super(message)
    this.name = "ApiError"
  }
}

async function request<T>(
  path: string,
  options?: Omit<RequestInit, "body"> & {
    method?: string; body?: object; params?: Record<string, string | number | undefined>
    /** Un archivo (foto o PDF) que viaja en bytes, con su tipo, en vez de JSON. */
    archivo?: Blob
  }
): Promise<T> {
  const { method = "GET", body, params, archivo, ...rest } = options || {}
  const url = params ? buildPath(path, params) : buildPath(path)
  const res = await fetch(url, {
    ...rest,
    method,
    credentials: "include",
    headers: {
      "Content-Type": archivo ? archivo.type : "application/json",
      ...(rest.headers as Record<string, string>),
    },
    ...(archivo
      ? { body: archivo }
      : body !== undefined && { body: JSON.stringify(body) }),
  })
  if (!res.ok) {
    if (res.status === 401) {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" })
      window.location.href = "/login?session=expired"
      throw new Error("Sesión expirada") // no alcanza: la página ya redirige
    }
    const text = await res.text()
    let msg = text || `Error ${res.status}`
    let cuerpo: Record<string, unknown> | undefined
    try {
      const json = JSON.parse(text)
      if (json && typeof json === "object") cuerpo = json
      if (json.detail) msg = typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail)
    } catch {
      /* usar text tal cual */
    }
    throw new ApiError(msg, res.status, cuerpo)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers genéricos
// ─────────────────────────────────────────────────────────────────────────────

export const get = <T>(path: string, params?: Record<string, string | number | undefined>) =>
  request<T>(path, { method: "GET", params })

export const post = <T>(path: string, body?: object) =>
  request<T>(path, { method: "POST", body })

export const put = <T>(path: string, body?: object) =>
  request<T>(path, { method: "PUT", body })

export const del = <T>(path: string) =>
  request<T>(path, { method: "DELETE" })

// ─────────────────────────────────────────────────────────────────────────────
// apiFetch (alias para request)
// ─────────────────────────────────────────────────────────────────────────────

export async function apiFetch<T>(
  path: string,
  options?: Omit<RequestInit, "body"> & { method?: string; body?: object }
): Promise<T> {
  const { method = "GET", body, ...rest } = options || {}
  return request<T>(path, { method, body, ...rest })
}

// ─────────────────────────────────────────────────────────────────────────────
// Acciones API
// ─────────────────────────────────────────────────────────────────────────────

export const api = {
  clientes: {
    list: (params?: ClientesListParams) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<ClientesListResponse>("/api/clientes", p)
    },
    get: (id: number) => get<Cliente>(`/api/clientes/${id}`),
    create: (data: object) => post<Cliente>("/api/clientes", data),
    update: (id: number, data: object) => put<Cliente>(`/api/clientes/${id}`, data),
    delete: (id: number) => del<void>(`/api/clientes/${id}`),
    /** Pone o cambia la foto de perfil de la marca (`foto` va en bytes, ya achicada). */
    subirFoto: (id: number, foto: Blob) =>
      request<{ foto_url: string }>(`/api/clientes/${id}/foto`, { method: "PUT", archivo: foto }),
    /** Descarga los clientes como .xlsx (planilla "Datos Clientes"): todos o los de los filtros. */
    exportExcel: async (filtros?: ClientesFiltros): Promise<void> => {
      const res = await fetch(buildPath("/api/clientes/export/excel", filtros), { credentials: "include" })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { detail?: string }).detail || `Error ${res.status}`)
      }
      // Nombre desde Content-Disposition (filename="...") con fallback.
      const disposition = res.headers.get("content-disposition") || ""
      const match = disposition.match(/filename="?([^";]+)"?/i)
      const filename = match?.[1] || "Datos Clientes Etiplast.xlsx"
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    },
  },
  dashboard: {
    stats: () => get<DashboardStats>("/api/dashboard/stats"),
    filtros: () => get<Filtros>("/api/dashboard/filtros"),
    /** Métricas financieras filtradas por período (sin params = histórico). */
    finanzas: (params?: { year?: number; month?: number }) =>
      get<DashboardFinanzas>("/api/dashboard/finanzas", params as Record<string, number | undefined>),
  },
  /** Auth (usa rutas Next.js locales + proxy para /me) */
  auth: {
    login: (email: string, password: string) =>
      fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        credentials: "include",
      }),
    logout: () =>
      fetch("/api/auth/logout", { method: "POST", credentials: "include" }),
    /** Datos del usuario autenticado (via route handler → backend /auth/me) */
    me: async (): Promise<UserAdmin> => {
      const res = await fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.detail || `Error ${res.status}`)
      }
      return res.json()
    },
  },
  /** Admin (gestión de usuarios y catálogos) */
  admin: {
    listUsers: () => get<UserAdmin[]>("/api/admin/usuarios"),
    createUser: (data: CreateUserRequest) => post<UserAdmin>("/api/admin/usuarios", data),
    updateUser: (id: number, data: UpdateUserRequest) => put<UserAdmin>(`/api/admin/usuarios/${id}`, data),
    /** El admin le pone una contraseña NUEVA (la vieja no se puede ver: es un hash). */
    setPassword: (id: number, password: string) =>
      put<UserAdmin>(`/api/admin/usuarios/${id}/password`, { password }),
    rubros: {
      list: () => get<{ id: number; nombre: string; cantidad_clientes: number }[]>("/api/admin/rubros"),
      create: (nombre: string) => post<{ id: number; nombre: string; cantidad_clientes: number }>("/api/admin/rubros", { nombre }),
      rename: (id: number, nombre: string) => put<{ id: number; nombre: string }>(`/api/admin/rubros/${id}`, { nombre }),
      delete: (id: number, moverA?: number) => del<{ ok: boolean }>(`/api/admin/rubros/${id}${moverA != null ? `?mover_a=${moverA}` : ""}`),
    },
    provincias: {
      list: () => get<{ id: number; nombre: string; cantidad_usos: number }[]>("/api/provincias"),
      create: (nombre: string) => post<{ id: number; nombre: string; cantidad_usos: number }>("/api/provincias", { nombre }),
      rename: (id: number, nombre: string) => put<{ id: number; nombre: string; cantidad_usos: number }>(`/api/provincias/${id}`, { nombre }),
      delete: (id: number) => del<{ ok: boolean }>(`/api/provincias/${id}`),
    },
    envases: {
      list: () => get<{ id: number; nombre: string; cantidad_productos: number }[]>("/api/admin/envases"),
      create: (nombre: string) => post<{ id: number; nombre: string; cantidad_productos: number }>("/api/admin/envases", { nombre }),
      rename: (id: number, nombre: string) => put<{ id: number; nombre: string }>(`/api/admin/envases/${id}`, { nombre }),
      delete: (id: number) => del<{ ok: boolean }>(`/api/admin/envases/${id}`),
    },
    maquinas: {
      list: (tipo?: string) => get<{ id: number; codigo: string; nombre: string; tipo: string; activa: boolean; ficha_colores: number | null; ficha_tipo: "film" | "autoadhesiva" | null }[]>("/api/admin/maquinas", tipo ? { tipo } : undefined),
      create: (data: { nombre: string; tipo?: string; ficha_colores?: number | null; ficha_tipo?: "film" | "autoadhesiva" | null }) => post<{ id: number; codigo: string; nombre: string; tipo: string; activa: boolean; ficha_colores: number | null; ficha_tipo: "film" | "autoadhesiva" | null }>("/api/admin/maquinas", data),
      update: (id: number, data: { nombre?: string; tipo?: string; activa?: boolean; ficha_colores?: number | null; ficha_tipo?: "film" | "autoadhesiva" | null }) => put<{ id: number; codigo: string; nombre: string; tipo: string; activa: boolean; ficha_colores: number | null; ficha_tipo: "film" | "autoadhesiva" | null }>(`/api/admin/maquinas/${id}`, data),
      /** Qué se lleva puesto borrarla: productos que la usan y pases de producción. */
      uso: (id: number) => get<{
        maquina: { id: number; codigo: string; nombre: string; tipo: string; activa: boolean; ficha_colores: number | null; ficha_tipo: "film" | "autoadhesiva" | null }
        productos: number
        pases: number
        destinos: { id: number; codigo: string; nombre: string; tipo: string; activa: boolean; ficha_colores: number | null; ficha_tipo: "film" | "autoadhesiva" | null }[]
      }>(`/api/admin/maquinas/${id}/uso`),
      /**
       * `reasignarA` es a qué máquina pasan los productos que usaban ésta. Sin
       * eso, el backend devuelve 409 si hay alguno: no se borra a ciegas.
       *
       * `dada_de_baja` en la respuesta significa que la máquina NO se eliminó
       * —tiene pases de producción y borrarla se llevaría la trazabilidad—,
       * sino que quedó inactiva.
       */
      delete: (id: number, reasignarA?: number | null) => del<{
        ok: boolean
        eliminada?: boolean
        dada_de_baja?: boolean
        pases?: number
        productos_reasignados?: number
      }>(`/api/admin/maquinas/${id}${reasignarA != null ? `?reasignar_a=${reasignarA}` : ""}`),
    },
    /** Auditoría del sistema (solo admin) */
    auditoria: {
      list: (params?: { entidad?: string; entidad_id?: number; user_id?: number; page?: number; per_page?: number }) => {
        const p = params as Record<string, string | number | undefined> | undefined
        return get<Paginated<AuditEntry> & { entidades?: string[] }>("/api/admin/auditoria", p)
      },
    },
    /** ABM de roles configurables (RBAC) — solo admin */
    roles: {
      list: () => get<{ data: RolePermisos[] }>("/api/admin/roles"),
      create: (data: RoleInput) => post<RolePermisos>("/api/admin/roles", data),
      update: (id: number, data: RoleInput) => put<RolePermisos>(`/api/admin/roles/${id}`, data),
      delete: (id: number) => del<void>(`/api/admin/roles/${id}`),
    },
  },
  /** Roles y permisos — catálogo (para la matriz) y permisos del usuario actual (para el gate) */
  roles: {
    catalogo: () => get<RoleCatalogo>("/api/roles/catalogo"),
    mias: () => get<MisPermisos>("/api/roles/mias"),
  },
  /** Razones Sociales (entidades legales que agrupan marcas) */
  razonessociales: {
    list: (params?: { search?: string; page?: number; per_page?: number }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<{ data: RazonSocial[]; total: number; page: number; per_page: number; total_pages: number }>("/api/razones-sociales", p)
    },
    get: (id: number) =>
      get<RazonSocial & {
        marcas: { id: number; id_cliente: number | null; marca: string | null }[]
        /** Documentos de sus marcas: lo que se perdería si se borran. */
        historial?: { ordenes: number; remitos: number; facturas: number; presupuestos: number }
      }>(`/api/razones-sociales/${id}`),
    /** Las que pueden ser la misma empresa, para preguntar ANTES de crear otra: el
     *  buscador filtra con ILIKE %texto%, así que escribiendo «Megaton SAS» la
     *  «Megaton» que ya existe no aparece y lo único que se ofrece es «Crear». */
    similares: (nombre: string, cuit?: string) =>
      get<RazonSocialSimilar[]>("/api/razones-sociales/similares", { nombre, cuit: cuit?.trim() || undefined }),
    /** `crear_igual`: el backend rechaza el mismo nombre normalizado salvo que el
     *  usuario, ya avisado, confirme que es otra empresa («X SA» y «X SRL»). */
    create: (data: { razon_social: string; crear_igual?: boolean; cuit?: string; numero?: number | null; domicilio?: string | null; localidad?: string | null; provincia?: string | null; pais?: string | null; telefono?: string | null; transporte?: string | null; transporte_domicilio?: string | null; transporte_localidad?: string | null }) =>
      post<RazonSocial>("/api/razones-sociales", data),
    update: (id: number, data: { razon_social?: string; cuit?: string; numero?: number | null; domicilio?: string | null; localidad?: string | null; provincia?: string | null; pais?: string | null; telefono?: string | null; transporte?: string | null; transporte_domicilio?: string | null; transporte_localidad?: string | null }) =>
      put<RazonSocial>(`/api/razones-sociales/${id}`, data),
    /** Si tiene marcas, hay que decir a dónde pasan: a una existente (`moverA`) o
     *  a una nueva que se crea al confirmar (`nueva`, con el N° de la borrada). */
    /** Si tiene marcas, hay que decir qué pasa con ellas: pasarlas a una existente
     *  (`moverA`), a una nueva que se crea al confirmar (`nueva`), dejarlas sin
     *  razón social (`marcas: "desvincular"`) o borrarlas (`marcas: "borrar"`). */
    delete: (id: number, opcion?: {
      moverA?: number; nueva?: string; marcas?: "desvincular" | "borrar"
      /** Para borrar marcas: lo que mostró el aviso, «id-id-id,ordenes,remitos,facturas,presupuestos»: QUÉ marcas, no sólo cuántas. */
      confirmado?: string
    }) => {
      const qs = new URLSearchParams()
      if (opcion?.moverA != null) qs.set("mover_a", String(opcion.moverA))
      if (opcion?.nueva) qs.set("nueva_razon_social", opcion.nueva)
      if (opcion?.marcas) qs.set("marcas", opcion.marcas)
      if (opcion?.confirmado) qs.set("confirmado", opcion.confirmado)
      const q = qs.toString()
      return del<{
        accion: "mover" | "desvincular" | "borrar" | null
        marcas: number
        destino: { id: number; razon_social: string; numero: number | null } | null
      }>(`/api/razones-sociales/${id}${q ? `?${q}` : ""}`)
    },
  },
  /** Productos de clientes (1:N) */
  productos: {
    create: (clienteId: number, data: object) =>
      post<ClienteProducto>(`/api/clientes/${clienteId}/productos`, data),
    update: (clienteId: number, productoId: number, data: object) =>
      put<ClienteProducto>(`/api/clientes/${clienteId}/productos/${productoId}`, data),
    delete: (clienteId: number, productoId: number) =>
      del<void>(`/api/clientes/${clienteId}/productos/${productoId}`),
    /** Fotos y PDF de la etiqueta de una presentación (guardados en Cloudflare R2). */
    fotos: {
      list: (clienteId: number, productoId: number) =>
        get<FotoEtiqueta[]>(`/api/clientes/${clienteId}/productos/${productoId}/fotos`),
      /** `archivo` va en bytes (foto ya achicada a JPG, o el PDF tal cual), no en JSON. */
      subir: (clienteId: number, productoId: number, archivo: Blob) =>
        request<FotoEtiqueta>(`/api/clientes/${clienteId}/productos/${productoId}/fotos`, {
          method: "POST", archivo,
        }),
      delete: (clienteId: number, productoId: number, fotoId: number) =>
        del<void>(`/api/clientes/${clienteId}/productos/${productoId}/fotos/${fotoId}`),
    },
  },
  /** Órdenes de Trabajo */
  ordenes: {
    list: (params?: OrdenesListParams) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<OrdenesListResponse>("/api/ordenes", p)
    },
    get: (id: number) => get<OrdenTrabajo>(`/api/ordenes/${id}`),
    create: (data: CreateOrdenRequest) => post<OrdenTrabajo>("/api/ordenes", data),
    update: (id: number, data: Partial<CreateOrdenRequest>) => put<OrdenTrabajo>(`/api/ordenes/${id}`, data),
    delete: (id: number) => del<void>(`/api/ordenes/${id}`),
    /**
     * El escaneo del QR: el operario registra que arranca una etapa en una
     * máquina. Es lo único que mueve el pedido por la planta.
     */
    escanearEtapa: (id: number, data: EscaneoEtapaRequest) =>
      post<EscaneoEtapaResponse>(`/api/ordenes/${id}/etapa`, data),
    /**
     * Marcha atrás de los escaneos, para cuando el operario tocó un paso de
     * más: la orden vuelve a una etapa que ya pasó y se borra todo lo cargado
     * después (pases, fechas, operarios y, si estaba cerrada, el cierre).
     */
    volverEtapa: (id: number, data: VolverEtapaRequest) =>
      post<VolverEtapaResponse>(`/api/ordenes/${id}/volver-etapa`, data),
    /**
     * El responsable deja constancia de que revisó las etapas cargadas (RF-11).
     * Sin esto el cierre se rechaza con 409, salvo que la orden no tenga
     * responsable asignado.
     */
    verificar: (id: number) => post<OrdenTrabajo>(`/api/ordenes/${id}/verificar`, {}),
    /** CU-04: el responsable devuelve una etapa al operario que la cargó. */
    devolver: (id: number, data: { etapa: EtapaProduccion; motivo: string }) =>
      post<OrdenTrabajo>(`/api/ordenes/${id}/devolver`, data),
    /** Marcha atrás: vuelve a trabar el cierre hasta que se verifique de nuevo. */
    desverificar: (id: number) => del<OrdenTrabajo>(`/api/ordenes/${id}/verificar`),
    /**
     * Marca la orden para rehacer y abre el retrabajo (RF-16). NO reabre la
     * original: devuelve las dos órdenes, la que falló —con su producción
     * intacta— y la nueva, que hereda la especificación.
     */
    rehacer: (id: number, motivo: string) =>
      post<RehacerResponse>(`/api/ordenes/${id}/rehacer`, { motivo }),
  },
  /** Tablero de planta: qué hay en cada máquina, en vivo */
  produccion: {
    tablero: () => get<TableroProduccion>("/api/produccion/tablero"),
    /**
     * El pulso del tablero: una consulta barata para saber si hay algo nuevo.
     *
     * Se pide cada 3 s. El tablero completo son 7+ consultas, así que pedirlo a
     * esa frecuencia no se puede; pedir esto y el tablero sólo cuando `v`
     * cambia baja la latencia del escaneo de 15 s a 3 s haciendo MENOS trabajo
     * que el refresco ciego de 15 s que había antes.
     */
    version: () => get<VersionProduccion>("/api/produccion/version"),
  },
  /** Presupuestos */
  presupuestos: {
    list: (params?: { page?: number; per_page?: number; estado?: string; cliente_id?: number; search?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<Paginated<Presupuesto>>("/api/presupuestos", p)
    },
    get: (id: number) => get<Presupuesto>(`/api/presupuestos/${id}`),
    create: (data: object) => post<Presupuesto>("/api/presupuestos", data),
    update: (id: number, data: object) => put<Presupuesto>(`/api/presupuestos/${id}`, data),
    delete: (id: number) => del<void>(`/api/presupuestos/${id}`),
    /** Convierte un presupuesto aprobado en una orden de trabajo (borrador) */
    convertir: (id: number) => post<Presupuesto>(`/api/presupuestos/${id}/convertir`),
  },
  /** Stock (materias primas, producto terminado, insumos) */
  stock: {
    list: (params?: { tipo?: string; categoria?: string; search?: string; bajo_minimo?: boolean; page?: number; per_page?: number }) => {
      const { bajo_minimo, ...rest } = params || {}
      const p: Record<string, string | number | undefined> = { ...rest }
      if (bajo_minimo) p.bajo_minimo = "true"
      return get<Paginated<StockItem>>("/api/stock", p)
    },
    create: (data: object) => post<StockItem>("/api/stock", data),
    update: (id: number, data: object) => put<StockItem>(`/api/stock/${id}`, data),
    delete: (id: number) => del<void>(`/api/stock/${id}`),
    /** Kardex de movimientos de un ítem */
    movimientos: (id: number, params?: { page?: number; per_page?: number }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<Paginated<StockMovimiento>>(`/api/stock/${id}/movimientos`, p)
    },
    crearMovimiento: (id: number, data: object) => post<StockMovimiento>(`/api/stock/${id}/movimientos`, data),
    /** Ítems con stock por debajo del mínimo */
    alertas: () => get<StockItem[]>("/api/stock/alertas"),
  },
  /** Remitos de entrega (no fiscales) */
  remitos: {
    list: (params?: { page?: number; per_page?: number; estado?: string; cliente_id?: number; search?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<Paginated<Remito>>("/api/remitos", p)
    },
    get: (id: number) => get<Remito>(`/api/remitos/${id}`),
    create: (data: object) => post<Remito>("/api/remitos", data),
    update: (id: number, data: object) => put<Remito>(`/api/remitos/${id}`, data),
    delete: (id: number) => del<void>(`/api/remitos/${id}`),
    /** Despacha el remito (registra egresos de stock vinculados) */
    despachar: (id: number) => post<Remito>(`/api/remitos/${id}/despachar`),
  },
  /** Trazabilidad por lote (bobinas → OT → remito → cliente) */
  trazabilidad: {
    porLote: (lote: string) => get<Trazabilidad>("/api/trazabilidad", { lote }),
  },
  /** Facturas emitidas — alimentan el tab Administrativo del dashboard */
  facturas: {
    list: (params?: { page?: number; per_page?: number; estado?: string; cliente_id?: number; year?: number; month?: number; search?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<FacturasListResponse>("/api/facturas", p)
    },
    get: (id: number) => get<Factura>(`/api/facturas/${id}`),
    create: (data: object) => post<Factura>("/api/facturas", data),
    update: (id: number, data: object) => put<Factura>(`/api/facturas/${id}`, data),
    delete: (id: number) => del<void>(`/api/facturas/${id}`),
  },
  /**
   * Cobranzas: el acto de RECIBIR la plata, aguas abajo de la factura.
   *
   * Vive aparte de `facturas` a propósito: la factura va a tener que
   * reescribirse cuando entre ARCA (numeración y CAE asignados por el fisco,
   * inmutabilidad), y la cobranza le da lo mismo de dónde salió el
   * comprobante. Además el cheque es plata CON FECHA: `resumen` separa lo que
   * ya entró de lo que todavía es una promesa.
   */
  cobranzas: {
    list: (params?: CobranzasListParams) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<CobranzasListResponse>("/api/cobranzas", p)
    },
    create: (data: object) => post<Cobranza>("/api/cobranzas", data),
    update: (id: number, data: object) => put<Cobranza>(`/api/cobranzas/${id}`, data),
    delete: (id: number) => del<void>(`/api/cobranzas/${id}`),
    /** Los números del panel, calculados en SQL por el backend. */
    resumen: () => get<CobranzasResumen>("/api/cobranzas/resumen"),
  },
  /** Control de calidad */
  calidad: {
    plantillas: {
      list: () => get<QcPlantilla[]>("/api/calidad/plantillas"),
      create: (data: object) => post<QcPlantilla>("/api/calidad/plantillas", data),
      update: (id: number, data: object) => put<QcPlantilla>(`/api/calidad/plantillas/${id}`, data),
      delete: (id: number) => del<void>(`/api/calidad/plantillas/${id}`),
    },
    /** Registros QC de una orden de trabajo */
    registros: (ordenId: number) => get<QcRegistro[]>(`/api/ordenes/${ordenId}/calidad`),
    crearRegistro: (ordenId: number, data: object) => post<QcRegistro>(`/api/ordenes/${ordenId}/calidad`, data),
  },
  /** Reportes y KPIs */
  reportes: {
    resumen: (params?: { desde?: string; hasta?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<ReporteResumen>("/api/reportes/resumen", p)
    },
    produccion: (params?: { desde?: string; hasta?: string; agrupar?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<ReporteProduccion>("/api/reportes/produccion", p)
    },
    tiempos: (params?: { desde?: string; hasta?: string }) => {
      const p = params as Record<string, string | number | undefined> | undefined
      return get<ReporteTiempos>("/api/reportes/tiempos", p)
    },
    ordenesSeries: (meses?: number) =>
      get<ReporteOrdenesSeries>("/api/reportes/ordenes-series", meses != null ? { meses } : undefined),
    clientesTop: (limit?: number) =>
      get<ReporteClientesTop>("/api/reportes/clientes-top", limit != null ? { limit } : undefined),
    stockResumen: () => get<ReporteStockResumen>("/api/reportes/stock-resumen"),
    /** Fecha estimada de fin y atraso proyectado por orden abierta (RF-13 · RF-14). */
    estimaciones: (desde?: string, hasta?: string) => {
      const p: Record<string, string | undefined> = { desde, hasta }
      return get<ReporteEstimaciones>("/api/reportes/estimaciones", p)
    },
    /** Esperas acumuladas y cuello de botella por etapa, máquina o mes (RF-15). */
    esperas: (agrupar: EsperaAgrupacion = "etapa", desde?: string, hasta?: string) => {
      const p: Record<string, string | undefined> = { agrupar, desde, hasta }
      return get<ReporteEsperas>("/api/reportes/esperas", p)
    },
  },
  /** Notificaciones del usuario autenticado */
  notificaciones: {
    list: (params?: { solo_no_leidas?: boolean; page?: number; per_page?: number }) => {
      const { solo_no_leidas, ...rest } = params || {}
      const p: Record<string, string | number | undefined> = { ...rest }
      if (solo_no_leidas) p.solo_no_leidas = "true"
      return get<Paginated<Notificacion>>("/api/notificaciones", p)
    },
    count: () => get<{ count: number }>("/api/notificaciones/count"),
    leer: (id: number) => post<{ ok: boolean }>(`/api/notificaciones/${id}/leer`),
    leerTodas: () => post<{ ok: boolean }>("/api/notificaciones/leer-todas"),
  },
  /** Máquinas activas (cualquier usuario autenticado) */
  maquinas: {
    list: () => get<Maquina[]>("/api/maquinas"),
  },
  /** Parámetros de producción vigentes (cualquier usuario autenticado). */
  parametros: {
    list: () => get<Parametro[]>("/api/parametros"),
    /** Sólo admin. El backend valida los límites y deja el cambio en la auditoría. */
    update: (clave: string, valor: number) =>
      put<Parametro>(`/api/admin/parametros/${clave}`, { valor }),
  },
}
