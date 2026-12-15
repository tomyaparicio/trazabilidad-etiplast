"use client"

import Link from "next/link"
import { LogOut, UserRound } from "lucide-react"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { ThemeToggle } from "@/components/theme-toggle"
import {
  isGroup, useIsActive, useNavVisible, useSignOut,
  type NavEntry, type NavLeaf,
} from "@/components/nav/nav-items"

const rowBase =
  "flex min-h-12 w-full items-center gap-3 rounded-full px-4 text-base font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring"

function Row({ leaf, active, onNavigate }: { leaf: NavLeaf; active: boolean; onNavigate: () => void }) {
  const Icon = leaf.icon
  return (
    <Link
      href={leaf.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`${rowBase} ${active ? "bg-nav-on text-nav-on-foreground" : "text-foreground-2 hover:bg-subtle"}`}
    >
      {active ? (
        <span className="size-2 shrink-0 rounded-full bg-nav-dot" aria-hidden />
      ) : (
        <Icon className="size-5 shrink-0" strokeWidth={1.8} />
      )}
      <span className="truncate">{leaf.name}</span>
    </Link>
  )
}

function Section({
  entries, isActive, onNavigate,
}: { entries: NavEntry[]; isActive: (h: string) => boolean; onNavigate: () => void }) {
  return (
    <>
      {entries.map((e) =>
        isGroup(e) ? (
          <div key={e.group} className="mt-3">
            <p className="px-4 pb-1 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{e.group}</p>
            {e.items.map((l) => (
              <Row key={l.href} leaf={l} active={isActive(l.href)} onNavigate={onNavigate} />
            ))}
          </div>
        ) : (
          <Row key={e.href} leaf={e} active={isActive(e.href)} onNavigate={onNavigate} />
        ),
      )}
    </>
  )
}

export function NavSheet({
  open, onOpenChange, userName, userEmail,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  userName?: string
  userEmail?: string
}) {
  const { sections, adminSections, mas } = useNavVisible()
  const isActive = useIsActive()
  const signOut = useSignOut()
  const close = () => onOpenChange(false)
  // Trazabilidad (no gateada) vive en "Más" del top bar; acá va suelta al final.
  const traza = mas.filter((l) => l.href === "/trazabilidad")

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[88vw] gap-0 border-0 bg-background p-0 sm:max-w-sm">
        <SheetTitle className="sr-only">Menú de navegación</SheetTitle>
        <nav aria-label="Menú principal" className="flex-1 overflow-y-auto px-3 pb-4 pt-16">
          <Section entries={sections} isActive={isActive} onNavigate={close} />
          {traza.map((l) => (
            <Row key={l.href} leaf={l} active={isActive(l.href)} onNavigate={close} />
          ))}
          {adminSections.length > 0 && (
            <div className="mt-6 border-t border-border pt-4">
              <p className="px-4 pb-1 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Administración</p>
              <Section entries={adminSections} isActive={isActive} onNavigate={close} />
            </div>
          )}
        </nav>
        <div className="space-y-1 border-t border-border p-3">
          <div className="px-4 pb-1">
            <p className="truncate text-base font-bold text-foreground">{userName || userEmail?.split("@")[0]}</p>
            {userEmail && <p className="truncate text-sm text-foreground-2">{userEmail}</p>}
          </div>
          <Link href="/perfil" onClick={close} className={`${rowBase} text-foreground-2 hover:bg-subtle`}>
            <UserRound className="size-5 shrink-0" strokeWidth={1.8} />
            Mi perfil
          </Link>
          <div className="flex items-center gap-3 sm:hidden">
            <ThemeToggle className="size-12 rounded-full bg-card text-foreground-2 shadow-card hover:bg-card [&_svg]:size-5" />
            <span className="text-base font-semibold text-foreground-2">Cambiar tema</span>
          </div>
          <button
            type="button"
            onClick={() => { close(); void signOut() }}
            className={`${rowBase} text-foreground-2 hover:bg-subtle`}
          >
            <LogOut className="size-5 shrink-0" strokeWidth={1.8} />
            Cerrar sesión
          </button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
