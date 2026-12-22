// Project Supabase yang dipakai produksi (connectiv-dev). Test otomatis
// membuat dan menghapus data, jadi tidak boleh pernah berjalan terhadapnya.
export const PRODUCTION_SUPABASE_REF = "ghytnrhapfxzwfszdyop";

export function assertNotProductionDb(url: string | undefined) {
  if (url?.includes(PRODUCTION_SUPABASE_REF)) {
    throw new Error(
      "Test diarahkan ke database produksi. Isi .env.test.local dengan project Supabase khusus test (docs/SETUP.md §9).",
    );
  }
}
