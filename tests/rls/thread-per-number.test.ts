import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Satu thread per (nomor HP, nomor sales): pemisahan kontak lama
// (20261205110000_split_multi_number_contacts, dijalankan pada fixture di
// workspace uji sendiri), "juga chat dengan" (contact_other_threads), dan
// pelanggan unik di dashboard (20261205100000_thread_per_number).

type SplitResult = {
  kontak_dipecah: number;
  thread_baru: number;
  thread_dipakai_ulang: number;
  pesan_dipindah: number;
  dilewati: { contact_id: string }[];
};

describe.skipIf(!supabaseEnabled)("thread per nomor: pemisahan, RLS, juga chat dengan", { timeout: 90_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("tpn") : (null as never);
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let supervisor: TestUser;
  let cs1: TestUser;
  let cs2: TestUser;
  let ownerOther: TestUser;
  let n1: string;
  let n2: string;
  let n3: string;
  let firstStage: string;
  // A: pesan di n1, n2, n3; di-assign ke cs2 (pemilik n2), nomor thread belum diisi.
  let contactA: string;
  // Thread n3 untuk pelanggan A yang sudah ada (pesan baru setelah migrasi 100000).
  let contactA3: string;
  // B: thread n1, tetapi pesan pertama (pembawa iklan) masuk ke n2.
  let contactB: string;
  // C: punya deal → tidak dipecah.
  let contactC: string;
  let firstRun: SplitResult;

  const P_A = "6281200000701";
  const P_B = "6281200000702";
  const P_C = "6281200000703";
  // Satu titik waktu acuan: `referral_pada` kontak harus sama persis dengan
  // `dikirim_pada` pesan pembawa iklan (ingest_message menyimpan nilai yang
  // sama), jadi dua pemanggilan dengan menit yang sama wajib identik.
  const now = Date.now();
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  let seq = 0;

  async function insertContact(row: Record<string, unknown>) {
    const { data, error } = await ctx.admin
      .from("contacts")
      .insert({ workspace_id: ws, stage_id: firstStage, ...row })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  async function insertMessages(contactId: string, rows: { n: string; arah: "masuk" | "keluar"; isi: string; ago: number }[]) {
    const { error } = await ctx.admin.from("messages").insert(
      rows.map((r) => ({
        workspace_id: ws,
        contact_id: contactId,
        wa_number_id: r.n,
        wa_message_id: `wamid.tpn.${ctx.run}.${++seq}`,
        arah: r.arah,
        tipe: "text",
        isi: r.isi,
        dikirim_pada: minutesAgo(r.ago),
      })),
    );
    if (error) throw error;
  }

  const threadOf = async (phone: string, numberId: string) => {
    const { data, error } = await ctx.admin
      .from("contacts")
      .select("*")
      .eq("workspace_id", ws)
      .eq("nomor_hp", phone)
      .eq("wa_number_id", numberId)
      .single();
    if (error) throw error;
    return data;
  };
  const messagesOf = async (contactId: string) => {
    const { data } = await ctx.admin.from("messages").select("isi, wa_number_id").eq("contact_id", contactId).order("dikirim_pada");
    return data!.map((m) => m.isi);
  };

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
        { workspace_id: ws, phone_number_id: `7${stamp}1`, waba_id: "1", label: "Nomor Satu", cs_pemilik: cs1.id, tersambung_pada: minutesAgo(300) },
        { workspace_id: ws, phone_number_id: `7${stamp}2`, waba_id: "1", label: "Nomor Dua", cs_pemilik: cs2.id, tersambung_pada: minutesAgo(200) },
        { workspace_id: ws, phone_number_id: `7${stamp}3`, waba_id: "1", label: "Nomor Tiga", cs_pemilik: null, tersambung_pada: minutesAgo(100) },
      ])
      .select("id, label");
    if (numError) throw numError;
    n1 = nums.find((n) => n.label === "Nomor Satu")!.id;
    n2 = nums.find((n) => n.label === "Nomor Dua")!.id;
    n3 = nums.find((n) => n.label === "Nomor Tiga")!.id;
    const { data: stage } = await ctx.admin
      .from("stages")
      .select("id")
      .eq("workspace_id", ws)
      .eq("tipe", "normal")
      .order("urutan")
      .limit(1)
      .single();
    firstStage = stage!.id;

    // --- Keadaan sebelum pemisahan (seperti data hurricane) ---
    contactA = await insertContact({
      nomor_hp: P_A,
      nama: "Lynx",
      assigned_to: cs2.id,
      wa_number_id: null,
      wa_number_id_terakhir: n3,
      sumber: "ctwa",
      ad_id: "AD-A",
      referral_pada: minutesAgo(50),
      pesan_terakhir_pada: minutesAgo(30),
      pesan_terakhir_cuplikan: "A ke n3",
      arah_pesan_terakhir: "masuk",
      menunggu_balasan_sejak: minutesAgo(30),
    });
    await insertMessages(contactA, [
      { n: n1, arah: "masuk", isi: "A ke n1", ago: 60 },
      { n: n2, arah: "masuk", isi: "A ke n2 (iklan)", ago: 50 },
      { n: n1, arah: "keluar", isi: "n1 membalas A", ago: 40 },
      { n: n3, arah: "masuk", isi: "A ke n3", ago: 30 },
    ]);
    contactA3 = await insertContact({
      nomor_hp: P_A,
      nama: null,
      assigned_to: null,
      wa_number_id: n3,
      wa_number_id_terakhir: n3,
      pesan_terakhir_pada: minutesAgo(20),
      pesan_terakhir_cuplikan: "A ke n3 lagi",
      arah_pesan_terakhir: "masuk",
    });
    await insertMessages(contactA3, [{ n: n3, arah: "masuk", isi: "A ke n3 lagi", ago: 20 }]);

    contactB = await insertContact({
      nomor_hp: P_B,
      nama: "Budi",
      assigned_to: cs1.id,
      wa_number_id: n1,
      wa_number_id_terakhir: n1,
      sumber: "ctwa",
      ad_id: "AD-B",
      referral_headline: "Promo B",
      referral_pada: minutesAgo(60),
      pesan_terakhir_pada: minutesAgo(30),
      arah_pesan_terakhir: "masuk",
    });
    await insertMessages(contactB, [
      { n: n2, arah: "masuk", isi: "B ke n2 (iklan)", ago: 60 },
      { n: n1, arah: "masuk", isi: "B ke n1", ago: 30 },
    ]);

    contactC = await insertContact({ nomor_hp: P_C, nama: "Cici", assigned_to: cs1.id, wa_number_id: n1, wa_number_id_terakhir: n2 });
    await insertMessages(contactC, [
      { n: n1, arah: "masuk", isi: "C ke n1", ago: 60 },
      { n: n2, arah: "masuk", isi: "C ke n2", ago: 30 },
    ]);
    const { error: dealError } = await ctx.admin
      .from("deals")
      .insert({ workspace_id: ws, contact_id: contactC, status: "closing", nilai: 100000 });
    if (dealError) throw dealError;

    // Owner sudah membaca kontak A sebelum dipecah.
    const { error: readError } = await ctx.admin
      .from("contact_reads")
      .insert({ user_id: owner.id, contact_id: contactA, workspace_id: ws, dibaca_pada: new Date().toISOString() });
    if (readError) throw readError;

    const { data, error } = await ctx.admin.rpc("split_multi_number_contacts", { p_workspace: ws });
    if (error) throw error;
    firstRun = data as SplitResult;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  describe("split_multi_number_contacts", () => {
    it("melaporkan jumlah dan melewati kontak yang punya deal", () => {
      expect(firstRun).toMatchObject({ kontak_dipecah: 2, thread_baru: 2, thread_dipakai_ulang: 1, pesan_dipindah: 4 });
      expect(firstRun.dilewati.map((s) => s.contact_id)).toEqual([contactC]);
    });

    it("kontak asli tetap untuk nomor milik CS yang di-assign; ringkasan dihitung ulang", async () => {
      const a = await threadOf(P_A, n2);
      expect(a.id).toBe(contactA);
      expect(a).toMatchObject({
        assigned_to: cs2.id,
        wa_number_id_terakhir: n2,
        pesan_terakhir_cuplikan: "A ke n2 (iklan)",
        arah_pesan_terakhir: "masuk",
        // Pesan pembawa iklan masuk ke nomor ini, jadi atribusi tetap di sini.
        sumber: "ctwa",
        ad_id: "AD-A",
      });
      const { data: adMsg } = await ctx.admin.from("messages").select("dikirim_pada").eq("contact_id", contactA).single();
      expect(new Date(a.menunggu_balasan_sejak).getTime()).toBe(new Date(adMsg!.dikirim_pada).getTime());
      expect(await messagesOf(contactA)).toEqual(["A ke n2 (iklan)"]);
    });

    it("thread baru untuk nomor lain: stage awal, milik CS pemilik nomor, pesan + status baca ikut pindah", async () => {
      const a1 = await threadOf(P_A, n1);
      expect(a1).toMatchObject({
        nama: "Lynx",
        assigned_to: cs1.id,
        stage_id: firstStage,
        wa_number_id_terakhir: n1,
        pesan_terakhir_cuplikan: "n1 membalas A",
        arah_pesan_terakhir: "keluar",
        menunggu_balasan_sejak: null,
        sumber: "organik",
      });
      expect(await messagesOf(a1.id)).toEqual(["A ke n1", "n1 membalas A"]);
      const { data: reads } = await ctx.admin.from("contact_reads").select("contact_id").eq("user_id", owner.id);
      expect(reads!.map((r) => r.contact_id)).toContain(a1.id);
    });

    it("thread yang sudah ada untuk nomor itu dipakai ulang", async () => {
      const a3 = await threadOf(P_A, n3);
      expect(a3.id).toBe(contactA3);
      expect(a3).toMatchObject({ nama: "Lynx", pesan_terakhir_cuplikan: "A ke n3 lagi" });
      expect(await messagesOf(contactA3)).toEqual(["A ke n3", "A ke n3 lagi"]);
    });

    it("atribusi pindah ke thread tempat pesan iklan masuk", async () => {
      const b = await threadOf(P_B, n1);
      const b2 = await threadOf(P_B, n2);
      expect(b.id).toBe(contactB);
      expect(b).toMatchObject({ sumber: "organik", ad_id: null, pesan_terakhir_cuplikan: "B ke n1" });
      expect(b2).toMatchObject({ sumber: "ctwa", ad_id: "AD-B", referral_headline: "Promo B", assigned_to: cs2.id });
      expect(await messagesOf(b2.id)).toEqual(["B ke n2 (iklan)"]);
    });

    it("kontak dengan deal tidak berubah", async () => {
      expect(await messagesOf(contactC)).toEqual(["C ke n1", "C ke n2"]);
    });

    it("idempoten: dijalankan ulang tidak mengubah apa pun", async () => {
      const { data, error } = await ctx.admin.rpc("split_multi_number_contacts", { p_workspace: ws });
      expect(error).toBeNull();
      expect(data).toMatchObject({ kontak_dipecah: 0, thread_baru: 0, thread_dipakai_ulang: 0, pesan_dipindah: 0 });
      const { count } = await ctx.admin.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
      expect(count).toBe(6);
    });

    it("user biasa tidak bisa menjalankan pemisahan", async () => {
      const { error } = await owner.client.rpc("split_multi_number_contacts", { p_workspace: ws });
      expect(error).not.toBeNull();
    });
  });

  describe("RLS setelah pemisahan", () => {
    it("CS hanya melihat thread miliknya", async () => {
      const { data: mine1 } = await cs1.client.from("contacts").select("nomor_hp, wa_number_id").eq("workspace_id", ws).in("nomor_hp", [P_A, P_B]);
      expect(mine1!.map((c) => `${c.nomor_hp}:${c.wa_number_id}`).sort()).toEqual([`${P_A}:${n1}`, `${P_B}:${n1}`].sort());
      const { data: mine2 } = await cs2.client.from("contacts").select("nomor_hp, wa_number_id").eq("workspace_id", ws).in("nomor_hp", [P_A, P_B]);
      expect(mine2!.map((c) => `${c.nomor_hp}:${c.wa_number_id}`).sort()).toEqual([`${P_A}:${n2}`, `${P_B}:${n2}`].sort());
    });
  });

  describe("contact_other_threads", () => {
    it("Owner dan Supervisor melihat thread lain dengan nomor HP sama", async () => {
      for (const user of [owner, supervisor]) {
        const { data, error } = await user.client.rpc("contact_other_threads", { ws, p_contact: contactA });
        expect(error).toBeNull();
        expect((data as { wa_number_id: string }[]).map((t) => t.wa_number_id).sort()).toEqual([n1, n3].sort());
      }
    });

    it("CS tidak pernah mendapat thread lain, termasuk untuk threadnya sendiri", async () => {
      const own = await cs2.client.rpc("contact_other_threads", { ws, p_contact: contactA });
      expect(own.error).toBeNull();
      expect(own.data).toEqual([]);
      const a1 = await threadOf(P_A, n1);
      const fromCs1 = await cs1.client.rpc("contact_other_threads", { ws, p_contact: a1.id });
      expect(fromCs1.data).toEqual([]);
    });

    it("workspace lain dan anon tidak mendapat apa pun", async () => {
      const foreign = await ownerOther.client.rpc("contact_other_threads", { ws, p_contact: contactA });
      expect(foreign.data ?? []).toEqual([]);
      const anon = await ctx.anon().rpc("contact_other_threads", { ws, p_contact: contactA });
      expect(anon.error).not.toBeNull();
    });
  });

  describe("dashboard_unique_customers", () => {
    it("Owner: 6 thread, 3 pelanggan unik; CS hanya threadnya", async () => {
      const args = { ws, dari: day(-1), sampai: day(1) };
      const { data, error } = await owner.client.rpc("dashboard_unique_customers", args);
      expect(error).toBeNull();
      expect(Number(data)).toBe(3);
      const forCs = await owner.client.rpc("dashboard_unique_customers", { ...args, p_cs: cs2.id });
      expect(Number(forCs.data)).toBe(2);
      const cs = await cs1.client.rpc("dashboard_unique_customers", args);
      // cs1: thread A-n1, B, C.
      expect(Number(cs.data)).toBe(3);
      const foreign = await ownerOther.client.rpc("dashboard_unique_customers", args);
      expect(Number(foreign.data)).toBe(0);
    });
  });
});
