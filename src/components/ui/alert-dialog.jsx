// @ts-nocheck
// Legacy shadcn JavaScript wrapper: Radix runtime props are wider than checkJs infers.
import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

const AlertDialog = AlertDialogPrimitive.Root

const AlertDialogTrigger = AlertDialogPrimitive.Trigger

const AlertDialogPortal = AlertDialogPrimitive.Portal

const AlertDialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-[70] bg-black/55 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
    ref={ref} />
))
AlertDialogOverlay.displayName = AlertDialogPrimitive.Overlay.displayName

const AlertDialogContent = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPortal>
    <AlertDialogOverlay />
    <AlertDialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-[70] grid w-[calc(100%-32px)] max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl border border-app-separator/40 bg-app-elevated p-5 text-app-fg shadow-2xl duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:p-6",
        className
      )}
      {...props} />
  </AlertDialogPortal>
))
AlertDialogContent.displayName = AlertDialogPrimitive.Content.displayName

const AlertDialogHeader = ({
  className,
  ...props
}) => (
  <div
    className={cn("flex flex-col space-y-2 text-center sm:text-left", className)}
    {...props} />
)
AlertDialogHeader.displayName = "AlertDialogHeader"

const AlertDialogFooter = ({
  className,
  ...props
}) => (
  <div
    className={cn("grid grid-cols-2 gap-3 sm:flex sm:justify-end", className)}
    {...props} />
)
AlertDialogFooter.displayName = "AlertDialogFooter"

const AlertDialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Title ref={ref} className={cn("text-[17px] font-semibold text-app-fg", className)} {...props} />
))
AlertDialogTitle.displayName = AlertDialogPrimitive.Title.displayName

const AlertDialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Description
    ref={ref}
    className={cn("text-[14px] leading-relaxed text-app-secondary", className)}
    {...props} />
))
AlertDialogDescription.displayName =
  AlertDialogPrimitive.Description.displayName

const AlertDialogAction = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Action ref={ref} className={cn(buttonVariants(), className)} {...props} />
))
AlertDialogAction.displayName = AlertDialogPrimitive.Action.displayName

const AlertDialogCancel = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Cancel
    ref={ref}
    className={cn(buttonVariants({ variant: "outline" }), className)}
    {...props} />
))
AlertDialogCancel.displayName = AlertDialogPrimitive.Cancel.displayName

const AlertDialogContentWithProps = /** @type {any} */ (AlertDialogContent)
const AlertDialogHeaderWithProps = /** @type {any} */ (AlertDialogHeader)
const AlertDialogFooterWithProps = /** @type {any} */ (AlertDialogFooter)
const AlertDialogTitleWithProps = /** @type {any} */ (AlertDialogTitle)
const AlertDialogDescriptionWithProps = /** @type {any} */ (AlertDialogDescription)
const AlertDialogActionWithProps = /** @type {any} */ (AlertDialogAction)
const AlertDialogCancelWithProps = /** @type {any} */ (AlertDialogCancel)

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContentWithProps as AlertDialogContent,
  AlertDialogHeaderWithProps as AlertDialogHeader,
  AlertDialogFooterWithProps as AlertDialogFooter,
  AlertDialogTitleWithProps as AlertDialogTitle,
  AlertDialogDescriptionWithProps as AlertDialogDescription,
  AlertDialogActionWithProps as AlertDialogAction,
  AlertDialogCancelWithProps as AlertDialogCancel,
}
