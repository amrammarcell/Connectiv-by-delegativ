import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listActiveAdAccounts } from "@/lib/meta-ads/sync";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Nonaktifkan / hapus akun iklan dari /admin. Project dev dipakai produksi:
// semua akun uji ada di workspace uji run ini (ikut terhapus saat cleanup,
// cascade); akun iklan sungguhan hanya dibaca.

describe.skipIf(!supabaseEnabled)("akun iklan: nonaktif dan hapus", { timeout: 60_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("adacc") : (null as never);
  const stamp = Date.now();
  let ws: string;
  let superAdmin: TestUser;
  let owner: TestUser;
  let activeId: string;
  let inactiveId: string;
  let doomedId: string;
  let adId: string;

  beforeAll(async () => {
    ws = await ctx.workspace("ws");
    [superAdmin, owner] = await Promise.all([ctx.user("super"), ctx.user("owner")]);
    const { error } = await ctx.admin.from("profiles").update({ is_super_admin: true }).eq("id", superAdmin.id);
    if (error) throw error;
    await ctx.member(owner, ws, "owner");

    // Insert banyak baris: setiap baris wajib punya kolom yang sama (kolom yang
    // tidak diisi dikirim sebagai null, bukan default).
    const { data: accounts, error: accError } = await ctx.admin
      .from("ad_accounts")
      .insert([
        { workspace_id: ws, meta_ad_account_id: `act_9${stamp}1`, nama: "uji aktif", aktif: true, status_sync: "ok" },
        { workspace_id: ws, meta_ad_account_id: `act_9${stamp}2`, nama: "uji nonaktif", aktif: false, status_sync: "gagal" },
        { workspace_id: ws, meta_ad_account_id: `act_9${stamp}3`, nama: "uji hapus", aktif: true, status_sync: "gagal" },
      ])
      .select("id, nama");
    if (accError) throw accError;
    const byName = new Map(accounts.map((a) => [a.nama, a.id]));
    activeId = byName.get("uji aktif")!;
    inactiveId = byName.get("uji nonaktif")!;
    doomedId = byName.get("uji hapus")!;

    const { data: ad, error: adError } = await ctx.admin
      .from("ads")
      .insert({ workspace_id: ws, ad_account_id: doomedId, meta_ad_id: `9${stamp}`, nama_iklan: "uji" })
      .select("id")
      .single();
    if (adError) throw adError;
    adId = ad.id;
    const { error: insError } = await ctx.admin
      .from("ad_insights_daily")
      .insert({ ad_id: adId, workspace_id: ws, tanggal: "2026-11-30", spend: 125000 });
    if (insError) throw insError;
    const { error: runError } = await ctx.admin
      .from("sync_runs")
      .insert({ workspace_id: ws, ad_account_id: doomedId, status: "gagal", error: "uji" });
    if (runError) throw runError;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  it("owner workspace tidak bisa menonaktifkan atau menghapus akun iklan", async () => {
    const { data: updated } = await owner.client
      .from("ad_accounts")
      .update({ aktif: false })
      .eq("id", activeId)
      .select("id");
    expect(updated ?? []).toHaveLength(0);
    const { data: deleted } = await owner.client.from("ad_accounts").delete().eq("id", activeId).select("id");
    expect(deleted ?? []).toHaveLength(0);
    const { data } = await ctx.admin.from("ad_accounts").select("aktif").eq("id", activeId).single();
    expect(data?.aktif).toBe(true);
  });

  it("sync harian hanya mengambil akun aktif", async () => {
    const ids = (await listActiveAdAccounts(ctx.admin)).map((a) => a.id);
    expect(ids).toContain(activeId);
    expect(ids).toContain(doomedId);
    expect(ids).not.toContain(inactiveId);
  });

  it("Super Admin menonaktifkan lalu mengaktifkan lagi", async () => {
    const { data: off } = await superAdmin.client
      .from("ad_accounts")
      .update({ aktif: false })
      .eq("id", activeId)
      .select("id");
    expect(off).toHaveLength(1);
    expect((await listActiveAdAccounts(ctx.admin)).map((a) => a.id)).not.toContain(activeId);

    const { data: on } = await superAdmin.client
      .from("ad_accounts")
      .update({ aktif: true })
      .eq("id", activeId)
      .select("id");
    expect(on).toHaveLength(1);
    expect((await listActiveAdAccounts(ctx.admin)).map((a) => a.id)).toContain(activeId);
  });

  it("hapus oleh Super Admin: iklan & spend tetap, riwayat sync terhapus", async () => {
    const { data: deleted } = await superAdmin.client.from("ad_accounts").delete().eq("id", doomedId).select("id");
    expect(deleted).toHaveLength(1);

    const { data: ad } = await ctx.admin.from("ads").select("ad_account_id").eq("id", adId).single();
    expect(ad).toEqual({ ad_account_id: null });
    const { data: insights } = await ctx.admin.from("ad_insights_daily").select("spend").eq("ad_id", adId);
    expect(insights?.map((i) => Number(i.spend))).toEqual([125000]);
    const { data: runs } = await ctx.admin.from("sync_runs").select("id").eq("ad_account_id", doomedId);
    expect(runs ?? []).toHaveLength(0);
    expect((await listActiveAdAccounts(ctx.admin)).map((a) => a.id)).not.toContain(doomedId);
  });
});
