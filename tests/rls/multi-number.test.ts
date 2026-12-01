import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Tampilan multi-nomor (migrasi 20261201100000): jumlah per nomor untuk tab
// Inbox, nomor yang dipakai satu kontak, perbandingan nomor di dashboard, dan
// urutan "paling lama menunggu" lintas nomor. Project dev.

type NumberRow = { wa_number_id: string | null; total: number; belum_dibaca: number; menunggu: number };

describe.skipIf(!supabaseEnabled)("RLS: tampilan multi-nomor", { timeout: 60_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("multinum") : (null as never);
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let supervisor: TestUser;
  let cs1: TestUser;
  let cs2: TestUser;
  let ownerOther: TestUser;
  let n1: string;
  let n2: string;
  let contactCs1: string;
  let contactCs2: string;
  let contactCs2Older: string;

  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

  async function contact(workspaceId: string, nomor: string, assigned: string | null, extra: Record<string, unknown>) {
    const { data, error } = await ctx.admin
      .from("contacts")
      .insert({
        workspace_id: workspaceId,
        nomor_hp: nomor,
        assigned_to: assigned,
        pesan_terakhir_pada: minutesAgo(1),
        arah_pesan_terakhir: "masuk",
        ...extra,
      })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  beforeAll(async () => {
    [ws, wsOther] = await Promise.all([ctx.workspace("a"), ctx.workspace("b")]);
    [owner, supervisor, cs1, cs2, ownerOther] = await Promise.all([
      ctx.user("owner"),
      ctx.user("supervisor"),
      ctx.user("cs1"),
      ctx.user("cs2"),
      ctx.user("owner-b"),
    ]);
    await Promise.all([
      ctx.member(owner, ws, "owner"),
      ctx.member(supervisor, ws, "supervisor"),
      ctx.member(cs1, ws, "cs"),
      ctx.member(cs2, ws, "cs"),
      ctx.member(ownerOther, wsOther, "owner"),
    ]);
    const stamp = `${Date.now()}${ctx.run.replace(/\D/g, "").slice(0, 4)}`;
    const { data: nums, error: numError } = await ctx.admin
      .from("wa_numbers")
      .insert([
        { workspace_id: ws, phone_number_id: `8${stamp}1`, waba_id: "1", label: "Nomor Satu", cs_pemilik: cs1.id },
        { workspace_id: ws, phone_number_id: `8${stamp}2`, waba_id: "1", label: "Nomor Dua", cs_pemilik: cs2.id },
      ])
      .select("id, label");
    if (numError) throw numError;
    n1 = nums.find((n) => n.label === "Nomor Satu")!.id;
    n2 = nums.find((n) => n.label === "Nomor Dua")!.id;

    [contactCs1, contactCs2, contactCs2Older] = await Promise.all([
      // Belum dibaca, menunggu 10 menit, lewat nomor 1
      contact(ws, "6281200000501", cs1.id, { wa_number_id_terakhir: n1, menunggu_balasan_sejak: minutesAgo(10) }),
      // Menunggu 30 menit, lewat nomor 2
      contact(ws, "6281200000502", cs2.id, { wa_number_id_terakhir: n2, menunggu_balasan_sejak: minutesAgo(30) }),
      // Sudah dibalas, nomor 2
      contact(ws, "6281200000503", cs2.id, { wa_number_id_terakhir: n2, arah_pesan_terakhir: "keluar" }),
    ]);
    await contact(wsOther, "6281200000504", null, {});

    // Kontak cs1 juga pernah chat ke nomor 2 (milik cs2).
    const { error: msgError } = await ctx.admin.from("messages").insert([
      { workspace_id: ws, contact_id: contactCs1, wa_number_id: n2, wa_message_id: `wamid.multinum.${stamp}.1`, arah: "masuk", tipe: "text", isi: "halo", dikirim_pada: minutesAgo(40) },
      { workspace_id: ws, contact_id: contactCs1, wa_number_id: n2, wa_message_id: `wamid.multinum.${stamp}.2`, arah: "keluar", tipe: "text", isi: "ya", dikirim_pada: minutesAgo(35) },
      { workspace_id: ws, contact_id: contactCs1, wa_number_id: n1, wa_message_id: `wamid.multinum.${stamp}.3`, arah: "masuk", tipe: "text", isi: "lagi", dikirim_pada: minutesAgo(10) },
    ]);
    if (msgError) throw msgError;

    const { error: dealError } = await ctx.admin.from("deals").insert([
      { workspace_id: ws, contact_id: contactCs2Older, status: "closing", nilai: 250000 },
      // Deal batal tidak dihitung.
      {
        workspace_id: ws,
        contact_id: contactCs2,
        status: "closing",
        nilai: 999000,
        dibatalkan_pada: new Date().toISOString(),
        alasan_batal: "test batal",
      },
    ]);
    if (dealError) throw dealError;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  describe("inbox_number_summary", () => {
    it("Owner melihat jumlah semua nomor", async () => {
      const { data, error } = await owner.client.rpc("inbox_number_summary", { ws });
      expect(error).toBeNull();
      const rows = Object.fromEntries((data as NumberRow[]).map((r) => [r.wa_number_id, r]));
      expect(Number(rows[n1]!.total)).toBe(1);
      expect(Number(rows[n1]!.belum_dibaca)).toBe(1);
      expect(Number(rows[n2]!.total)).toBe(2);
      expect(Number(rows[n2]!.belum_dibaca)).toBe(1);
      expect(Number(rows[n2]!.menunggu)).toBe(1);
    });

    it("CS hanya menghitung kontak miliknya", async () => {
      const { data } = await cs1.client.rpc("inbox_number_summary", { ws });
      expect((data as NumberRow[]).map((r) => [r.wa_number_id, Number(r.total)])).toEqual([[n1, 1]]);
      const second = await cs2.client.rpc("inbox_number_summary", { ws });
      expect((second.data as NumberRow[]).map((r) => [r.wa_number_id, Number(r.total)])).toEqual([[n2, 2]]);
    });

    it("status baca per user: dibaca oleh CS tidak mengubah hitungan Owner", async () => {
      await cs1.client.from("contact_reads").upsert({ user_id: cs1.id, contact_id: contactCs1, workspace_id: ws });
      const mine = await cs1.client.rpc("inbox_number_summary", { ws });
      expect(Number((mine.data as NumberRow[])[0]!.belum_dibaca)).toBe(0);
      const own = await owner.client.rpc("inbox_number_summary", { ws });
      expect(Number((own.data as NumberRow[]).find((r) => r.wa_number_id === n1)!.belum_dibaca)).toBe(1);
    });

    it("workspace lain dan anon tidak mendapat apa pun", async () => {
      const foreign = await ownerOther.client.rpc("inbox_number_summary", { ws });
      expect(foreign.data ?? []).toEqual([]);
      const anon = await ctx.anon().rpc("inbox_number_summary", { ws });
      expect(anon.error).not.toBeNull();
    });
  });

  describe("contact_wa_numbers", () => {
    it("Owner/Supervisor melihat semua nomor yang dipakai kontak", async () => {
      for (const user of [owner, supervisor]) {
        const { data, error } = await user.client.rpc("contact_wa_numbers", { ws, p_contact: contactCs1 });
        expect(error).toBeNull();
        expect((data as { wa_number_id: string }[]).map((r) => r.wa_number_id).sort()).toEqual([n1, n2].sort());
      }
    });

    it("CS lain dan workspace lain tidak melihat apa pun", async () => {
      const other = await cs2.client.rpc("contact_wa_numbers", { ws, p_contact: contactCs1 });
      expect(other.data ?? []).toEqual([]);
      const foreign = await ownerOther.client.rpc("contact_wa_numbers", { ws, p_contact: contactCs1 });
      expect(foreign.data ?? []).toEqual([]);
    });
  });

  describe("dashboard_numbers", () => {
    it("chat, closing (tanpa deal batal), dan revenue per nomor", async () => {
      const { data, error } = await owner.client.rpc("dashboard_numbers", { ws, dari: day(-1), sampai: day(1) });
      expect(error).toBeNull();
      const rows = Object.fromEntries((data as { wa_number_id: string; chat: number; closing: number; revenue: number; respon_total: number }[]).map((r) => [r.wa_number_id, r]));
      expect(Number(rows[n1]!.chat)).toBe(1);
      expect(Number(rows[n1]!.closing)).toBe(0);
      expect(Number(rows[n2]!.chat)).toBe(2);
      expect(Number(rows[n2]!.closing)).toBe(1);
      expect(Number(rows[n2]!.revenue)).toBe(250000);
      // Respon: percakapan dibuka di nomor 2 (dibalas) dan nomor 1 (belum).
      expect(Number(rows[n2]!.respon_total)).toBe(1);
      expect(Number(rows[n1]!.respon_total)).toBe(1);
    });

    it("workspace lain kosong", async () => {
      const { data } = await ownerOther.client.rpc("dashboard_numbers", { ws, dari: day(-1), sampai: day(1) });
      expect(data ?? []).toEqual([]);
    });
  });

  it("'Paling lama menunggu' di semua nomor mengurutkan lintas nomor", async () => {
    const { data, error } = await owner.client.rpc("inbox_contacts", { ws, p_urutan: "menunggu", p_menunggu: true });
    expect(error).toBeNull();
    // Nomor 2 (30 menit) sebelum nomor 1 (10 menit).
    expect((data as { id: string }[]).map((r) => r.id)).toEqual([contactCs2, contactCs1]);
  });
});
