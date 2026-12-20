// Judul halaman gaya iOS: large title 34px di atas latar grouped, tanpa bar putih.
// Di laptop tinggi header tetap 77px: Inbox menghitung tinggi panelnya dari
// angka ini (app/(app)/w/[slug]/inbox/layout.tsx, calc(100dvh-77px)).
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-4 pt-2 pb-3 sm:px-7 md:h-[77px] md:flex-nowrap md:items-center md:pt-1 md:pb-0">
      <div className="flex min-w-0 flex-col">
        <h1 className="type-large-title truncate">{title}</h1>
        {description && <p className="truncate text-[13px] leading-[18px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </header>
  );
}
