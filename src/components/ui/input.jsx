import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    (<input
      type={type}
      className={cn(
        "flex h-11 w-full rounded-xl border border-app-separator/45 bg-app-fg/[0.045] px-3 py-2 text-base text-app-fg shadow-sm transition-[border-color,background-color,box-shadow] file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-app-fg placeholder:text-app-tertiary focus-visible:border-app-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-accent/25 disabled:cursor-not-allowed disabled:opacity-50 md:h-9 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />)
  );
})
Input.displayName = "Input"

export { Input }
