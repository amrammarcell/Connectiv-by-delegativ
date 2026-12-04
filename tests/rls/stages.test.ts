import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Tambah dan hapus stage (fungsi add_stage/delete_stage + trigger
// guard_stage_delete) di project dev. Semua data di workspace uji berawalan
// "stagead"; workspace klien tidak disentuh.

describe.skipIf(!supabaseEnabled)("RLS: tambah dan hapus stage", { timeout: 60_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("stagead") : (null as never);
  let ws: string;
  let wsOther: string;
  let owner: TestUser;
  let supervisor: TestUser;
  let cs: TestUser;
  let outsiderOwner: TestUser;

  async function stages(workspaceId = ws) {
    const { data, error } = await ctx.admin
      .from("stages")
      .select("id, nama, tipe, urutan")
      .eq("workspace_id", workspaceId)
      .order("urutan");
    if (error) throw error;
    return data as { id: string; nama: string; tipe: "normal" | "closing" | "lost"; urutan: number }[];
  }

  async function contactsIn(stageId: string, count: number, label: string) {
    const rows = Array.from({ length: count }, (_, i) => ({
      workspace_id: ws,
      nomor_hp: `62899${Date.now() % 1_000_000}${label.length}${i}`,
      nama: `stagead ${label} ${i}`,
      stage_id: stageId,
    }));
    const { data, error } = await ctx.admin.from("contacts").insert(rows).select("id");
    if (error) throw error;
    return data.map((r) => r.id);
  }

  function expectContiguous(list: Awaited<ReturnType<typeof stages>>) {
    expect(list.map((s) => s.urutan)).toEqual(list.map((_, i) => i + 1));
    expect(list.slice(-2).map((s) => s.tipe)).toEqual(["closing", "lost"]);
  }

  beforeAll(async () => {
    [ws, wsOther] = await Promise.all([ctx.workspace("a"), ctx.workspace("b")]);
    [owner, supervisor, cs, outsiderOwner] = await Promise.all([
      ctx.user("owner"),
      ctx.user("supervisor"),
      ctx.user("cs"),
      ctx.user("owner-b"),
    ]);
    await Promise.all([
      ctx.member(owner, ws, "owner"),
      ctx.member(supervisor, ws, "supervisor"),
      ctx.member(cs, ws, "cs"),
      ctx.member(outsiderOwner, wsOther, "owner"),
    ]);
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  describe("tambah stage", () => {
    it("Owner menambah stage setelah stage normal terakhir, Closing/Lost tetap di akhir", async () => {
      const { data: id, error } = await owner.client.rpc("add_stage", { ws, p_nama: "  Test Drive " });
      expect(error).toBeNull();
      const list = await stages();
      expect(list.map((s) => s.nama)).toEqual(["Baru", "Dihubungi", "Tertarik", "Negosiasi", "Test Drive", "Closing", "Lost"]);
      expect(list.find((s) => s.id === id)?.tipe).toBe("normal");
      expectContiguous(list);
    });

    it("nama yang sudah dipakai (tanpa beda huruf besar) dan nama kosong ditolak", async () => {
      const dup = await owner.client.rpc("add_stage", { ws, p_nama: "test drive" });
      expect(dup.error?.message).toMatch(/^nama_dipakai:/);
      const closing = await owner.client.rpc("add_stage", { ws, p_nama: "CLOSING" });
      expect(closing.error?.message).toMatch(/^nama_dipakai:/);
      const empty = await owner.client.rpc("add_stage", { ws, p_nama: "   " });
      expect(empty.error?.message).toMatch(/^nama_tidak_valid:/);
      expect(await stages()).toHaveLength(7);
    });

    it("maksimal 10 stage normal", async () => {
      // Workspace b milik outsiderOwner: 4 stage normal default + 6 = 10.
      for (let i = 1; i <= 6; i++) {
        const { error } = await outsiderOwner.client.rpc("add_stage", { ws: wsOther, p_nama: `Langkah ${i}` });
        expect(error).toBeNull();
      }
      const over = await outsiderOwner.client.rpc("add_stage", { ws: wsOther, p_nama: "Langkah 7" });
      expect(over.error?.message).toMatch(/^batas_stage:/);
      const list = await stages(wsOther);
      expect(list.filter((s) => s.tipe === "normal")).toHaveLength(10);
      expectContiguous(list);
    });

    it("Supervisor, CS, dan Owner workspace lain tidak bisa menambah stage", async () => {
      for (const user of [supervisor, cs, outsiderOwner]) {
        const { error } = await user.client.rpc("add_stage", { ws, p_nama: `Susupan ${user.email.slice(0, 12)}` });
        expect(error?.code).toBe("42501");
      }
      expect(await stages()).toHaveLength(7);
    });
  });

  describe("hapus stage", () => {
    it("Supervisor, CS, dan Owner workspace lain tidak bisa menghapus stage", async () => {
      const target = (await stages()).find((s) => s.nama === "Test Drive")!;
      for (const user of [supervisor, cs, outsiderOwner]) {
        const rpc = await user.client.rpc("delete_stage", { ws, p_stage: target.id });
        expect(rpc.error?.code).toBe("42501");
        const direct = await user.client.from("stages").delete().eq("id", target.id).select("id");
        expect(direct.data ?? []).toEqual([]);
      }
      // Owner b memakai id workspace-nya sendiri dengan stage workspace a.
      const cross = await outsiderOwner.client.rpc("delete_stage", { ws: wsOther, p_stage: target.id });
      expect(cross.error?.message).toMatch(/^stage_tidak_ada:/);
      expect((await stages()).some((s) => s.id === target.id)).toBe(true);
    });

    it("Closing dan Lost tidak bisa dihapus, lewat fungsi maupun DELETE langsung", async () => {
      const list = await stages();
      for (const tipe of ["closing", "lost"] as const) {
        const stage = list.find((s) => s.tipe === tipe)!;
        const rpc = await owner.client.rpc("delete_stage", { ws, p_stage: stage.id });
        expect(rpc.error?.message).toMatch(/^stage_akhir:/);
        const direct = await owner.client.from("stages").delete().eq("id", stage.id);
        expect(direct.error?.message).toMatch(/stage_akhir/);
      }
      expect(await stages()).toHaveLength(7);
    });

    it("stage berisi kontak wajib punya tujuan; tujuan tidak valid membatalkan semuanya", async () => {
      const list = await stages();
      const tertarik = list.find((s) => s.nama === "Tertarik")!;
      const closing = list.find((s) => s.tipe === "closing")!;
      const foreign = (await stages(wsOther)).find((s) => s.tipe === "normal")!;
      const ids = await contactsIn(tertarik.id, 3, "tertarik");

      const noTarget = await owner.client.rpc("delete_stage", { ws, p_stage: tertarik.id });
      expect(noTarget.error?.message).toMatch(/^tujuan_wajib:/);
      const toClosing = await owner.client.rpc("delete_stage", { ws, p_stage: tertarik.id, p_target: closing.id });
      expect(toClosing.error?.message).toMatch(/^tujuan_tidak_valid:/);
      const toForeign = await owner.client.rpc("delete_stage", { ws, p_stage: tertarik.id, p_target: foreign.id });
      expect(toForeign.error?.message).toMatch(/^tujuan_tidak_valid:/);
      const toSelf = await owner.client.rpc("delete_stage", { ws, p_stage: tertarik.id, p_target: tertarik.id });
      expect(toSelf.error?.message).toMatch(/^tujuan_tidak_valid:/);
      // DELETE langsung tidak boleh meninggalkan kontak tanpa stage.
      const direct = await owner.client.from("stages").delete().eq("id", tertarik.id);
      expect(direct.error?.message).toMatch(/stage_berisi/);

      const { data: still } = await ctx.admin.from("contacts").select("stage_id").in("id", ids);
      expect(still?.every((c) => c.stage_id === tertarik.id)).toBe(true);
      expect(await stages()).toHaveLength(7);
    });

    it("Owner menghapus stage berisi kontak: kontak dipindah, riwayat dicatat, urutan dirapikan", async () => {
      const list = await stages();
      const tertarik = list.find((s) => s.nama === "Tertarik")!;
      const negosiasi = list.find((s) => s.nama === "Negosiasi")!;
      const { data: before } = await ctx.admin.from("contacts").select("id").eq("stage_id", tertarik.id);
      const ids = before!.map((c) => c.id);
      expect(ids).toHaveLength(3);

      const { data: moved, error } = await owner.client.rpc("delete_stage", { ws, p_stage: tertarik.id, p_target: negosiasi.id });
      expect(error).toBeNull();
      expect(moved).toBe(3);

      const { data: after } = await ctx.admin.from("contacts").select("stage_id").in("id", ids);
      expect(after?.map((c) => c.stage_id)).toEqual([negosiasi.id, negosiasi.id, negosiasi.id]);
      const { data: history } = await ctx.admin
        .from("stage_history")
        .select("contact_id, ke_stage, oleh_user")
        .in("contact_id", ids)
        .eq("ke_stage", negosiasi.id);
      expect(history).toHaveLength(3);
      expect(history?.every((h) => h.oleh_user === owner.id)).toBe(true);

      const rest = await stages();
      expect(rest.map((s) => s.nama)).toEqual(["Baru", "Dihubungi", "Negosiasi", "Test Drive", "Closing", "Lost"]);
      expectContiguous(rest);
    });

    it("stage kosong bisa dihapus tanpa tujuan; menghapus stage pertama menjadikan stage berikutnya stage masuk", async () => {
      const baru = (await stages())[0]!;
      const { data: moved, error } = await owner.client.rpc("delete_stage", { ws, p_stage: baru.id });
      expect(error).toBeNull();
      expect(moved).toBe(0);
      const rest = await stages();
      expect(rest[0]).toMatchObject({ nama: "Dihubungi", tipe: "normal", urutan: 1 });
      expectContiguous(rest);
    });

    it("stage normal terakhir tidak bisa dihapus", async () => {
      let list = await stages();
      const normals = list.filter((s) => s.tipe === "normal");
      const keep = normals[normals.length - 1]!;
      const { data: contactsLeft } = await ctx.admin.from("contacts").select("id, stage_id").eq("workspace_id", ws);
      for (const s of normals.slice(0, -1)) {
        const hasContacts = contactsLeft?.some((c) => c.stage_id === s.id);
        const { error } = await owner.client.rpc("delete_stage", { ws, p_stage: s.id, p_target: hasContacts ? keep.id : null });
        expect(error).toBeNull();
      }
      list = await stages();
      expect(list.map((s) => s.tipe)).toEqual(["normal", "closing", "lost"]);
      const last = await owner.client.rpc("delete_stage", { ws, p_stage: keep.id });
      expect(last.error?.message).toMatch(/^stage_terakhir:/);
      const direct = await owner.client.from("stages").delete().eq("id", keep.id);
      expect(direct.error?.message).toMatch(/stage_terakhir/);
      expect(await stages()).toHaveLength(3);
      // Masih bisa menambah lagi setelahnya.
      const add = await owner.client.rpc("add_stage", { ws, p_nama: "Baru lagi" });
      expect(add.error).toBeNull();
      expectContiguous(await stages());
    });

    it("menghapus workspace tetap menghapus semua stage-nya (trigger tidak menghalangi cascade)", async () => {
      const temp = await ctx.workspace("tmp");
      expect(await stages(temp)).toHaveLength(6);
      const { error } = await ctx.admin.from("workspaces").delete().eq("id", temp);
      expect(error).toBeNull();
      expect(await stages(temp)).toHaveLength(0);
    });
  });
});
