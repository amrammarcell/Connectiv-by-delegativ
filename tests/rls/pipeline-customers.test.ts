import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Pipeline satu kartu per pelanggan (migrasi 20261220100000_pipeline_per_customer):
// kolom = thread paling maju, chip semua thread, jumlah = pelanggan unik,
// "hanya riwayat" per pelanggan, CS tetap satu kartu per threadnya.

type Card = { id: string; stage_id: string; nomor_hp: string; threads: { id: string; wa_number_id: string; stage_id: string }[] };
type Count = { stage_id: string; total: number; riwayat: number; nilai: number };

describe.skipIf(!supabaseEnabled)("pipeline per pelanggan", { timeout: 90_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("pipecust") : (null as never);
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let supervisor: TestUser;
  let cs1: TestUser;
  let ownerOther: TestUser;
  let n1: string;
  let n2: string;
  let baru: string;
  let maju: string;
  let closing: string;
  let lost: string;
  const t: Record<string, string> = {};
  const base = Date.now();
  let seq = 0;

  async function thread(key: string, phone: string, numberId: string, stageId: string, assigned: string | null, ago: number) {
    const { data, error } = await ctx.admin
      .from("contacts")
      .insert({
        workspace_id: ws,
        nomor_hp: phone,
        wa_number_id: numberId,
        wa_number_id_terakhir: numberId,
        nama: `Pelanggan ${phone.slice(-2)}`,
        assigned_to: assigned,
        stage_id: stageId,
        pesan_terakhir_pada: new Date(base - ago * 60_000).toISOString(),
        arah_pesan_terakhir: "masuk",
      })
      .select("id")
      .single();
    if (error) throw error;
    t[key] = data.id;
  }

  async function message(key: string, history: boolean) {
    const { error } = await ctx.admin.from("messages").insert({
      workspace_id: ws,
      contact_id: t[key],
      wa_number_id: null,
      wa_message_id: `wamid.pipecust.${ctx.run}.${++seq}`,
      arah: "masuk",
      tipe: "text",
      isi: history ? "riwayat" : "live",
      dari_history: history,
      dikirim_pada: new Date(base - 60 * 60_000).toISOString(),
    });
    if (error) throw error;
  }

  const counts = async (user: TestUser, extra: Record<string, unknown> = {}) => {
    const { data, error } = await user.client.rpc("pipeline_customer_counts", { ws, ...extra });
    expect(error).toBeNull();
    return Object.fromEntries((data as Count[]).map((r) => [r.stage_id, { total: Number(r.total), riwayat: Number(r.riwayat), nilai: Number(r.nilai) }]));
  };
  const cards = async (user: TestUser, extra: Record<string, unknown> = {}) => {
    const { data, error } = await user.client.rpc("pipeline_customers", { ws, ...extra });
    expect(error).toBeNull();
    return data as Card[];
  };

  beforeAll(async () => {
    [ws, wsOther] = await Promise.all([ctx.workspace("a"), ctx.workspace("b")]);
    [owner, supervisor, cs1, ownerOther] = await Promise.all([
      ctx.user("owner"),
      ctx.user("supervisor"),
      ctx.user("cs1"),
      ctx.user("owner-b"),
    ]);
    const cs2 = await ctx.user("cs2");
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
        { workspace_id: ws, phone_number_id: `6${stamp}1`, waba_id: "1", label: "Rizal", cs_pemilik: cs1.id },
        { workspace_id: ws, phone_number_id: `6${stamp}2`, waba_id: "1", label: "Akwang", cs_pemilik: cs2.id },
      ])
      .select("id, label");
    if (numError) throw numError;
    n1 = nums.find((n) => n.label === "Rizal")!.id;
    n2 = nums.find((n) => n.label === "Akwang")!.id;

    const { data: stages } = await ctx.admin.from("stages").select("id, tipe, urutan").eq("workspace_id", ws).order("urutan");
    const normal = stages!.filter((s) => s.tipe === "normal");
    baru = normal[0]!.id;
    maju = normal[2]!.id;
    closing = stages!.find((s) => s.tipe === "closing")!.id;
    lost = stages!.find((s) => s.tipe === "lost")!.id;

    // P1: Rizal di stage normal ke-3, Akwang di Baru → kolom ke-3, utama = Rizal.
    await thread("p1r", "6281200000801", n1, maju, cs1.id, 30);
    await thread("p1a", "6281200000801", n2, baru, cs2.id, 5);
    // P2: Rizal Closing (deal), Akwang Lost → Closing.
    await thread("p2r", "6281200000802", n1, closing, cs1.id, 40);
    await thread("p2a", "6281200000802", n2, lost, cs2.id, 20);
    // P3: semua Lost → Lost.
    await thread("p3r", "6281200000803", n1, lost, cs1.id, 50);
    await thread("p3a", "6281200000803", n2, lost, cs2.id, 45);
    // P4: satu thread Akwang di Baru (live).
    await thread("p4a", "6281200000804", n2, baru, cs2.id, 10);
    // P5: dua thread di Baru, semuanya hanya riwayat → disembunyikan.
    await thread("p5r", "6281200000805", n1, baru, cs1.id, 60);
    await thread("p5a", "6281200000805", n2, baru, cs2.id, 61);
    // P6: Rizal hanya riwayat, Akwang live → pelanggan tampil.
    await thread("p6r", "6281200000806", n1, baru, cs1.id, 15);
    await thread("p6a", "6281200000806", n2, baru, cs2.id, 16);

    for (const key of ["p1r", "p1a", "p2r", "p2a", "p3r", "p3a", "p4a", "p6a"]) await message(key, false);
    for (const key of ["p5r", "p5a", "p6r"]) await message(key, true);

    const { error: dealError } = await ctx.admin
      .from("deals")
      .insert({ workspace_id: ws, contact_id: t.p2r, status: "closing", nilai: 500000 });
    if (dealError) throw dealError;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  it("Owner: jumlah per kolom = pelanggan unik, riwayat per pelanggan, nilai Closing", async () => {
    const c = await counts(owner);
    expect(c[maju]).toMatchObject({ total: 1 });
    expect(c[closing]).toMatchObject({ total: 1, nilai: 500000 });
    expect(c[lost]).toMatchObject({ total: 1 });
    // P4 dan P6 tampil; P5 hanya riwayat.
    expect(c[baru]).toMatchObject({ total: 2, riwayat: 1 });
    // Riwayat ditampilkan: P5 ikut dihitung.
    expect((await counts(owner, { p_tanpa_riwayat: false }))[baru]!.total).toBe(3);
  });

  it("Owner dan Supervisor: satu kartu per pelanggan di kolom thread paling maju, chip semua thread", async () => {
    for (const user of [owner, supervisor]) {
      const all = await cards(user);
      const byPhone = Object.fromEntries(all.map((k) => [k.nomor_hp, k]));
      expect(all.filter((k) => k.nomor_hp === "6281200000801")).toHaveLength(1);
      expect(byPhone["6281200000801"]).toMatchObject({ id: t.p1r, stage_id: maju });
      expect(byPhone["6281200000801"]!.threads.map((x) => [x.id, x.stage_id])).toEqual([
        [t.p1r, maju],
        [t.p1a, baru],
      ]);
      expect(byPhone["6281200000802"]).toMatchObject({ id: t.p2r, stage_id: closing });
      expect(byPhone["6281200000803"]!.stage_id).toBe(lost);
      expect(byPhone["6281200000803"]!.threads).toHaveLength(2);
      expect(byPhone["6281200000805"]).toBeUndefined();
      // Stage sama: thread dengan pesan terbaru (Rizal) jadi utama.
      expect(byPhone["6281200000806"]).toMatchObject({ id: t.p6r, stage_id: baru });
      expect(byPhone["6281200000806"]!.threads).toHaveLength(2);
    }
  });

  it("realtime (p_ids): thread lain pelanggan mengembalikan kartu pelanggannya", async () => {
    const rows = await cards(owner, { p_ids: [t.p1a] });
    expect(rows.map((k) => k.id)).toEqual([t.p1r]);
  });

  it("filter nomor berlaku per thread sebelum digabung", async () => {
    const rows = await cards(owner, { p_wa_number: n2 });
    const p1 = rows.find((k) => k.nomor_hp === "6281200000801")!;
    expect(p1).toMatchObject({ id: t.p1a, stage_id: baru });
    expect(p1.threads).toHaveLength(1);
    const c = await counts(owner, { p_wa_number: n2 });
    expect(c[baru]).toMatchObject({ total: 3, riwayat: 1 });
    expect(c[lost]!.total).toBe(2);
  });

  it("CS: tidak digabung, satu kartu per threadnya sendiri", async () => {
    const rows = await cards(cs1);
    expect(rows.every((k) => k.threads.length === 1)).toBe(true);
    expect(rows.map((k) => k.id).sort()).toEqual([t.p1r, t.p2r, t.p3r].sort());
    const c = await counts(cs1);
    expect(c[maju]!.total).toBe(1);
    expect(c[closing]!.total).toBe(1);
    expect(c[lost]!.total).toBe(1);
    // p5r dan p6r hanya riwayat (thread Akwang P6 tidak terlihat oleh CS ini).
    expect(c[baru]).toMatchObject({ total: 0, riwayat: 2 });
  });

  it("workspace lain dan anon tidak mendapat apa pun", async () => {
    expect(await cards(ownerOther)).toEqual([]);
    const anon = await ctx.anon().rpc("pipeline_customers", { ws });
    expect(anon.error).not.toBeNull();
  });
});
