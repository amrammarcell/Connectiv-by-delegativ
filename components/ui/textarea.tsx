import * as React from "react"
import { cn } from "cn"

import { fieldBase } from "@/components/ui/input"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldBase, "min-h-20 py-2.5 leading-[21px] field-sizing-content", className)}
      {...props}
    />
  )
}

export { Textarea }
