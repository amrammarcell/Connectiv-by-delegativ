import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Pipeline per kolom (migrasi 20261202100000): pipeline_contacts (keyset per
// stage, p_ids) dan pipeline_counts, dengan filter kontak "hanya riwayat" di
// stage pertama. Project dev. Dilewati bila migrasi belum diterapkan.

type Row = { id: string; stage_id: string; urut: string; assigned_to: string | null };
type CountRow = { stage_id: string; total: number; riwayat: number; nilai: number };

describe.skipIf(!supabaseEnabled)("RLS: pipeline per kolom", { timeout: 90_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("pipecol") : (null as never);
  let applied = false;
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let cs1: TestUser;
  let cs2: TestUser;
  let ownerOther: TestUser;
  let stage: { baru: string; dihubungi: string; closing: string; lost: string };
  let n1: string;
  const ids: Record<string, string> = {};
  let msgSeq = 0;
  const stamp = `${Date.now()}`;

  const at = (minutesAgo: number) => new Date(Date.parse("2026-11-30T10:00:00Z") - minutesAgo * 60_000).toISOString();

  async function contact(key: string, workspaceId: string, stageId: string, assigned: string | null, minutesAgo: number, extra = {}) {
    const { data, error } = await ctx.admin
      .from("contacts")
      .insert({
        workspace_id: workspaceId,
        nomor_hp: `62812${stamp.slice(-6)}${String(Object.keys(ids).length).padStart(3, "0")}`,
        nama: `pipecol ${key}`,
        assigned_to: assigned,
        stage_id: stageId,
        pesan_terakhir_pada: at(minutesAgo),
        ...extra,
      })
      .select("id")
      .single();
    if (error) throw error;
    ids[key] = data.id;
    return data.id as string;
  }

  async function message(contactId: string, workspaceId: string, history: boolean) {
    msgSeq += 1;
    const { error } = await ctx.admin.from("messages").insert({
      workspace_id: workspaceId,
      contact_id: contactId,
      wa_message_id: `wamid.pipecol.${ctx.run}.${msgSeq}`,
      arah: "masuk",
      tipe: "text",
      isi: "halo",
      dari_history: history,
      dikirim_pada: at(100 + msgSeq),
    });
    if (error) throw error;
  }

  const counts = async (user: TestUser, args: Record<string, unknown> = {}) => {
    const { data, error } = await user.client.rpc("pipeline_counts", { ws, ...args });
    expect(error).toBeNull();
    return Object.fromEntries((data as CountRow[]).map((r) => [r.stage_id, r]));
  };
  const cards = async (user: TestUser, args: Record<string, unknown> = {}) => {
    const { data, error } = await user.client.rpc("pipeline_contacts", { ws, ...args });
    expect(error).toBeNull();
    return data as Row[];
  };

  beforeAll(async () => {
    const probe = await ctx.admin.rpc("pipeline_counts", { ws: "00000000-0000-0000-0000-000000000000" });
    applied = probe.error?.code !== "PGRST202";
    if (!applied) return;

    [ws, wsOther] = await Promise.all([ctx.workspace("a"), ctx.workspace("b")]);
    [owner, cs1, cs2, ownerOther] = await Promise.all([ctx.user("owner"), ctx.user("cs1"), ctx.user("cs2"), ctx.user("owner-b")]);
    await Promise.all([
      ctx.member(owner, ws, "owner"),
      ctx.member(cs1, ws, "cs"),
      ctx.member(cs2, ws, "cs"),
      ctx.member(ownerOther, wsOther, "owner"),
    ]);
    const { data: st } = await ctx.admin.from("stages").select("id, tipe, urutan").eq("workspace_id", ws).order("urutan");
    const normal = st!.filter((s) => s.tipe === "normal");
    stage = {
      baru: normal[0]!.id,
      dihubungi: normal[1]!.id,
      closing: st!.find((s) => s.tipe === "closing")!.id,
      lost: st!.find((s) => s.tipe === "lost")!.id,
    };
    const { data: num, error: numError } = await ctx.admin
      .from("wa_numbers")
      .insert({ workspace_id: ws, phone_number_id: `9${stamp}`, waba_id: "1", label: "Pipecol", cs_pemilik: cs1.id })
      .select("id")
      .single();
    if (numError) throw numError;
    n1 = num.id;

    // Stage pertama: satu kontak live (cs1), dua hanya riwayat, satu tanpa pesan.
    await contact("live", ws, stage.baru, cs1.id, 5, { wa_number_id_terakhir: n1 });
    await contact("hist1", ws, stage.baru, cs1.id, 1);
    await contact("hist2", ws, stage.baru, cs2.id, 2);
    await contact("kosong", ws, stage.baru, null, 3);
    await message(ids.live!, ws, true);
    await message(ids.live!, ws, false);
    await message(ids.hist1!, ws, true);
    await message(ids.hist2!, ws, true);
    await message(ids.hist2!, ws, true);

    // Stage kedua: kontak hanya riwayat tetap tampil (dipindah dengan sengaja).
    // 7 kontak cs2 untuk paginasi, dua dengan waktu sama (pemutus seri = id).
    await contact("histPindah", ws, stage.dihubungi, cs2.id, 0);
    await message(ids.histPindah!, ws, true);
    for (const [i, m] of [10, 20, 20, 30, 40, 50, 60].entries()) await contact(`p${i}`, ws, stage.dihubungi, cs2.id, m);

    // Closing: deal lama dibatalkan + deal aktif; urutan menurut deal terbaru.
    await contact("closeA", ws, stage.closing, cs1.id, 500);
    await contact("closeB", ws, stage.closing, cs1.id, 400);
    const { error: dealError } = await ctx.admin.from("deals").insert([
      { workspace_id: ws, contact_id: ids.closeA!, status: "closing", nilai: 100000, pada: at(1) },
      { workspace_id: ws, contact_id: ids.closeB!, status: "closing", nilai: 250000, pada: at(300) },
      { workspace_id: ws, contact_id: ids.closeB!, status: "closing", nilai: 999000, pada: at(200), dibatalkan_pada: new Date().toISOString(), alasan_batal: "test" },
    ]);
    if (dealError) throw dealError;

    await contact("lain", wsOther, (await ctx.admin.from("stages").select("id").eq("workspace_id", wsOther).order("urutan").limit(1).single()).data!.id, null, 1);
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  test("Owner: stage pertama tanpa kontak hanya riwayat, jumlah riwayat terpisah", async ({ skip }) => {
    if (!applied) skip();
    const c = await counts(owner);
    expect(Number(c[stage.baru]!.total)).toBe(1);
    expect(Number(c[stage.baru]!.riwayat)).toBe(3);
    expect(Number(c[stage.dihubungi]!.total)).toBe(8);
    expect(Number(c[stage.dihubungi]!.riwayat)).toBe(0);
    expect(Number(c[stage.lost]!.total)).toBe(0);

    const rows = await cards(owner, { p_stage: stage.baru });
    expect(rows.map((r) => r.id)).toEqual([ids.live]);
  });

  test("Riwayat ditampilkan: semua kontak stage pertama", async ({ skip }) => {
    if (!applied) skip();
    const c = await counts(owner, { p_tanpa_riwayat: false });
    expect(Number(c[stage.baru]!.total)).toBe(4);
    expect(Number(c[stage.baru]!.riwayat)).toBe(3);
    const rows = await cards(owner, { p_stage: stage.baru, p_tanpa_riwayat: false });
    expect(rows.map((r) => r.id)).toEqual([ids.hist1, ids.hist2, ids.kosong, ids.live]);
  });

  test("Kontak hanya riwayat di stage lain tetap tampil", async ({ skip }) => {
    if (!applied) skip();
    const rows = await cards(owner, { p_stage: stage.dihubungi });
    expect(rows[0]!.id).toBe(ids.histPindah);
  });

  test("Muatan awal (stage null): batas per stage", async ({ skip }) => {
    if (!applied) skip();
    const rows = await cards(owner, { p_batas: 2 });
    const per = (s: string) => rows.filter((r) => r.stage_id === s).length;
    expect(per(stage.baru)).toBe(1);
    expect(per(stage.dihubungi)).toBe(2);
    expect(per(stage.closing)).toBe(2);
  });

  test("Paginasi keyset stabil: tanpa duplikat, urutan sama dengan muatan penuh", async ({ skip }) => {
    if (!applied) skip();
    const full = (await cards(owner, { p_stage: stage.dihubungi, p_batas: 50 })).map((r) => r.id);
    expect(full).toHaveLength(8);
    const paged: string[] = [];
    let cursor: Row | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await cards(owner, {
        p_stage: stage.dihubungi,
        p_batas: 3,
        p_kursor_waktu: cursor?.urut ?? null,
        p_kursor_id: cursor?.id ?? null,
      });
      paged.push(...page.map((r) => r.id));
      if (page.length < 3) break;
      cursor = page[page.length - 1];
    }
    expect(paged).toEqual(full);
    // Dua kontak dengan waktu sama berurutan menurut id menurun.
    const [a, b] = [ids.p1!, ids.p2!].sort().reverse();
    expect(full.indexOf(a!)).toBeLessThan(full.indexOf(b!));
  });

  test("Closing: urut menurut deal terbaru, nilai tanpa deal batal", async ({ skip }) => {
    if (!applied) skip();
    const rows = await cards(owner, { p_stage: stage.closing });
    expect(rows.map((r) => r.id)).toEqual([ids.closeA, ids.closeB]);
    const c = await counts(owner);
    expect(Number(c[stage.closing]!.total)).toBe(2);
    expect(Number(c[stage.closing]!.nilai)).toBe(350000);
  });

  test("Filter CS dan nomor", async ({ skip }) => {
    if (!applied) skip();
    const c = await counts(owner, { p_cs: cs2.id });
    expect(Number(c[stage.baru]!.total)).toBe(0);
    expect(Number(c[stage.baru]!.riwayat)).toBe(1);
    expect(Number(c[stage.dihubungi]!.total)).toBe(8);
    const byNumber = await cards(owner, { p_wa_number: n1 });
    expect(byNumber.map((r) => r.id)).toEqual([ids.live]);
  });

  test("CS hanya melihat kontak miliknya", async ({ skip }) => {
    if (!applied) skip();
    const c = await counts(cs1);
    expect(Number(c[stage.baru]!.total)).toBe(1);
    expect(Number(c[stage.baru]!.riwayat)).toBe(1);
    expect(Number(c[stage.dihubungi]!.total)).toBe(0);
    const rows = await cards(cs1, { p_tanpa_riwayat: false });
    expect(rows.every((r) => r.assigned_to === cs1.id)).toBe(true);
    expect(rows.map((r) => r.id).sort()).toEqual([ids.live, ids.hist1, ids.closeA, ids.closeB].sort());
  });

  test("Workspace lain kosong", async ({ skip }) => {
    if (!applied) skip();
    expect(await cards(ownerOther)).toEqual([]);
    expect(Object.keys(await counts(ownerOther))).toHaveLength(0);
  });

  test("p_ids: hanya kontak yang lolos filter", async ({ skip }) => {
    if (!applied) skip();
    const rows = await cards(owner, { p_ids: [ids.live, ids.hist1, ids.p0, ids.lain] });
    expect(rows.map((r) => r.id).sort()).toEqual([ids.live, ids.p0].sort());
  });

  test("Kontak hanya riwayat yang chat lagi otomatis tampil", async ({ skip }) => {
    if (!applied) skip();
    await message(ids.hist1!, ws, false);
    const rows = await cards(owner, { p_stage: stage.baru });
    expect(rows.map((r) => r.id).sort()).toEqual([ids.live, ids.hist1].sort());
    const c = await counts(owner);
    expect(Number(c[stage.baru]!.total)).toBe(2);
    expect(Number(c[stage.baru]!.riwayat)).toBe(2);
  });
});
