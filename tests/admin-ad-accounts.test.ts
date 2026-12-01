import { beforeEach, describe, expect, it, vi } from "vitest";

// Otorisasi server action akun iklan di /admin: bukan Super Admin ditolak
// sebelum menyentuh database; Super Admin mengubah lewat client sesi (RLS).

const mocks = vi.hoisted(() => ({
  requireSuperAdmin: vi.fn(),
  createClient: vi.fn(),
  createAdminClient: vi.fn(() => ({ admin: true })),
  refresh: vi.fn(),
  resolveAdSyncAlertIfHealthy: vi.fn(async () => true),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: mocks.refresh, updateTag: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/alerts", () => ({ resolveAdSyncAlertIfHealthy: mocks.resolveAdSyncAlertIfHealthy }));
vi.mock("@/lib/accounts", () => ({ ensureUser: vi.fn() }));
vi.mock("@/lib/workspace-data", () => ({ isWorkspaceMember: vi.fn() }));
vi.mock("@/lib/workspace-cache", () => ({ workspaceTags: {} }));
vi.mock("@/lib/env.server", () => ({ metaAdsEnv: () => ({ META_ADS_ACCESS_TOKEN: "x", META_GRAPH_VERSION: "v1" }) }));
vi.mock("@/lib/meta-ads/sync", () => ({ syncAdAccount: vi.fn() }));
vi.mock("@/lib/whatsapp/processor", () => ({ processPendingEvents: vi.fn() }));

const { deleteAdAccount, setAdAccountActive, syncAdAccountNow } = await import("@/app/admin/actions");

const ID = "7b0d6c2e-5f3a-4b1e-9c8d-2a1f0e3d4c5b";

type Call = { op: string; payload?: unknown; id?: unknown };

// Client sesi palsu: mencatat operasi dan mengembalikan baris yang terdampak.
function fakeSession(rows: { meta_ad_account_id: string; aktif?: boolean }[]) {
  const calls: Call[] = [];
  const builder = (op: string, payload?: unknown) => {
    const entry: Call = { op, payload };
    calls.push(entry);
    const chain = {
      eq: (_col: string, v: unknown) => {
        entry.id = v;
        return chain;
      },
      select: () => chain,
      maybeSingle: async () => ({ data: rows[0] ? { id: ID, workspace_id: "w", ...rows[0] } : null }),
      then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null }),
    };
    return chain;
  };
  return {
    calls,
    client: {
      from: () => ({
        update: (p: unknown) => builder("update", p),
        delete: () => builder("delete"),
        select: () => builder("select"),
      }),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("akses non Super Admin", () => {
  beforeEach(() => {
    mocks.requireSuperAdmin.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));
  });

  it.each([
    ["setAdAccountActive", () => setAdAccountActive(ID, false)],
    ["deleteAdAccount", () => deleteAdAccount(ID)],
  ])("%s ditolak tanpa menyentuh database", async (_name, call) => {
    await expect(call()).rejects.toThrow("404");
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("Super Admin", () => {
  beforeEach(() => {
    mocks.requireSuperAdmin.mockResolvedValue({ id: "u", isSuperAdmin: true });
  });

  it("menonaktifkan akun lewat client sesi lalu mencoba menutup alert", async () => {
    const s = fakeSession([{ meta_ad_account_id: "act_123" }]);
    mocks.createClient.mockResolvedValue(s.client);
    const res = await setAdAccountActive(ID, false);
    expect(res.success).toContain("dinonaktifkan");
    expect(s.calls[0]).toMatchObject({ op: "update", payload: { aktif: false }, id: ID });
    expect(mocks.resolveAdSyncAlertIfHealthy).toHaveBeenCalledOnce();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("mengaktifkan lagi tanpa menyentuh alert", async () => {
    const s = fakeSession([{ meta_ad_account_id: "act_123" }]);
    mocks.createClient.mockResolvedValue(s.client);
    const res = await setAdAccountActive(ID, true);
    expect(res.success).toContain("aktif lagi");
    expect(s.calls[0]).toMatchObject({ op: "update", payload: { aktif: true } });
    expect(mocks.resolveAdSyncAlertIfHealthy).not.toHaveBeenCalled();
  });

  it("menghapus akun", async () => {
    const s = fakeSession([{ meta_ad_account_id: "act_123" }]);
    mocks.createClient.mockResolvedValue(s.client);
    const res = await deleteAdAccount(ID);
    expect(res.success).toContain("dihapus");
    expect(s.calls[0]).toMatchObject({ op: "delete", id: ID });
    expect(mocks.resolveAdSyncAlertIfHealthy).toHaveBeenCalledOnce();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("melaporkan akun tidak ditemukan (0 baris terdampak, mis. ditolak RLS)", async () => {
    mocks.createClient.mockResolvedValue(fakeSession([]).client);
    expect(await deleteAdAccount(ID)).toEqual({ error: "Ad account tidak ditemukan." });
    expect(await setAdAccountActive(ID, false)).toEqual({ error: "Ad account tidak ditemukan." });
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.resolveAdSyncAlertIfHealthy).not.toHaveBeenCalled();
  });

  it("menolak id tidak valid", async () => {
    expect(await deleteAdAccount("bukan-uuid")).toEqual({ error: "Data tidak valid." });
    expect(await setAdAccountActive("bukan-uuid", true)).toEqual({ error: "Data tidak valid." });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("tidak menyinkronkan akun nonaktif", async () => {
    mocks.createClient.mockResolvedValue(fakeSession([{ meta_ad_account_id: "act_123", aktif: false }]).client);
    expect(await syncAdAccountNow(ID)).toEqual({ error: "Ad account nonaktif. Aktifkan lagi sebelum sync." });
  });
});
