import { describe, expect, it } from "vitest";
import {
  NOTES_PREVIEW,
  canDeleteNote,
  noteCountLabel,
  previewNotes,
  removeNote,
  sortNotes,
  upsertNote,
  type ContactNote,
} from "@/lib/contact-notes";

const note = (id: string, pada: string, oleh_user: string | null = "u1"): ContactNote => ({ id, isi: `isi ${id}`, pada, oleh_user });

describe("sortNotes", () => {
  it("terbaru dulu, id sebagai pemutus seri", () => {
    const notes = [note("a", "2026-12-01T10:00:00Z"), note("c", "2026-12-02T10:00:00Z"), note("b", "2026-12-02T10:00:00Z")];
    expect(sortNotes(notes).map((n) => n.id)).toEqual(["c", "b", "a"]);
  });

  it("tidak mengubah array asal", () => {
    const notes = [note("a", "2026-12-01T10:00:00Z"), note("b", "2026-12-02T10:00:00Z")];
    sortNotes(notes);
    expect(notes.map((n) => n.id)).toEqual(["a", "b"]);
  });
});

describe("upsertNote", () => {
  it("menyisipkan catatan baru di posisi yang benar", () => {
    const notes = [note("b", "2026-12-03T10:00:00Z"), note("a", "2026-12-01T10:00:00Z")];
    expect(upsertNote(notes, note("c", "2026-12-02T10:00:00Z")).map((n) => n.id)).toEqual(["b", "c", "a"]);
  });

  it("catatan yang datang dua kali (aksi + realtime) hanya tampil sekali", () => {
    const n = note("a", "2026-12-01T10:00:00Z");
    expect(upsertNote(upsertNote([], n), { ...n })).toHaveLength(1);
  });
});

describe("removeNote", () => {
  it("menghapus berdasarkan id", () => {
    const notes = [note("a", "2026-12-01T10:00:00Z"), note("b", "2026-12-02T10:00:00Z")];
    expect(removeNote(notes, "a").map((n) => n.id)).toEqual(["b"]);
  });

  it("id lain (event hapus thread lain) tidak mengubah daftar", () => {
    const notes = [note("a", "2026-12-01T10:00:00Z")];
    expect(removeNote(notes, "zzz")).toBe(notes);
  });
});

describe("previewNotes", () => {
  const notes = Array.from({ length: 5 }, (_, i) => note(String(i), `2026-12-0${i + 1}T10:00:00Z`));

  it(`menampilkan ${NOTES_PREVIEW} catatan saat ringkas`, () => {
    expect(previewNotes(notes, false)).toHaveLength(NOTES_PREVIEW);
    expect(previewNotes(notes, false)[0]).toBe(notes[0]);
  });

  it("semua saat dibuka", () => {
    expect(previewNotes(notes, true)).toHaveLength(5);
  });
});

describe("noteCountLabel", () => {
  it("kosong saat tidak ada catatan", () => {
    expect(noteCountLabel(0)).toBeNull();
  });

  it("format id-ID", () => {
    expect(noteCountLabel(2)).toBe("2 catatan");
    expect(noteCountLabel(1200)).toBe("1.200 catatan");
  });
});

describe("canDeleteNote", () => {
  it("penulis atau Owner", () => {
    const n = note("a", "2026-12-01T10:00:00Z", "u1");
    expect(canDeleteNote(n, "u1", false)).toBe(true);
    expect(canDeleteNote(n, "u2", false)).toBe(false);
    expect(canDeleteNote(n, "u2", true)).toBe(true);
    expect(canDeleteNote(note("b", "2026-12-01T10:00:00Z", null), "u2", false)).toBe(false);
  });
});
