import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

// Chip del mockup: 30px de alto, 14px semibold, sin borde, colores "soft".
const badgeVariants = cva(
  "inline-flex h-[1.875rem] w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full border-0 px-3 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive [&>svg]:pointer-events-none [&>svg]:size-3.5",
  {
    variants: {
      variant: {
        // Estados semánticos (los de las pantallas del rediseño).
        ok: "bg-ok-soft text-ok",
        warn: "bg-warn-soft text-warn",
        bad: "bg-bad-soft text-bad",
        info: "bg-info-soft text-info",
        neutral: "bg-neutral-soft text-neutral",
        /** Sólido lila: el estado "activo / lleno". */
        lleno: "bg-lila text-card",
        // Alias de los nombres viejos de shadcn.
        default: "bg-info-soft text-info",
        secondary: "bg-neutral-soft text-neutral",
        destructive: "bg-bad-soft text-bad",
        outline: "bg-neutral-soft text-neutral",
        ghost: "text-foreground-2 [a&]:hover:bg-subtle",
        link: "text-lila underline-offset-4 [a&]:hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
