// Catatan internal per thread (contact_notes). Logika murni untuk daftar
// catatan di percakapan: urutan, dedupe event realtime, ringkasan.

export type ContactNote = { id: string; isi: string; pada: string; oleh_user: string | null };

export const NOTE_COLUMNS = "id, isi, pada, oleh_user";

// Jumlah catatan yang langsung tampil di percakapan (sisanya lewat "Lihat semua").
export const NOTES_PREVIEW = 3;

// Terbaru dulu; id sebagai pemutus seri supaya urutan stabil.
function byNewest(a: ContactNote, b: ContactNote) {
  return b.pada.localeCompare(a.pada) || b.id.localeCompare(a.id);
}

export function sortNotes(notes: ContactNote[]): ContactNote[] {
  return [...notes].sort(byNewest);
}

// Catatan baru dari aksi sendiri dan dari realtime bisa datang dua kali.
export function upsertNote(notes: ContactNote[], note: ContactNote): ContactNote[] {
  return sortNotes([...notes.filter((n) => n.id !== note.id), note]);
}

export function removeNote(notes: ContactNote[], id: string): ContactNote[] {
  return notes.some((n) => n.id === id) ? notes.filter((n) => n.id !== id) : notes;
}

export function previewNotes(notes: ContactNote[], expanded: boolean, limit = NOTES_PREVIEW): ContactNote[] {
  return expanded ? notes : notes.slice(0, limit);
}

export function noteCountLabel(count: number): string | null {
  return count > 0 ? `${count.toLocaleString("id-ID")} catatan` : null;
}

// Sama dengan policy hapus: penulis sendiri, atau Owner.
export function canDeleteNote(note: ContactNote, userId: string, isOwner: boolean): boolean {
  return isOwner || note.oleh_user === userId;
}
