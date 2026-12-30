"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { api } from "@/lib/api"
import type { ClientesFiltros } from "@/lib/api/types"
import type { Cliente, Filtros } from "@/types/database"

const PER_PAGE = 10
const EMPTY_FILTROS: Filtros = {
  rubros: [], provincias: [], envases: [], razones_sociales: [],
  laminas: [], ubicaciones: [], altos: [], cilindros: [],
}
export type SortDir = "asc" | "desc"

/** Centinela del filtro de razón social: pide los clientes que NO tienen ninguna. */
export const SIN_RAZON_SOCIAL = "__sin__"

/**
 * Toda la lógica de datos de Clientes en un solo lugar: fetch, filtros (con
 * búsqueda debounced), paginación, orden, loading/error y las mutaciones
 * optimistas. La UI (view/table/filters) solo consume lo que devuelve.
 */
export function useClientes() {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [filtros, setFiltros] = useState<Filtros>(EMPTY_FILTROS)
  const [search, setSearchState] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [rubro, setRubroState] = useState("")
  const [provincia, setProvinciaState] = useState("")
  const [razonSocial, setRazonSocialState] = useState("")
  // Salen de las ÓRDENES del cliente: él no guarda ni fecha ni responsable.
  const [anio, setAnioState] = useState("")
  const [mes, setMesState] = useState("")
  const [responsable, setResponsableState] = useState("")
  const [page, setPage] = useState(1)
  const [sortBy, setSortBy] = useState("marca")
  const [sortDir, setSortDir] = useState<SortDir>("asc")
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Número del último pedido de la lista. Si se cambia un filtro mientras otro
  // pedido sigue en viaje, la respuesta vieja llega tarde y no debe pisar la
  // nueva: sólo se usa la del último pedido.
  const ultimoPedido = useRef(0)

  // Catálogos de filtros (una vez)
  useEffect(() => {
    api.dashboard.filtros().then(setFiltros).catch(() => {})
  }, [])

  // Búsqueda con debounce → resetea a la página 1
  useEffect(() => {
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => clearTimeout(debounceRef.current)
  }, [search])

  // Lo que se está viendo. Lo usan la lista y el Excel, para que coincidan.
  const activos = useMemo<ClientesFiltros>(() => ({
    search: debouncedSearch.trim() || undefined,
    rubro: rubro || undefined,
    provincia: provincia || undefined,
    razon_social: razonSocial || undefined,
    year: Number(anio) || undefined,
    month: Number(mes) || undefined,
    responsable_id: Number(responsable) || undefined,
  }), [debouncedSearch, rubro, provincia, razonSocial, anio, mes, responsable])

  const fetchClientes = useCallback(async () => {
    const pedido = ++ultimoPedido.current
    setLoading(true)
    setError(false)
    try {
      const res = await api.clientes.list({
        page,
        per_page: PER_PAGE,
        ...activos,
        sort_by: sortBy,
        sort_dir: sortDir,
      })
      if (pedido !== ultimoPedido.current) return
      setClientes((res.data as Cliente[]) ?? [])
      setTotal(res.total ?? 0)
    } catch {
      if (pedido === ultimoPedido.current) setError(true)
    } finally {
      if (pedido === ultimoPedido.current) setLoading(false)
    }
  }, [page, activos, sortBy, sortDir])

  useEffect(() => {
    fetchClientes()
  }, [fetchClientes])

  // Setters de filtro que resetean la paginación
  const setSearch = useCallback((v: string) => setSearchState(v), [])
  const setRubro = useCallback((v: string) => { setRubroState(v); setPage(1) }, [])
  const setProvincia = useCallback((v: string) => { setProvinciaState(v); setPage(1) }, [])
  const setRazonSocial = useCallback((v: string) => { setRazonSocialState(v); setPage(1) }, [])
  // Un mes suelto juntaría los marzos de todos los años: sin año se va también.
  const setAnio = useCallback((v: string) => { setAnioState(v); if (!v) setMesState(""); setPage(1) }, [])
  // Y elegir el mes primero pone solo el último año con órdenes.
  const ultimoAnio = filtros.anios_ordenes?.[0]
  const setMes = useCallback((v: string) => {
    setMesState(v)
    if (v && ultimoAnio) setAnioState((a) => a || String(ultimoAnio))
    setPage(1)
  }, [ultimoAnio])
  const setResponsable = useCallback((v: string) => { setResponsableState(v); setPage(1) }, [])
  const clearFilters = useCallback(() => {
    setSearchState(""); setRubroState(""); setProvinciaState(""); setRazonSocialState("")
    setAnioState(""); setMesState(""); setResponsableState(""); setPage(1)
  }, [])

  const toggleSort = useCallback((key: string) => {
    setSortDir((prevDir) => (key === sortBy ? (prevDir === "asc" ? "desc" : "asc") : "asc"))
    setSortBy(key)
    setPage(1)
  }, [sortBy])

  // Mutaciones optimistas (la tabla refleja el cambio sin recargar)
  const onCreated = useCallback((c: Cliente) => { setClientes((p) => [c, ...p]); setTotal((t) => t + 1) }, [])
  const onUpdated = useCallback((c: Cliente) => setClientes((p) => p.map((x) => (x.id === c.id ? c : x))), [])
  const onDeleted = useCallback((id: number) => {
    setClientes((p) => p.filter((x) => x.id !== id))
    setTotal((t) => Math.max(0, t - 1))
  }, [])

  return {
    clientes, total, loading, error, filtros, perPage: PER_PAGE,
    search, setSearch, rubro, setRubro, provincia, setProvincia,
    razonSocial, setRazonSocial,
    anio, setAnio, mes, setMes, responsable, setResponsable,
    activos, clearFilters,
    hasFilters: Boolean(search || rubro || provincia || razonSocial || anio || mes || responsable),
    page, setPage, sortBy, sortDir, toggleSort,
    refetch: fetchClientes, onCreated, onUpdated, onDeleted,
  }
}
