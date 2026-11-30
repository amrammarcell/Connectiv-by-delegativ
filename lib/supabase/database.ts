import type { Database as Generated } from "@/lib/supabase/database.types";

// Tipe skema untuk ketiga client Supabase.
//
// database.types.ts dibuat otomatis (`npm run db:types`, jangan diedit manual).
// Satu penyesuaian di sini: generator menganggap argumen fungsi SQL tidak
// pernah null, padahal di Postgres setiap argumen boleh null (fungsi kita
// memakai null sebagai "tanpa filter", mis. p_cs/p_wa_number, atau p_nilai
// untuk deal Lost). Jadi semua argumen RPC diberi `| null`.

type Fns = Generated["public"]["Functions"];

type NullableArgs<F> = F extends { Args: infer A }
  ? [A] extends [never]
    ? F
    : Omit<F, "Args"> & { Args: { [K in keyof A]: A[K] | null } }
  : F;

export type Database = Omit<Generated, "public"> & {
  public: Omit<Generated["public"], "Functions"> & {
    Functions: { [K in keyof Fns]: NullableArgs<Fns[K]> };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type Enums<T extends keyof Database["public"]["Enums"]> = Database["public"]["Enums"][T];
export type { Json } from "@/lib/supabase/database.types";
export type TablesInsert<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Update"];
