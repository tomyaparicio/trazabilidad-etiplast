import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full text-base font-semibold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        // Azul de marca (#292D96 claro / #4F55E0 oscuro).
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-bad-soft text-bad hover:bg-bad/20",
        // Blanca sobre el fondo de la página (con sombra de tarjeta); en
        // oscuro y sobre tarjetas se sostiene con el borde suave.
        outline:
          "border border-border bg-card text-foreground shadow-card hover:bg-subtle",
        secondary: "bg-subtle text-foreground hover:bg-accent",
        // Azul suave: acción secundaria con color (ej. «Ver detalle»).
        soft: "bg-lila-soft text-lila hover:bg-lila-soft/70",
        ghost: "text-foreground-2 hover:bg-subtle hover:text-foreground",
        link: "rounded-md text-lila underline-offset-4 hover:underline",
      },
      size: {
        default: "h-12 px-6 has-[>svg]:px-5",
        xs: "h-8 gap-1.5 px-3 text-sm has-[>svg]:px-2.5 [&_svg:not([class*='size-'])]:size-4",
        sm: "h-10 gap-1.5 px-4 text-[0.9375rem] has-[>svg]:px-3.5 [&_svg:not([class*='size-'])]:size-[1.125rem]",
        lg: "h-[3.25rem] px-7 has-[>svg]:px-6",
        icon: "size-12",
        "icon-xs": "size-8 [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-10 [&_svg:not([class*='size-'])]:size-[1.125rem]",
        "icon-lg": "size-[3.25rem]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
