import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-[color,background-color,border-color,transform,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app-bg disabled:pointer-events-none disabled:opacity-45 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-app-accent-fill text-white shadow-sm hover:bg-app-accent-fill/90",
        destructive:
          "bg-app-danger text-white shadow-sm hover:bg-app-danger/90",
        outline:
          "border border-app-separator/45 bg-app-surface text-app-fg shadow-sm hover:bg-app-fg/[0.06]",
        secondary:
          "bg-app-fg/[0.08] text-app-fg shadow-sm hover:bg-app-fg/[0.12]",
        ghost: "text-app-secondary hover:bg-app-fg/[0.07] hover:text-app-fg",
        link: "text-app-accent underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 px-4 py-2 md:h-9",
        sm: "h-10 rounded-lg px-3 text-xs md:h-8",
        lg: "h-12 rounded-xl px-8 md:h-10",
        icon: "h-11 w-11 p-0 md:h-9 md:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(/**
 * @param {React.ComponentPropsWithoutRef<'button'> & import('class-variance-authority').VariantProps<typeof buttonVariants> & { asChild?: boolean }} props
 * @param {React.ForwardedRef<HTMLButtonElement>} ref
 */ ({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    (<Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props} />)
  );
})
Button.displayName = "Button"

export { Button, buttonVariants }
