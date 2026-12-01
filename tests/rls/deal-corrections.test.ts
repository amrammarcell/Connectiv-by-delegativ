import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Koreksi deal (correct_deal), pembatalan (cancel_deal), agregat closing per
// kontak (trigger), riwayat koreksi (deal_revisions), dan dashboard yang
// mengabaikan deal dibatalkan serta memisahkan order baru vs ulang.

type AdRow = { meta_ad_id: string | null; chat: number; closing: number; revenue: number; revenue_ulang: number };

describe.skipIf(!supabaseEnabled)("Koreksi deal + repeat order", { timeout: 120_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("dealfix") : (null as never);
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let supervisor: TestUser;
  let cs1: TestUser;
  let cs2: TestUser;
  let ownerOther: TestUser;
  let superAdmin: TestUser;
  let stages: { id: string; urutan: number; tipe: string }[];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const rand = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
  let seq = 0;

  const stageOf = (tipe: string, urutan?: number) =>
    stages.find((s) => s.tipe === tipe && (urutan === undefined || s.urutan === urutan))!.id;

  async function newContact(assigned: TestUser | null, opts: { ad?: string; workspace?: string } = {}) {
    const workspace = opts.workspace ?? ws;
    const { data: first } = await ctx.admin
      .from("stages")
      .select("id")
      .eq("workspace_id", workspace)
      .eq("urutan", 1)
      .single();
    seq += 1;
    const { data, error } = await ctx.admin
      .from("contacts")
      .insert({
        workspace_id: workspace,
        nomor_hp: `62877${rand}${String(seq).padStart(3, "0")}`,
        assigned_to: assigned?.id ?? null,
        stage_id: first!.id,
        ad_id: opts.ad ?? null,
        sumber: opts.ad ? "ctwa" : "organik",
      })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  async function close(user: TestUser, contactId: string, nilai: number) {
    const { data, error } = await user.client.rpc("close_contact", {
      p_contact_id: contactId,
      p_status: "closing",
      p_nilai: nilai,
      p_alasan: null,
      p_catatan: null,
    });
    if (error) throw error;
    return data as string;
  }

  async function lose(user: TestUser, contactId: string) {
    const { data, error } = await user.client.rpc("close_contact", {
      p_contact_id: contactId,
      p_status: "lost",
      p_nilai: null,
      p_alasan: "harga",
      p_catatan: null,
    });
    if (error) throw error;
    return data as string;
  }

  const correct = (user: TestUser, dealId: string, extra: Record<string, unknown> = {}) =>
    user.client.rpc("correct_deal", {
      p_deal: dealId,
      p_nilai: null,
      p_alasan_lost: null,
      p_catatan: null,
      p_alasan_koreksi: "salah ketik",
      ...extra,
    });

  const cancel = (user: TestUser, dealId: string, alasan: string | null = "pembeli batal") =>
    user.client.rpc("cancel_deal", { p_deal: dealId, p_alasan: alasan });

  async function deal(dealId: string) {
    const { data } = await ctx.admin
      .from("deals")
      .select("nilai, catatan, alasan_lost, dikoreksi_pada, dibatalkan_pada, dibatalkan_oleh, alasan_batal")
      .eq("id", dealId)
      .single();
    return data!;
  }

  async function contactRow(contactId: string) {
    const { data } = await ctx.admin
      .from("contacts")
      .select("stage_id, jumlah_closing, total_closing")
      .eq("id", contactId)
      .single();
    return data!;
  }

  beforeAll(async () => {
    [ws, wsOther] = await Promise.all([ctx.workspace("a"), ctx.workspace("b")]);
    [owner, supervisor, cs1, cs2, ownerOther, superAdmin] = await Promise.all([
      ctx.user("owner"),
      ctx.user("spv"),
      ctx.user("cs1"),
      ctx.user("cs2"),
      ctx.user("owner-b"),
      ctx.user("super"),
    ]);
    await Promise.all([
      ctx.member(owner, ws, "owner"),
      ctx.member(supervisor, ws, "supervisor"),
      ctx.member(cs1, ws, "cs"),
      ctx.member(cs2, ws, "cs"),
      ctx.member(ownerOther, wsOther, "owner"),
    ]);
    const { error } = await ctx.admin.from("profiles").update({ is_super_admin: true }).eq("id", superAdmin.id);
    if (error) throw error;
    const { data } = await ctx.admin.from("stages").select("id, urutan, tipe").eq("workspace_id", ws);
    stages = data!;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  describe("correct_deal: hak akses", () => {
    it("Owner, Supervisor, dan Super Admin boleh mengoreksi kapan saja", async () => {
      const id = await newContact(cs1);
      const d = await close(cs1, id, 100_000);
      await ctx.admin.from("deals").update({ pada: new Date(Date.now() - 10 * 86_400_000).toISOString() }).eq("id", d);

      expect((await correct(owner, d, { p_nilai: 110_000 })).error).toBeNull();
      expect((await correct(supervisor, d, { p_nilai: 120_000 })).error).toBeNull();
      expect((await correct(superAdmin, d, { p_nilai: 130_000 })).error).toBeNull();
      expect((await deal(d)).nilai).toBe(130_000);
      expect((await deal(d)).dikoreksi_pada).not.toBeNull();
    });

    it("CS pencatat boleh dalam 24 jam; CS lain dan lewat 24 jam ditolak", async () => {
      const id = await newContact(cs1);
      const d = await close(cs1, id, 200_000);

      expect((await correct(cs2, d, { p_nilai: 1 })).error?.code).toBe("42501");
      expect((await correct(cs1, d, { p_nilai: 250_000, p_catatan: "DP lunas" })).error).toBeNull();
      expect(await deal(d)).toMatchObject({ nilai: 250_000, catatan: "DP lunas" });

      await ctx.admin.from("deals").update({ pada: new Date(Date.now() - 25 * 3_600_000).toISOString() }).eq("id", d);
      expect((await correct(cs1, d, { p_nilai: 300_000 })).error?.code).toBe("42501");
      expect((await deal(d)).nilai).toBe(250_000);
    });

    it("Owner workspace lain ditolak", async () => {
      const id = await newContact(cs1);
      const d = await close(owner, id, 50_000);
      expect((await correct(ownerOther, d, { p_nilai: 60_000 })).error?.code).toBe("42501");
      expect((await cancel(ownerOther, d)).error?.code).toBe("42501");
      expect((await deal(d)).nilai).toBe(50_000);
    });
  });

  describe("correct_deal: aturan data dan riwayat", () => {
    it("alasan koreksi wajib, status tidak bisa diubah, harus ada perubahan", async () => {
      const id = await newContact(cs1);
      const d = await close(owner, id, 75_000);
      expect((await correct(owner, d, { p_nilai: 80_000, p_alasan_koreksi: "  " })).error).not.toBeNull();
      expect((await correct(owner, d, { p_nilai: null, p_alasan_lost: "harga" })).error).not.toBeNull();
      expect((await correct(owner, d, { p_nilai: 75_000 })).error).not.toBeNull();
      expect((await correct(owner, d, { p_nilai: -5 })).error).not.toBeNull();
      expect((await deal(d)).nilai).toBe(75_000);

      const lostContact = await newContact(cs1);
      const l = await lose(owner, lostContact);
      expect((await correct(owner, l, { p_nilai: 10_000 })).error).not.toBeNull();
      // "Lainnya" tetap wajib catatan (check constraint deals).
      expect((await correct(owner, l, { p_alasan_lost: "lainnya" })).error).not.toBeNull();
      expect((await correct(owner, l, { p_alasan_lost: "kompetitor" })).error).toBeNull();
      expect((await deal(l)).alasan_lost).toBe("kompetitor");
    });

    it("mencatat revisi yang terlihat sesuai visibilitas deal dan tidak bisa ditulis langsung", async () => {
      const id = await newContact(cs1);
      const d = await close(cs1, id, 90_000);
      expect((await correct(cs1, d, { p_nilai: 95_000, p_alasan_koreksi: "ongkir lupa" })).error).toBeNull();

      const { data: rev } = await owner.client.from("deal_revisions").select("*").eq("deal_id", d);
      expect(rev).toHaveLength(1);
      expect(rev![0]).toMatchObject({
        nilai_lama: 90_000,
        nilai_baru: 95_000,
        alasan_koreksi: "ongkir lupa",
        oleh_user: cs1.id,
        workspace_id: ws,
      });

      expect((await cs1.client.from("deal_revisions").select("id").eq("deal_id", d)).data).toHaveLength(1);
      expect((await cs2.client.from("deal_revisions").select("id").eq("deal_id", d)).data).toEqual([]);
      expect((await ownerOther.client.from("deal_revisions").select("id").eq("deal_id", d)).data).toEqual([]);

      const insert = await owner.client.from("deal_revisions").insert({
        deal_id: d,
        workspace_id: ws,
        alasan_koreksi: "palsu",
      });
      expect(insert.error).not.toBeNull();
      const update = await owner.client.from("deal_revisions").update({ alasan_koreksi: "x" }).eq("deal_id", d).select("id");
      expect(update.data ?? []).toEqual([]);
      const del = await owner.client.from("deal_revisions").delete().eq("deal_id", d).select("id");
      expect(del.data ?? []).toEqual([]);
    });
  });

  describe("cancel_deal", () => {
    it("hanya Owner/Supervisor/Super Admin; alasan wajib; tidak bisa dua kali atau dikoreksi", async () => {
      const id = await newContact(cs1);
      const d = await close(cs1, id, 40_000);
      expect((await cancel(cs1, d)).error?.code).toBe("42501");
      expect((await cancel(owner, d, " ")).error).not.toBeNull();
      expect((await cancel(supervisor, d)).error).toBeNull();
      expect(await deal(d)).toMatchObject({ dibatalkan_oleh: supervisor.id, alasan_batal: "pembeli batal" });
      expect((await cancel(owner, d)).error).not.toBeNull();
      expect((await correct(owner, d, { p_nilai: 45_000 })).error).not.toBeNull();

      const other = await newContact(null);
      const d2 = await lose(owner, other);
      expect((await cancel(superAdmin, d2)).error).toBeNull();
    });

    it("mengembalikan kontak ke stage sebelum Closing/Lost; fallback stage normal pertama", async () => {
      const id = await newContact(cs1);
      await ctx.admin.from("contacts").update({ stage_id: stageOf("normal", 3) }).eq("id", id);
      const d = await close(cs1, id, 60_000);
      expect((await contactRow(id)).stage_id).toBe(stageOf("closing"));
      expect((await cancel(owner, d)).error).toBeNull();
      expect((await contactRow(id)).stage_id).toBe(stageOf("normal", 3));

      // Tanpa riwayat masuk ke Lost (mis. data lama): stage normal pertama.
      const id2 = await newContact(cs1);
      const l = await lose(owner, id2);
      await ctx.admin.from("stage_history").delete().eq("contact_id", id2);
      expect((await cancel(owner, l)).error).toBeNull();
      expect((await contactRow(id2)).stage_id).toBe(stageOf("normal", 1));
    });

    it("tidak memindah kontak jika deal yang dibatalkan bukan yang terbaru", async () => {
      const id = await newContact(cs1);
      const first = await close(owner, id, 100_000);
      // Customer chat lagi → dibuka ulang ke stage pertama, lalu order ulang.
      await ctx.admin.from("contacts").update({ stage_id: stageOf("normal", 2) }).eq("id", id);
      await close(owner, id, 150_000);
      expect((await cancel(owner, first)).error).toBeNull();
      expect((await contactRow(id)).stage_id).toBe(stageOf("closing"));
    });
  });

  describe("agregat closing per kontak", () => {
    it("trigger menghitung closing yang tidak dibatalkan, termasuk koreksi nilai", async () => {
      const id = await newContact(cs1);
      expect(await contactRow(id)).toMatchObject({ jumlah_closing: 0, total_closing: 0 });
      const a = await close(owner, id, 100_000);
      await ctx.admin.from("contacts").update({ stage_id: stageOf("normal", 1) }).eq("id", id);
      const b = await close(owner, id, 250_000);
      await ctx.admin.from("contacts").update({ stage_id: stageOf("normal", 1) }).eq("id", id);
      await lose(owner, id);
      expect(await contactRow(id)).toMatchObject({ jumlah_closing: 2, total_closing: 350_000 });

      expect((await correct(owner, b, { p_nilai: 300_000 })).error).toBeNull();
      expect(await contactRow(id)).toMatchObject({ jumlah_closing: 2, total_closing: 400_000 });

      expect((await cancel(owner, a)).error).toBeNull();
      expect(await contactRow(id)).toMatchObject({ jumlah_closing: 1, total_closing: 300_000 });

      // CS melihat agregat kontaknya lewat RLS kontak.
      const { data } = await cs1.client.from("contacts").select("jumlah_closing, total_closing").eq("id", id).single();
      expect(data).toEqual({ jumlah_closing: 1, total_closing: 300_000 });
    });
  });

  describe("dashboard tanpa deal dibatalkan + baru vs ulang", () => {
    let dws: string;
    let downer: TestUser;
    let dcs: TestUser;

    beforeAll(async () => {
      dws = await ctx.workspace("dash");
      [downer, dcs] = await Promise.all([ctx.user("dash-owner"), ctx.user("dash-cs")]);
      await Promise.all([ctx.member(downer, dws, "owner"), ctx.member(dcs, dws, "cs")]);
      const { data } = await ctx.admin.from("stages").select("id, urutan, tipe").eq("workspace_id", dws);
      const firstStage = data!.find((s) => s.urutan === 1)!.id;
      const reopen = (id: string) => ctx.admin.from("contacts").update({ stage_id: firstStage }).eq("id", id);

      // Kontak A (iklan AD-R): order pertama 40 hari lalu (di luar rentang)
      // 100rb, order ulang hari ini 200rb, order ulang hari ini 999rb yang dibatalkan.
      const a = await newContact(dcs, { ad: "AD-R", workspace: dws });
      const a1 = await close(downer, a, 100_000);
      await ctx.admin.from("deals").update({ pada: new Date(Date.now() - 40 * 86_400_000).toISOString() }).eq("id", a1);
      await reopen(a);
      await close(downer, a, 200_000);
      await reopen(a);
      const aCancel = await close(downer, a, 999_000);
      expect((await cancel(downer, aCancel)).error).toBeNull();

      // Kontak B (organik): order baru hari ini 300rb, lalu order ulang 50rb.
      const b = await newContact(null, { workspace: dws });
      await close(downer, b, 300_000);
      await reopen(b);
      await close(downer, b, 50_000);

      // Kontak C (iklan AD-R): satu-satunya closing 400rb dibatalkan → bukan closing.
      const c = await newContact(dcs, { ad: "AD-R", workspace: dws });
      const cDeal = await close(downer, c, 400_000);
      expect((await cancel(downer, cDeal)).error).toBeNull();

      // Kontak D: Lost yang dibatalkan + Lost yang berlaku.
      const d = await newContact(null, { workspace: dws });
      const dLost = await lose(downer, d);
      expect((await cancel(downer, dLost)).error).toBeNull();
      await lose(downer, d);
    });

    const filter = () => ({ ws: dws, dari: today, sampai: today, p_wa_number: null, p_cs: null });

    it("dashboard_orders: per tanggal order, dipecah baru vs ulang", async () => {
      const { data, error } = await downer.client.rpc("dashboard_orders", filter());
      expect(error).toBeNull();
      expect(data![0]).toMatchObject({ order_baru: 1, order_ulang: 2, order_iklan: 1 });
      expect(Number(data![0]!.revenue_baru)).toBe(300_000);
      expect(Number(data![0]!.revenue_ulang)).toBe(250_000);
      expect(Number(data![0]!.revenue_iklan)).toBe(200_000);

      const { data: perCs } = await downer.client.rpc("dashboard_orders", { ...filter(), p_cs: dcs.id });
      expect(perCs![0]).toMatchObject({ order_baru: 0, order_ulang: 1 });
    });

    it("dashboard_ads_v3/v2: kohort kontak, tanpa deal dibatalkan, dengan revenue_ulang", async () => {
      const { data: v3 } = (await downer.client.rpc("dashboard_ads_v3", filter())) as { data: AdRow[] | null };
      const ad = v3!.find((r) => r.meta_ad_id === "AD-R")!;
      const organic = v3!.find((r) => r.meta_ad_id === null)!;
      // Kohort: A dan C (iklan), B dan D (organik). C tidak closing lagi.
      expect(ad).toMatchObject({ chat: 2, closing: 1 });
      expect(Number(ad.revenue)).toBe(300_000);
      expect(Number(ad.revenue_ulang)).toBe(200_000);
      expect(organic).toMatchObject({ chat: 2, closing: 1 });
      expect(Number(organic.revenue)).toBe(350_000);
      expect(Number(organic.revenue_ulang)).toBe(50_000);

      const { data: v2 } = (await downer.client.rpc("dashboard_ads_v2", filter())) as { data: AdRow[] | null };
      expect(Number(v2!.find((r) => r.meta_ad_id === "AD-R")!.revenue)).toBe(300_000);
    });

    it("funnel: Closing dari deal yang tidak dibatalkan", async () => {
      const { data } = await downer.client.rpc("dashboard_funnel_v2", filter());
      expect(Number(data!.find((r: { tipe: string }) => r.tipe === "closing")!.jumlah)).toBe(2);
      const { data: v1 } = await downer.client.rpc("dashboard_funnel", { ws: dws, dari: today, sampai: today });
      expect(Number(v1!.find((r: { tipe: string }) => r.tipe === "closing")!.jumlah)).toBe(2);
    });

    it("alasan Lost tanpa deal dibatalkan", async () => {
      const { data } = await downer.client.rpc("dashboard_lost_reasons_v2", filter());
      expect(data).toEqual([{ alasan: "harga", jumlah: 1 }]);
    });

    it("inbox_contacts mengembalikan agregat closing", async () => {
      const { data: contacts } = await ctx.admin.from("contacts").select("id").eq("workspace_id", dws);
      await ctx.admin
        .from("contacts")
        .update({ pesan_terakhir_pada: new Date().toISOString() })
        .in(
          "id",
          contacts!.map((c) => c.id),
        );
      const { data, error } = await downer.client.rpc("inbox_contacts", { ws: dws });
      expect(error).toBeNull();
      const rows = data as { jumlah_closing: number; total_closing: number }[];
      const totals = rows.map((r) => [r.jumlah_closing, r.total_closing]).sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!);
      expect(totals).toEqual([
        [0, 0],
        [0, 0],
        [2, 300_000],
        [2, 350_000],
      ]);
    });
  });
});
