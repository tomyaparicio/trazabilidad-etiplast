"use client"

import { usePathname } from "next/navigation"
import {
  LayoutDashboard, Users, Shield, ShieldCheck, ClipboardList, Building2, Tag, Package, Cog,
  FileText, Boxes, Truck, BarChart3, ClipboardCheck, ScrollText, Receipt, HandCoins,
  Briefcase, Factory, Warehouse, Library, Activity, MapPin,
} from "lucide-react"
import { api } from "@/lib/api"
import { usePermisos } from "@/components/permisos-provider"

// Estructura del menú: ítems sueltos o carpetas (grupos).
// `vista`: clave del catálogo RBAC — el ítem se muestra solo si el rol la tiene.
export type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>
export type NavLeaf = { name: string; href: string; icon: IconType; vista?: string }
export type NavGroupDef = { group: string; icon: IconType; items: NavLeaf[] }
export type NavEntry = NavLeaf | NavGroupDef
export const isGroup = (e: NavEntry): e is NavGroupDef => "group" in e

/** Menú completo agrupado (lo usa el panel lateral en pantallas chicas). */
export const menu: NavEntry[] = [
  { name: "Panel de Control", href: "/", icon: LayoutDashboard, vista: "panel" },
  { group: "Comercial", icon: Briefcase, items: [
    { name: "Clientes", href: "/clientes", icon: Users, vista: "clientes" },
    { name: "Presupuestos", href: "/presupuestos", icon: FileText, vista: "presupuestos" },
    { name: "Facturas", href: "/facturas", icon: Receipt, vista: "facturas" },
    { name: "Cobranzas", href: "/cobranzas", icon: HandCoins, vista: "cobranzas" },
  ] },
  { group: "Producción", icon: Factory, items: [
    { name: "Órdenes de Trabajo", href: "/ordenes", icon: ClipboardList, vista: "ordenes" },
    { name: "Tablero de planta", href: "/planificacion", icon: Factory, vista: "planificacion" },
  ] },
  { group: "Inventario", icon: Warehouse, items: [
    { name: "Stock", href: "/stock", icon: Boxes, vista: "stock" },
    { name: "Remitos", href: "/remitos", icon: Truck, vista: "remitos" },
  ] },
  { name: "Reportes", href: "/reportes", icon: BarChart3, vista: "reportes" },
]

export const adminMenu: NavEntry[] = [
  { name: "Usuarios", href: "/admin/usuarios", icon: Shield },
  { name: "Roles y permisos", href: "/admin/roles", icon: ShieldCheck },
  { group: "Catálogos", icon: Library, items: [
    { name: "Razones Sociales", href: "/admin/razones-sociales", icon: Building2 },
    { name: "Rubros", href: "/admin/rubros", icon: Tag },
    { name: "Envases", href: "/admin/envases", icon: Package },
    { name: "Provincias", href: "/admin/provincias", icon: MapPin },
    { name: "Máquinas", href: "/admin/maquinas", icon: Cog },
  ] },
  { name: "Calidad", href: "/admin/calidad", icon: ClipboardCheck },
  { name: "Auditoría", href: "/admin/auditoria", icon: ScrollText },
]

/** Trazabilidad no está gateada por vista (igual que hoy en el dock). */
export const trazabilidad: NavLeaf = { name: "Trazabilidad", href: "/trazabilidad", icon: Activity }

// Ítems de la píldora del top bar (mismas `vista` que el menú).
export const pillItems: NavLeaf[] = [
  { name: "Inicio", href: "/", icon: LayoutDashboard, vista: "panel" },
  { name: "Clientes", href: "/clientes", icon: Users, vista: "clientes" },
  { name: "Órdenes", href: "/ordenes", icon: ClipboardList, vista: "ordenes" },
  { name: "Tablero", href: "/planificacion", icon: Factory, vista: "planificacion" },
  { name: "Stock", href: "/stock", icon: Boxes, vista: "stock" },
  { name: "Facturas", href: "/facturas", icon: Receipt, vista: "facturas" },
]

// Contenido del desplegable "Más".
export const masItems: NavLeaf[] = [
  { name: "Presupuestos", href: "/presupuestos", icon: FileText, vista: "presupuestos" },
  { name: "Cobranzas", href: "/cobranzas", icon: HandCoins, vista: "cobranzas" },
  { name: "Remitos", href: "/remitos", icon: Truck, vista: "remitos" },
  { name: "Reportes", href: "/reportes", icon: BarChart3, vista: "reportes" },
  trazabilidad,
]

/** Aplana carpetas a una lista de hojas. */
export const flatten = (entries: NavEntry[]): NavLeaf[] =>
  entries.flatMap((e) => (isGroup(e) ? e.items : [e]))

export const isActivePath = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href)

/**
 * Visibilidad del menú — MISMAS reglas que el sidebar anterior:
 *  - hoja con `vista` → sólo si `canVer(vista)`; sin `vista` → siempre.
 *  - carpetas del menú → se filtran sus hojas; si queda vacía no se muestra.
 *  - Administración → sólo si `isAdmin`, sin filtrar por vista. Menos «Roles y
 *    permisos», que se concede por permiso: un rol con esa vista ve esa entrada.
 */
export function useNavVisible() {
  const { canVer, isAdmin } = usePermisos()
  const canSee = (l: NavLeaf) => !l.vista || canVer(l.vista)

  const filterEntries = (entries: NavEntry[]): NavEntry[] =>
    entries.flatMap<NavEntry>((e) => {
      if (isGroup(e)) {
        const items = e.items.filter(canSee)
        return items.length ? [{ ...e, items }] : []
      }
      return canSee(e) ? [e] : []
    })

  const pill = pillItems.filter(canSee)
  const mas = masItems.filter(canSee)
  const adminSections = isAdmin ? adminMenu
    : canVer("roles") ? adminMenu.filter((e) => !isGroup(e) && e.href === "/admin/roles") : []
  return {
    isAdmin,
    pill,
    mas,
    admin: flatten(adminSections),
    /** Menú agrupado visible (para el panel lateral). */
    sections: filterEntries(menu),
    /** Administración agrupada. */
    adminSections,
  }
}

/** Cierre de sesión: igual que el pie del sidebar anterior. */
export function useSignOut() {
  return async () => {
    try {
      await api.auth.logout()
    } catch {
      // Si el servidor no responde, igual cerramos la sesión en el cliente
    }
    // Recarga completa: la pantalla de entrada es del sistema real, otra versión.
    window.location.assign("/login")
  }
}

export function useIsActive() {
  const pathname = usePathname()
  return (href: string) => isActivePath(pathname, href)
}
