// Penanda halaman yang belum dibangun. Dihapus begitu fiturnya selesai.
export function ComingSoon({ sprint, items }: { sprint: number; items: string[] }) {
  return (
    <div className="m-4 max-w-xl rounded-2xl bg-card p-6 sm:m-7">
      <p className="type-section-label">
        Sprint {sprint}
      </p>
      <p className="mt-1 text-[15px] font-semibold">Halaman ini sedang dibangun</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
