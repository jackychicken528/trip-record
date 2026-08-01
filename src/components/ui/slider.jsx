// @ts-nocheck
// Legacy shadcn JavaScript wrapper: Radix runtime props are wider than checkJs infers.
import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { cn } from "@/lib/utils"

const Slider = React.forwardRef(({ className, ...props }, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    className={cn(
      "relative flex h-11 w-full touch-none select-none items-center focus-within:outline-none md:h-9",
      className
    )}
    {...props}>
    <SliderPrimitive.Track
      className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-app-separator/55">
      <SliderPrimitive.Range className="absolute h-full bg-app-accent-fill" />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb
      className="block h-7 w-7 rounded-full border border-app-separator/35 bg-white shadow-md transition-[box-shadow,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-accent focus-visible:ring-offset-2 focus-visible:ring-offset-app-bg active:scale-105 disabled:pointer-events-none disabled:opacity-50 md:h-6 md:w-6" />
  </SliderPrimitive.Root>
))
Slider.displayName = SliderPrimitive.Root.displayName

const SliderWithProps = /** @type {any} */ (Slider)

export { SliderWithProps as Slider }
