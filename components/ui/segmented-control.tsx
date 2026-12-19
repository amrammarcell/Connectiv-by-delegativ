import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "cn"

// Segmented control gaya iOS. Tanpa state sendiri, jadi bisa dipakai di
// Server Component: setiap item bisa berupa <button> atau <Link>
// (render={<Link href=… />}). Tandai item terpilih dengan `active`;
// item mendapat data-active + aria-current/aria-pressed yang sesuai.

export const segmentedTrackClass =
  "inline-flex w-full items-stretch gap-0.5 overflow-x-auto rounded-[9px] bg-fill p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"

export const segmentedItemClass =
  "relative inline-flex min-h-8 min-w-0 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium whitespace-nowrap text-label-secondary transition-ios outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40 data-active:bg-card data-active:font-semibold data-active:text-foreground data-active:shadow-ios pointer-coarse:min-h-10 [&_svg]:size-4 [&_svg]:shrink-0"

function SegmentedControl({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      { role: "group", className: cn(segmentedTrackClass, className) },
      props
    ),
    render,
    state: { slot: "segmented-control" },
  })
}

function SegmentedItem({
  className,
  render,
  active = false,
  ...props
}: useRender.ComponentProps<"button"> & { active?: boolean }) {
  // Link → aria-current; tombol → aria-pressed.
  const ariaState = render
    ? { "aria-current": active ? ("page" as const) : undefined }
    : { "aria-pressed": active, type: "button" as const }
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        className: cn(segmentedItemClass, className),
        ...ariaState,
      },
      props
    ),
    render,
    state: { slot: "segmented-item", active },
    stateAttributesMapping: {
      active: (value: boolean) => (value ? { "data-active": "" } : null),
    },
  })
}

// Angka kecil di dalam segmen (mis. jumlah menunggu). Oranye = perlu perhatian.
function SegmentedCount({
  className,
  attention = false,
  ...props
}: React.ComponentProps<"span"> & { attention?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-full px-1.5 text-[11px] leading-[18px] font-bold tabular-nums",
        attention ? "bg-attention text-attention-foreground" : "bg-black/[0.06] text-label-secondary",
        className
      )}
      {...props}
    />
  )
}

export { SegmentedControl, SegmentedItem, SegmentedCount }
