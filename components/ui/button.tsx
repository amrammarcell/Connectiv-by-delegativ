import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Konsep 2: tombol pil. Primary hitam, secondary abu-abu, outline putih.
// Di layar sentuh (pointer kasar) ukuran default/icon naik ke 44px; ukuran
// kecil mendapat area sentuh tambahan tak terlihat (::after).
const HIT_AREA =
  "pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-2"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding font-semibold whitespace-nowrap transition-ios outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:not-aria-[haspopup]:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 aria-invalid:ring-2 aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        outline:
          "bg-card text-foreground ring-1 ring-separator ring-inset hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[#d8d8de] aria-expanded:bg-[#d8d8de]",
        ghost:
          "text-foreground hover:bg-fill/70 aria-expanded:bg-fill/70",
        destructive:
          "bg-destructive-soft text-destructive hover:bg-[#ffdadf] focus-visible:outline-destructive",
        attention:
          "bg-attention text-attention-foreground hover:bg-[#ff7d1f]",
        link: "rounded-md text-foreground underline underline-offset-4 decoration-separator hover:decoration-current",
      },
      size: {
        default:
          "h-9 gap-1.5 px-4 text-sm pointer-coarse:h-11 pointer-coarse:px-5 pointer-coarse:text-[15px] has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: cn(
          "h-7 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
          HIT_AREA
        ),
        sm: cn(
          "h-8 gap-1 px-3 text-[13px] has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 [&_svg:not([class*='size-'])]:size-3.5",
          HIT_AREA
        ),
        lg: "h-11 gap-2 px-5 text-[15px] has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
        icon: "size-9 pointer-coarse:size-11",
        "icon-xs": cn("size-7 [&_svg:not([class*='size-'])]:size-3.5", HIT_AREA),
        "icon-sm": cn("size-8", HIT_AREA),
        "icon-lg": "size-11 [&_svg:not([class*='size-'])]:size-5",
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
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
