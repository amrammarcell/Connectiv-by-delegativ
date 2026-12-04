import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NormalizedMessage } from "@/lib/whatsapp/adapter";
import { ingestAll, ingestMessage } from "@/lib/whatsapp/processor";
import { createTestContext, supabaseEnabled, type TestUser } from "../helpers/supabase";

// Satu percakapan per (nomor HP pelanggan, nomor sales) — migrasi
// 20261205100000_thread_per_number. Project Supabase dev; data uji di
// workspace sendiri yang dihapus setelah test.

describe.skipIf(!supabaseEnabled)("ingest_message: satu thread per nomor sales", { timeout: 60_000 }, () => {
  const ctx = supabaseEnabled ? createTestContext("thread") : (null as never);
  const pn1 = `uji-t1-${Math.random().toString(36).slice(2)}`;
  const pn2 = `uji-t2-${Math.random().toString(36).slice(2)}`;
  let ws: string;
  let cs1: TestUser;
  let cs2: TestUser;
  let n1: string;
  let n2: string;
  const base = Date.now() - 60 * 60 * 1000;
  const at = (minutes: number) => new Date(base + minutes * 60 * 1000);

  const msg = (over: Partial<NormalizedMessage>): NormalizedMessage => ({
    phoneNumberId: pn1,
    waMessageId: `wamid.${ctx.run}.${Math.random().toString(36).slice(2)}`,
    direction: "masuk",
    customerPhone: "6281200000201",
    customerName: "Sinta",
    type: "text",
    text: "Halo",
    media: null,
    referral: null,
    sentAt: at(0),
    fromHistory: false,
    ...over,
  });

  const thread = async (phone: string, numberId: string) => {
    const { data, error } = await ctx.admin
      .from("contacts")
      .select("*, stages(nama, tipe)")
      .eq("workspace_id", ws)
      .eq("nomor_hp", phone)
      .eq("wa_number_id", numberId)
      .single();
    if (error) throw error;
    return data;
  };

  beforeAll(async () => {
    ws = await ctx.workspace("a");
    [cs1, cs2] = await Promise.all([ctx.user("cs1"), ctx.user("cs2")]);
    await Promise.all([ctx.member(cs1, ws, "cs"), ctx.member(cs2, ws, "cs")]);
    const { data, error } = await ctx.admin
      .from("wa_numbers")
      .insert([
        { workspace_id: ws, phone_number_id: pn1, waba_id: "uji", label: "Sales 1", cs_pemilik: cs1.id },
        { workspace_id: ws, phone_number_id: pn2, waba_id: "uji", label: "Sales 2", cs_pemilik: cs2.id },
      ])
      .select("id, phone_number_id");
    if (error) throw error;
    n1 = data.find((n) => n.phone_number_id === pn1)!.id;
    n2 = data.find((n) => n.phone_number_id === pn2)!.id;
  });

  afterAll(async () => {
    if (supabaseEnabled) await ctx.cleanup();
  });

  it("nomor HP sama ke dua nomor sales → dua kontak, masing-masing milik CS pemilik nomornya", async () => {
    const phone = "6281200000201";
    expect(await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(1), text: "ke sales 1" }))).toBe(
      "inserted",
    );
    expect(await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn2, sentAt: at(2), text: "ke sales 2" }))).toBe(
      "inserted",
    );
    const { data: all } = await ctx.admin.from("contacts").select("id").eq("workspace_id", ws).eq("nomor_hp", phone);
    expect(all).toHaveLength(2);

    const t1 = await thread(phone, n1);
    const t2 = await thread(phone, n2);
    expect(t1).toMatchObject({ assigned_to: cs1.id, wa_number_id_terakhir: n1, pesan_terakhir_cuplikan: "ke sales 1", nama: "Sinta" });
    expect(t2).toMatchObject({ assigned_to: cs2.id, wa_number_id_terakhir: n2, pesan_terakhir_cuplikan: "ke sales 2", nama: "Sinta" });
    expect(t1.stages.nama).toBe("Baru");
    expect(t2.stages.nama).toBe("Baru");

    const { data: m1 } = await ctx.admin.from("messages").select("isi, wa_number_id").eq("contact_id", t1.id);
    expect(m1).toEqual([{ isi: "ke sales 1", wa_number_id: n1 }]);

    // RLS: CS hanya melihat thread nomornya sendiri.
    const { data: seen1 } = await cs1.client.from("contacts").select("id").eq("workspace_id", ws).eq("nomor_hp", phone);
    const { data: seen2 } = await cs2.client.from("contacts").select("id").eq("workspace_id", ws).eq("nomor_hp", phone);
    expect(seen1!.map((c) => c.id)).toEqual([t1.id]);
    expect(seen2!.map((c) => c.id)).toEqual([t2.id]);
  });

  it("balasan dari HP (echo) dan riwayat masuk ke thread nomornya; status menunggu per thread", async () => {
    const phone = "6281200000202";
    await ingestAll(ctx.admin, [
      msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(10), text: "tanya 1" }),
      msg({ customerPhone: phone, phoneNumberId: pn2, sentAt: at(11), text: "tanya 2" }),
      // CS nomor 2 membalas dari HP.
      msg({ customerPhone: phone, phoneNumberId: pn2, direction: "keluar", sentAt: at(12), text: "jawab 2" }),
      // Riwayat lama di nomor 1.
      msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(5), text: "riwayat 1", fromHistory: true }),
    ]);
    const t1 = await thread(phone, n1);
    const t2 = await thread(phone, n2);
    expect(t1.menunggu_balasan_sejak).not.toBeNull();
    expect(t1.pesan_terakhir_cuplikan).toBe("tanya 1");
    expect(t2.menunggu_balasan_sejak).toBeNull();
    expect(t2).toMatchObject({ arah_pesan_terakhir: "keluar", pesan_terakhir_cuplikan: "jawab 2" });

    const { data: m1 } = await ctx.admin.from("messages").select("isi").eq("contact_id", t1.id).order("dikirim_pada");
    const { data: m2 } = await ctx.admin.from("messages").select("isi").eq("contact_id", t2.id).order("dikirim_pada");
    expect(m1!.map((m) => m.isi)).toEqual(["riwayat 1", "tanya 1"]);
    expect(m2!.map((m) => m.isi)).toEqual(["tanya 2", "jawab 2"]);
  });

  it("buka ulang Closing/Lost hanya untuk thread nomor yang dichat lagi", async () => {
    const phone = "6281200000203";
    await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(20) }));
    await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn2, sentAt: at(21) }));
    const { data: closing } = await ctx.admin.from("stages").select("id").eq("workspace_id", ws).eq("tipe", "closing").single();
    const t1 = await thread(phone, n1);
    await ctx.admin.from("contacts").update({ stage_id: closing!.id }).eq("id", t1.id);

    // Chat baru ke nomor 2: thread nomor 1 tetap Closing.
    await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn2, sentAt: at(22) }));
    expect((await thread(phone, n1)).stages.tipe).toBe("closing");

    // Chat baru ke nomor 1: thread nomor 1 dibuka ulang.
    await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(23) }));
    expect((await thread(phone, n1)).stages.nama).toBe("Baru");
  });

  it("atribusi first-touch per thread", async () => {
    const phone = "6281200000204";
    await ingestMessage(ctx.admin, msg({ customerPhone: phone, phoneNumberId: pn1, sentAt: at(30) }));
    await ingestMessage(
      ctx.admin,
      msg({ customerPhone: phone, phoneNumberId: pn2, sentAt: at(31), referral: { source_id: "AD-T2", headline: "Promo nomor 2" } }),
    );
    expect(await thread(phone, n1)).toMatchObject({ sumber: "organik", ad_id: null });
    expect(await thread(phone, n2)).toMatchObject({ sumber: "ctwa", ad_id: "AD-T2", referral_headline: "Promo nomor 2" });
  });
});
