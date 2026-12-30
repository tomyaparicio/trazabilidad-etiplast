import { cookies } from "next/headers"

import { COOKIE_SESION, leerSesion } from "./sesion"

export async function apiFetchServer<T>(
  path: string,
  options?: Omit<RequestInit, "body"> & { method?: string; body?: object }
): Promise<T> {
  const sesion = leerSesion((await cookies()).get(COOKIE_SESION)?.value)
  if (!sesion) throw new Error("No hay sesión activa")
  const { method = "GET", body, ...rest } = options || {}
  const res = await fetch(`${sesion.api}${path}`, {
    ...rest,
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sesion.token}`, ...rest.headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    cache: "no-store",
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `Error ${res.status}`)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}
