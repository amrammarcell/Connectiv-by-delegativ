import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"

// Daftar grouped gaya iOS: label bagian (huruf kapital kecil abu-abu),
// kartu putih sudut 14px, baris dipisah garis tipis yang mulai dari teks.
//
// <GroupedSection label="Status">
//   <GroupedList>
//     <ListRow label="Menunggu" value={<Badge variant="attention">18 mnt</Badge>} />
//     <ListRow label="CS" value="Rizal" render={<Link href="…" />} chevron />
//   </GroupedList>
// </GroupedSection>

function GroupedSection({
  label,
  footer,
  className,
  children,
  ...props
}: React.ComponentProps<"section"> & { label?: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section data-slot="grouped-section" className={cn("flex flex-col gap-1.5", className)} {...props}>
      {label && <h2 className="type-section-label px-4">{label}</h2>}
      {children}
      {footer && <p className="px-4 text-[13px] leading-[18px] text-muted-foreground">{footer}</p>}
    </section>
  )
}

function GroupedList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="grouped-list"
      className={cn("flex flex-col overflow-hidden rounded-xl bg-card", className)}
      {...props}
    />
  )
}

function ListRow({
  className,
  render,
  icon,
  label,
  description,
  value,
  chevron = false,
  children,
  ...props
}: Omit<useRender.ComponentProps<"div">, "children"> & {
  icon?: React.ReactNode
  label?: React.ReactNode
  description?: React.ReactNode
  value?: React.ReactNode
  chevron?: boolean
  children?: React.ReactNode
}) {
  const interactive = Boolean(render)
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "group/row relative flex min-h-11 items-center gap-3 pl-4 text-[15px] text-foreground outline-none transition-ios",
          interactive &&
            "cursor-pointer hover:bg-muted active:bg-fill focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          className
        ),
        children: (
          <>
            {icon && (
              <span className="flex size-7 shrink-0 items-center justify-center text-label-secondary [&_svg]:size-5">
                {icon}
              </span>
            )}
            {/* Garis pemisah: di bawah konten, tidak sampai ke ikon (inset ala iOS). */}
            <span className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 group-not-last/row:hairline-b">
              {children ?? (
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate">{label}</span>
                  {description && (
                    <span className="truncate text-[13px] text-muted-foreground">{description}</span>
                  )}
                </span>
              )}
              {value !== undefined && value !== null && (
                <span className="shrink-0 text-right text-muted-foreground">{value}</span>
              )}
              {chevron && <ChevronRight aria-hidden className="-mr-1 size-4 shrink-0 text-[#c7c7cc]" />}
            </span>
          </>
        ),
      },
      props
    ),
    render,
    state: { slot: "list-row" },
  })
}

export { GroupedSection, GroupedList, ListRow }
