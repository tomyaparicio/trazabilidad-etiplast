"use client"

import { LogoMark } from "@/components/logo-mark"
import Link from "next/link"
import { ChevronDown, LayoutGrid, LogOut, Menu, UserRound } from "lucide-react"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ThemeToggle } from "@/components/theme-toggle"
import { NotificationCenter } from "@/components/notification-center"
import { NavSheet } from "@/components/nav/nav-sheet"
import { BusquedaBarra } from "@/components/busqueda-barra"
import { AccesorioSeguro } from "@/components/accesorio-seguro"
import { useIsActive, useNavVisible, useSignOut, type NavLeaf } from "@/components/nav/nav-items"

const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
// Sin "display" en la base: si llevara inline-flex, le ganaría a `hidden` en
// las variantes responsive (mismo nivel de especificidad, sale último en el CSS).
const roundBtn =
  `relative size-11 shrink-0 items-center sm:size-12 justify-center rounded-full bg-card text-foreground-2 shadow-card transition-colors hover:text-foreground ${ring}`
const pillItem =
  `inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold transition-colors ${ring}`
const pillOn = "bg-nav-on text-nav-on-foreground"
const pillOff = "text-foreground-2 hover:text-foreground"

interface TopNavProps {
  userName?: string
  userEmail?: string
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
}

function PillLink({ leaf, active }: { leaf: NavLeaf; active: boolean }) {
  return (
    <Link
      href={leaf.href}
      aria-current={active ? "page" : undefined}
      className={`${pillItem} ${active ? pillOn : pillOff}`}
    >
      <leaf.icon className="size-[1.125rem] shrink-0" strokeWidth={2} aria-hidden />
      {leaf.name}
    </Link>
  )
}

const menuItem = "min-h-11 cursor-pointer gap-3 rounded-xl px-3 text-[0.9375rem] font-semibold [&_svg:not([class*='size-'])]:size-5"

function MenuLeaf({ leaf, active }: { leaf: NavLeaf; active: boolean }) {
  const Icon = leaf.icon
  return (
    <DropdownMenuItem asChild className={`${menuItem} ${active ? "bg-subtle text-foreground" : ""}`}>
      <Link href={leaf.href} aria-current={active ? "page" : undefined}>
        <Icon strokeWidth={1.8} />
        {leaf.name}
      </Link>
    </DropdownMenuItem>
  )
}

export function TopNav({ userName, userEmail, menuOpen, onMenuOpenChange }: TopNavProps) {
  const { pill, mas, admin } = useNavVisible()
  const isActive = useIsActive()
  const signOut = useSignOut()

  const displayName = userName || userEmail?.split("@")[0] || "Usuario"
  const initial = (userName || userEmail)?.[0]?.toUpperCase() || "U"

  const masActive = [...mas, ...admin].some((l) => isActive(l.href))
  const hasMas = mas.length > 0 || admin.length > 0

  return (
    <header className="relative z-20 shrink-0 bg-background px-4 pt-3 sm:px-8 lg:px-12 min-[87.5rem]:px-[4.375rem]">
      {/* Celular: cuatro botones redondos de 44px al lado del logo, sin espacio de sobra entre bloques. */}
      {/* relative: debajo de xl la búsqueda se abre encima de esta fila. */}
      <div className="relative mx-auto flex h-16 w-full max-w-[1840px] items-center gap-0 sm:gap-3.5">
        {/* Marca */}
        <Link href="/" aria-label="Etiplast — inicio" className={`flex shrink-0 items-center gap-2.5 rounded-full ${ring}`}>
          <LogoMark className="size-10 text-brand dark:text-white" />
          <span className="font-brand text-xl font-bold lowercase leading-none text-foreground max-[22.5rem]:hidden sm:text-2xl">etiplast</span>
        </Link>

        <div className="flex-1" />

        {/* Píldora (desktop) */}
        <nav
          aria-label="Navegación principal"
          className="hidden items-center gap-0.5 rounded-full bg-card p-[0.3125rem] shadow-card xl:flex"
        >
          {pill.map((l) => (
            <PillLink key={l.href} leaf={l} active={isActive(l.href)} />
          ))}
          {hasMas && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={`${pillItem} ${masActive ? pillOn : pillOff}`}
                aria-label="Más secciones"
              >
                <LayoutGrid className="size-[1.125rem] shrink-0" strokeWidth={2} aria-hidden />
                Más
                <ChevronDown className="size-4" strokeWidth={2.2} aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={10} className="w-64 rounded-2xl p-2 shadow-card">
                {mas.map((l) => <MenuLeaf key={l.href} leaf={l} active={isActive(l.href)} />)}
                {admin.length > 0 && (
                  <>
                    {mas.length > 0 && <DropdownMenuSeparator className="my-2" />}
                    <DropdownMenuLabel className="px-3 pb-1 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Administración
                    </DropdownMenuLabel>
                    {admin.map((l) => <MenuLeaf key={l.href} leaf={l} active={isActive(l.href)} />)}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>

        <div className="flex-1" />

        {/* Botones redondos */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3.5">
          {/* Aislada: si la búsqueda se rompe, desaparece sola y la barra sigue. */}
          <AccesorioSeguro nombre="búsqueda de la barra"><BusquedaBarra botonClassName={roundBtn} /></AccesorioSeguro>

          <NotificationCenter />

          <ThemeToggle className="hidden size-12 rounded-full bg-card text-foreground-2 shadow-card hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex [&_svg]:size-5" />

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Mi cuenta"
              className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[#292D96] sm:size-12 text-[0.9375rem] font-bold text-white ${ring}`}
            >
              {initial}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={10} className="w-64 rounded-2xl p-2 shadow-card">
              <DropdownMenuLabel className="px-3 py-2">
                <p className="truncate text-base font-bold text-foreground">{displayName}</p>
                {userEmail && <p className="truncate text-sm font-normal text-foreground-2">{userEmail}</p>}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className={menuItem}>
                <Link href="/perfil"><UserRound strokeWidth={1.8} />Mi perfil</Link>
              </DropdownMenuItem>
              <DropdownMenuItem className={menuItem} onSelect={() => { void signOut() }}>
                <LogOut strokeWidth={1.8} />Cerrar sesión
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Hamburguesa: debajo de xl */}
          <button
            type="button"
            onClick={() => onMenuOpenChange(true)}
            aria-label="Abrir menú"
            className={`${roundBtn} inline-flex xl:hidden`}
          >
            <Menu className="size-5" strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <NavSheet open={menuOpen} onOpenChange={onMenuOpenChange} userName={userName} userEmail={userEmail} />
    </header>
  )
}
