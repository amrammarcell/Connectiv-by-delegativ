import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

// Konsep 2: isian abu-abu tanpa border, fokus berupa cincin hitam yang jelas.
// Teks 16px di HP supaya iOS tidak memperbesar halaman saat fokus.
const fieldBase =
  "w-full min-w-0 rounded-[10px] border-0 bg-fill px-3 text-base text-foreground transition-ios outline-none placeholder:text-muted-foreground focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:bg-destructive-soft aria-invalid:ring-2 aria-invalid:ring-destructive md:text-[15px]"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        fieldBase,
        "h-9 py-1 pointer-coarse:h-11 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Input, fieldBase }
