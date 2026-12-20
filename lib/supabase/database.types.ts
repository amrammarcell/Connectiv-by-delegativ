export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ad_accounts: {
        Row: {
          aktif: boolean
          dibuat_pada: string
          error_terakhir: string | null
          id: string
          meta_ad_account_id: string
          nama: string | null
          status_sync: string
          terakhir_sync_pada: string | null
          workspace_id: string
        }
        Insert: {
          aktif?: boolean
          dibuat_pada?: string
          error_terakhir?: string | null
          id?: string
          meta_ad_account_id: string
          nama?: string | null
          status_sync?: string
          terakhir_sync_pada?: string | null
          workspace_id: string
        }
        Update: {
          aktif?: boolean
          dibuat_pada?: string
          error_terakhir?: string | null
          id?: string
          meta_ad_account_id?: string
          nama?: string | null
          status_sync?: string
          terakhir_sync_pada?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_accounts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_insights_daily: {
        Row: {
          ad_id: string
          diperbarui_pada: string
          impressions: number
          klik: number
          percakapan_dimulai: number
          spend: number
          tanggal: string
          workspace_id: string
        }
        Insert: {
          ad_id: string
          diperbarui_pada?: string
          impressions?: number
          klik?: number
          percakapan_dimulai?: number
          spend?: number
          tanggal: string
          workspace_id: string
        }
        Update: {
          ad_id?: string
          diperbarui_pada?: string
          impressions?: number
          klik?: number
          percakapan_dimulai?: number
          spend?: number
          tanggal?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_insights_daily_ad_id_fkey"
            columns: ["ad_id"]
            isOneToOne: false
            referencedRelation: "ads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_insights_daily_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_access_log: {
        Row: {
          aksi: string
          id: number
          pada: string
          path: string
          user_email: string
          user_id: string | null
          workspace_id: string | null
          workspace_slug: string
        }
        Insert: {
          aksi: string
          id?: never
          pada?: string
          path: string
          user_email: string
          user_id?: string | null
          workspace_id?: string | null
          workspace_slug: string
        }
        Update: {
          aksi?: string
          id?: never
          pada?: string
          path?: string
          user_email?: string
          user_id?: string | null
          workspace_id?: string | null
          workspace_slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_access_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_access_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ads: {
        Row: {
          ad_account_id: string | null
          diperbarui_pada: string
          id: string
          meta_ad_id: string
          nama_adset: string | null
          nama_campaign: string | null
          nama_iklan: string | null
          workspace_id: string
        }
        Insert: {
          ad_account_id?: string | null
          diperbarui_pada?: string
          id?: string
          meta_ad_id: string
          nama_adset?: string | null
          nama_campaign?: string | null
          nama_iklan?: string | null
          workspace_id: string
        }
        Update: {
          ad_account_id?: string | null
          diperbarui_pada?: string
          id?: string
          meta_ad_id?: string
          nama_adset?: string | null
          nama_campaign?: string | null
          nama_iklan?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ads_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_notes: {
        Row: {
          contact_id: string
          id: string
          isi: string
          oleh_user: string | null
          pada: string
          workspace_id: string
        }
        Insert: {
          contact_id: string
          id?: string
          isi: string
          oleh_user?: string | null
          pada?: string
          workspace_id: string
        }
        Update: {
          contact_id?: string
          id?: string
          isi?: string
          oleh_user?: string | null
          pada?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_notes_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_notes_oleh_user_fkey"
            columns: ["oleh_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_reads: {
        Row: {
          contact_id: string
          dibaca_pada: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          contact_id: string
          dibaca_pada?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          contact_id?: string
          dibaca_pada?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_reads_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_reads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          ad_id: string | null
          arah_pesan_terakhir: Database["public"]["Enums"]["arah_pesan"] | null
          assigned_to: string | null
          ctwa_clid: string | null
          dibuat_pada: string
          id: string
          jumlah_closing: number
          menunggu_balasan_sejak: string | null
          nama: string | null
          nomor_hp: string
          pesan_terakhir_cuplikan: string | null
          pesan_terakhir_pada: string | null
          referral_headline: string | null
          referral_pada: string | null
          referral_source_url: string | null
          stage_id: string | null
          sumber: string
          total_closing: number
          wa_number_id: string | null
          wa_number_id_terakhir: string | null
          workspace_id: string
        }
        Insert: {
          ad_id?: string | null
          arah_pesan_terakhir?: Database["public"]["Enums"]["arah_pesan"] | null
          assigned_to?: string | null
          ctwa_clid?: string | null
          dibuat_pada?: string
          id?: string
          jumlah_closing?: number
          menunggu_balasan_sejak?: string | null
          nama?: string | null
          nomor_hp: string
          pesan_terakhir_cuplikan?: string | null
          pesan_terakhir_pada?: string | null
          referral_headline?: string | null
          referral_pada?: string | null
          referral_source_url?: string | null
          stage_id?: string | null
          sumber?: string
          total_closing?: number
          wa_number_id?: string | null
          wa_number_id_terakhir?: string | null
          workspace_id: string
        }
        Update: {
          ad_id?: string | null
          arah_pesan_terakhir?: Database["public"]["Enums"]["arah_pesan"] | null
          assigned_to?: string | null
          ctwa_clid?: string | null
          dibuat_pada?: string
          id?: string
          jumlah_closing?: number
          menunggu_balasan_sejak?: string | null
          nama?: string | null
          nomor_hp?: string
          pesan_terakhir_cuplikan?: string | null
          pesan_terakhir_pada?: string | null
          referral_headline?: string | null
          referral_pada?: string | null
          referral_source_url?: string | null
          stage_id?: string | null
          sumber?: string
          total_closing?: number
          wa_number_id?: string | null
          wa_number_id_terakhir?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_wa_number_id_fkey"
            columns: ["wa_number_id"]
            isOneToOne: false
            referencedRelation: "wa_numbers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_wa_number_id_terakhir_fkey"
            columns: ["wa_number_id_terakhir"]
            isOneToOne: false
            referencedRelation: "wa_numbers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deal_revisions: {
        Row: {
          alasan_koreksi: string
          alasan_lost_baru: Database["public"]["Enums"]["alasan_lost"] | null
          alasan_lost_lama: Database["public"]["Enums"]["alasan_lost"] | null
          catatan_baru: string | null
          catatan_lama: string | null
          deal_id: string
          id: string
          nilai_baru: number | null
          nilai_lama: number | null
          oleh_user: string | null
          pada: string
          workspace_id: string
        }
        Insert: {
          alasan_koreksi: string
          alasan_lost_baru?: Database["public"]["Enums"]["alasan_lost"] | null
          alasan_lost_lama?: Database["public"]["Enums"]["alasan_lost"] | null
          catatan_baru?: string | null
          catatan_lama?: string | null
          deal_id: string
          id?: string
          nilai_baru?: number | null
          nilai_lama?: number | null
          oleh_user?: string | null
          pada?: string
          workspace_id: string
        }
        Update: {
          alasan_koreksi?: string
          alasan_lost_baru?: Database["public"]["Enums"]["alasan_lost"] | null
          alasan_lost_lama?: Database["public"]["Enums"]["alasan_lost"] | null
          catatan_baru?: string | null
          catatan_lama?: string | null
          deal_id?: string
          id?: string
          nilai_baru?: number | null
          nilai_lama?: number | null
          oleh_user?: string | null
          pada?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deal_revisions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_revisions_oleh_user_fkey"
            columns: ["oleh_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deal_revisions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          alasan_batal: string | null
          alasan_lost: Database["public"]["Enums"]["alasan_lost"] | null
          catatan: string | null
          contact_id: string
          dibatalkan_oleh: string | null
          dibatalkan_pada: string | null
          dikoreksi_pada: string | null
          id: string
          nilai: number | null
          oleh_user: string | null
          pada: string
          status: Database["public"]["Enums"]["status_deal"]
          workspace_id: string
        }
        Insert: {
          alasan_batal?: string | null
          alasan_lost?: Database["public"]["Enums"]["alasan_lost"] | null
          catatan?: string | null
          contact_id: string
          dibatalkan_oleh?: string | null
          dibatalkan_pada?: string | null
          dikoreksi_pada?: string | null
          id?: string
          nilai?: number | null
          oleh_user?: string | null
          pada?: string
          status: Database["public"]["Enums"]["status_deal"]
          workspace_id: string
        }
        Update: {
          alasan_batal?: string | null
          alasan_lost?: Database["public"]["Enums"]["alasan_lost"] | null
          catatan?: string | null
          contact_id?: string
          dibatalkan_oleh?: string | null
          dibatalkan_pada?: string | null
          dikoreksi_pada?: string | null
          id?: string
          nilai?: number | null
          oleh_user?: string | null
          pada?: string
          status?: Database["public"]["Enums"]["status_deal"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_dibatalkan_oleh_fkey"
            columns: ["dibatalkan_oleh"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_oleh_user_fkey"
            columns: ["oleh_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          dibuat_pada: string
          peran: Database["public"]["Enums"]["peran_workspace"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          dibuat_pada?: string
          peran: Database["public"]["Enums"]["peran_workspace"]
          user_id: string
          workspace_id: string
        }
        Update: {
          dibuat_pada?: string
          peran?: Database["public"]["Enums"]["peran_workspace"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          arah: Database["public"]["Enums"]["arah_pesan"]
          contact_id: string
          dari_history: boolean
          dibuat_pada: string
          diedit_pada: string | null
          dihapus_pada: string | null
          dikirim_pada: string
          id: string
          isi: string | null
          media_diunduh_pada: string | null
          media_error: string | null
          media_id: string | null
          media_mime: string | null
          media_path: string | null
          media_percobaan: number
          media_size: number | null
          media_status: string | null
          nama_file: string | null
          tipe: string
          wa_message_id: string
          wa_number_id: string | null
          workspace_id: string
        }
        Insert: {
          arah: Database["public"]["Enums"]["arah_pesan"]
          contact_id: string
          dari_history?: boolean
          dibuat_pada?: string
          diedit_pada?: string | null
          dihapus_pada?: string | null
          dikirim_pada: string
          id?: string
          isi?: string | null
          media_diunduh_pada?: string | null
          media_error?: string | null
          media_id?: string | null
          media_mime?: string | null
          media_path?: string | null
          media_percobaan?: number
          media_size?: number | null
          media_status?: string | null
          nama_file?: string | null
          tipe: string
          wa_message_id: string
          wa_number_id?: string | null
          workspace_id: string
        }
        Update: {
          arah?: Database["public"]["Enums"]["arah_pesan"]
          contact_id?: string
          dari_history?: boolean
          dibuat_pada?: string
          diedit_pada?: string | null
          dihapus_pada?: string | null
          dikirim_pada?: string
          id?: string
          isi?: string | null
          media_diunduh_pada?: string | null
          media_error?: string | null
          media_id?: string | null
          media_mime?: string | null
          media_path?: string | null
          media_percobaan?: number
          media_size?: number | null
          media_status?: string | null
          nama_file?: string | null
          tipe?: string
          wa_message_id?: string
          wa_number_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_wa_number_id_fkey"
            columns: ["wa_number_id"]
            isOneToOne: false
            referencedRelation: "wa_numbers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_alerts: {
        Row: {
          detail: string | null
          email_terkirim: boolean
          id: number
          jenis: string
          judul: string
          jumlah: number
          pertama_pada: string
          selesai_pada: string | null
          terakhir_pada: string
        }
        Insert: {
          detail?: string | null
          email_terkirim?: boolean
          id?: never
          jenis: string
          judul: string
          jumlah?: number
          pertama_pada?: string
          selesai_pada?: string | null
          terakhir_pada?: string
        }
        Update: {
          detail?: string | null
          email_terkirim?: boolean
          id?: never
          jenis?: string
          judul?: string
          jumlah?: number
          pertama_pada?: string
          selesai_pada?: string | null
          terakhir_pada?: string
        }
        Relationships: []
      }
      page_visits: {
        Row: {
          halaman: string
          id: number
          pada: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          halaman: string
          id?: never
          pada?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          halaman?: string
          id?: never
          pada?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "page_visits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_visits_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          dibuat_pada: string
          email: string
          id: string
          is_super_admin: boolean
          nama: string | null
        }
        Insert: {
          dibuat_pada?: string
          email: string
          id: string
          is_super_admin?: boolean
          nama?: string | null
        }
        Update: {
          dibuat_pada?: string
          email?: string
          id?: string
          is_super_admin?: boolean
          nama?: string | null
        }
        Relationships: []
      }
      stage_history: {
        Row: {
          contact_id: string
          dari_stage: string | null
          id: string
          ke_stage: string | null
          oleh_user: string | null
          pada: string
          workspace_id: string
        }
        Insert: {
          contact_id: string
          dari_stage?: string | null
          id?: string
          ke_stage?: string | null
          oleh_user?: string | null
          pada?: string
          workspace_id: string
        }
        Update: {
          contact_id?: string
          dari_stage?: string | null
          id?: string
          ke_stage?: string | null
          oleh_user?: string | null
          pada?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stage_history_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_history_dari_stage_fkey"
            columns: ["dari_stage"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_history_ke_stage_fkey"
            columns: ["ke_stage"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_history_oleh_user_fkey"
            columns: ["oleh_user"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stage_history_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      stages: {
        Row: {
          id: string
          nama: string
          tipe: Database["public"]["Enums"]["tipe_stage"]
          urutan: number
          workspace_id: string
        }
        Insert: {
          id?: string
          nama: string
          tipe?: Database["public"]["Enums"]["tipe_stage"]
          urutan: number
          workspace_id: string
        }
        Update: {
          id?: string
          nama?: string
          tipe?: Database["public"]["Enums"]["tipe_stage"]
          urutan?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sync_runs: {
        Row: {
          ad_account_id: string | null
          baris: number | null
          error: string | null
          id: string
          jenis: string
          mulai: string
          selesai: string | null
          status: string
          workspace_id: string | null
        }
        Insert: {
          ad_account_id?: string | null
          baris?: number | null
          error?: string | null
          id?: string
          jenis?: string
          mulai?: string
          selesai?: string | null
          status?: string
          workspace_id?: string | null
        }
        Update: {
          ad_account_id?: string | null
          baris?: number | null
          error?: string | null
          id?: string
          jenis?: string
          mulai?: string
          selesai?: string | null
          status?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sync_runs_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sync_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_business_tokens: {
        Row: {
          dibuat_oleh: string | null
          dibuat_pada: string
          diperbarui_pada: string
          id: string
          kedaluwarsa_pada: string | null
          token_terenkripsi: string
          waba_id: string
          workspace_id: string
        }
        Insert: {
          dibuat_oleh?: string | null
          dibuat_pada?: string
          diperbarui_pada?: string
          id?: string
          kedaluwarsa_pada?: string | null
          token_terenkripsi: string
          waba_id: string
          workspace_id: string
        }
        Update: {
          dibuat_oleh?: string | null
          dibuat_pada?: string
          diperbarui_pada?: string
          id?: string
          kedaluwarsa_pada?: string | null
          token_terenkripsi?: string
          waba_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wa_business_tokens_dibuat_oleh_fkey"
            columns: ["dibuat_oleh"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_business_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      wa_numbers: {
        Row: {
          cs_pemilik: string | null
          dibuat_pada: string
          id: string
          label: string
          nomor_tampil: string | null
          phone_number_id: string
          resmi_sejak: string | null
          status: string
          status_alasan: string | null
          status_berubah_pada: string | null
          sumber: string
          sync_batas: string | null
          sync_error: string | null
          sync_kontak_pada: string | null
          sync_kontak_status: string | null
          sync_riwayat_pada: string | null
          sync_riwayat_status: string | null
          terakhir_terima_pesan: string | null
          tersambung_pada: string
          waba_id: string
          workspace_id: string
        }
        Insert: {
          cs_pemilik?: string | null
          dibuat_pada?: string
          id?: string
          label: string
          nomor_tampil?: string | null
          phone_number_id: string
          resmi_sejak?: string | null
          status?: string
          status_alasan?: string | null
          status_berubah_pada?: string | null
          sumber?: string
          sync_batas?: string | null
          sync_error?: string | null
          sync_kontak_pada?: string | null
          sync_kontak_status?: string | null
          sync_riwayat_pada?: string | null
          sync_riwayat_status?: string | null
          terakhir_terima_pesan?: string | null
          tersambung_pada?: string
          waba_id: string
          workspace_id: string
        }
        Update: {
          cs_pemilik?: string | null
          dibuat_pada?: string
          id?: string
          label?: string
          nomor_tampil?: string | null
          phone_number_id?: string
          resmi_sejak?: string | null
          status?: string
          status_alasan?: string | null
          status_berubah_pada?: string | null
          sumber?: string
          sync_batas?: string | null
          sync_error?: string | null
          sync_kontak_pada?: string | null
          sync_kontak_status?: string | null
          sync_riwayat_pada?: string | null
          sync_riwayat_status?: string | null
          terakhir_terima_pesan?: string | null
          tersambung_pada?: string
          waba_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wa_numbers_cs_pemilik_fkey"
            columns: ["cs_pemilik"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wa_numbers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          diproses: boolean
          diproses_pada: string | null
          diterima_pada: string
          error: string | null
          id: string
          jenis: string | null
          payload_mentah: Json
          percobaan: number
          signature_valid: boolean | null
          sumber: string
        }
        Insert: {
          diproses?: boolean
          diproses_pada?: string | null
          diterima_pada?: string
          error?: string | null
          id?: string
          jenis?: string | null
          payload_mentah: Json
          percobaan?: number
          signature_valid?: boolean | null
          sumber?: string
        }
        Update: {
          diproses?: boolean
          diproses_pada?: string | null
          diterima_pada?: string
          error?: string | null
          id?: string
          jenis?: string | null
          payload_mentah?: Json
          percobaan?: number
          signature_valid?: boolean | null
          sumber?: string
        }
        Relationships: []
      }
      workspaces: {
        Row: {
          batas_kuning_menit: number
          batas_merah_menit: number
          dibuat_pada: string
          id: string
          nama: string
          slug: string
          zona_waktu: string
        }
        Insert: {
          batas_kuning_menit?: number
          batas_merah_menit?: number
          dibuat_pada?: string
          id?: string
          nama: string
          slug: string
          zona_waktu?: string
        }
        Update: {
          batas_kuning_menit?: number
          batas_merah_menit?: number
          dibuat_pada?: string
          id?: string
          nama?: string
          slug?: string
          zona_waktu?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_stage: { Args: { p_nama: string; ws: string }; Returns: string }
      attach_media_details: { Args: { p_items: Json }; Returns: number }
      can_view_contact: {
        Args: { assigned: string; ws: string }
        Returns: boolean
      }
      cancel_deal: {
        Args: { p_alasan: string; p_deal: string }
        Returns: undefined
      }
      close_contact: {
        Args: {
          p_alasan: Database["public"]["Enums"]["alasan_lost"]
          p_catatan: string
          p_contact_id: string
          p_nilai: number
          p_status: Database["public"]["Enums"]["status_deal"]
        }
        Returns: string
      }
      correct_deal: {
        Args: {
          p_alasan_koreksi: string
          p_alasan_lost: Database["public"]["Enums"]["alasan_lost"]
          p_catatan: string
          p_deal: string
          p_nilai: number
        }
        Returns: undefined
      }
      contact_other_threads: {
        Args: { p_contact: string; ws: string }
        Returns: {
          assigned_to: string
          contact_id: string
          pesan_terakhir_pada: string
          stage_id: string
          wa_number_id: string
        }[]
      }
      contact_wa_numbers: {
        Args: { p_contact: string; ws: string }
        Returns: {
          jumlah: number
          terakhir: string
          wa_number_id: string
        }[]
      }
      dashboard_ads: {
        Args: { dari: string; p_wa_number?: string; sampai: string; ws: string }
        Returns: {
          chat: number
          closing: number
          meta_ad_id: string
          nama_campaign: string
          nama_iklan: string
          revenue: number
          spend: number
        }[]
      }
      dashboard_ads_v2: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          chat: number
          closing: number
          meta_ad_id: string
          nama_campaign: string
          nama_iklan: string
          revenue: number
          spend: number
        }[]
      }
      dashboard_ads_v3: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          chat: number
          closing: number
          meta_ad_id: string
          nama_campaign: string
          nama_iklan: string
          revenue: number
          revenue_ulang: number
          spend: number
        }[]
      }
      dashboard_funnel: {
        Args: { dari: string; sampai: string; ws: string }
        Returns: {
          jumlah: number
          nama: string
          stage_id: string
          tipe: Database["public"]["Enums"]["tipe_stage"]
          urutan: number
        }[]
      }
      dashboard_funnel_v2: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          jumlah: number
          nama: string
          stage_id: string
          tipe: Database["public"]["Enums"]["tipe_stage"]
          urutan: number
        }[]
      }
      dashboard_lost_reasons: {
        Args: { dari: string; sampai: string; ws: string }
        Returns: {
          alasan: Database["public"]["Enums"]["alasan_lost"]
          jumlah: number
        }[]
      }
      dashboard_lost_reasons_v2: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          alasan: Database["public"]["Enums"]["alasan_lost"]
          jumlah: number
        }[]
      }
      dashboard_unique_customers: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: number
      }
      dashboard_orders: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          order_baru: number
          order_iklan: number
          order_ulang: number
          revenue_baru: number
          revenue_iklan: number
          revenue_ulang: number
        }[]
      }
      dashboard_numbers: {
        Args: { dari: string; sampai: string; ws: string }
        Returns: {
          chat: number
          closing: number
          median_menit: number
          respon_total: number
          revenue: number
          wa_number_id: string
        }[]
      }
      dashboard_response: {
        Args: { dari: string; sampai: string; ws: string }
        Returns: {
          assigned_to: string
          cepat: number
          dibalas: number
          is_total: boolean
          median_menit: number
          p90_menit: number
          total: number
        }[]
      }
      dashboard_response_v2: {
        Args: {
          dari: string
          p_cs?: string
          p_wa_number?: string
          sampai: string
          ws: string
        }
        Returns: {
          assigned_to: string
          cepat: number
          dibalas: number
          is_total: boolean
          median_menit: number
          p90_menit: number
          total: number
        }[]
      }
      db_size_report: {
        Args: never
        Returns: {
          nama: string
          perkiraan_baris: number
          total_bytes: number
        }[]
      }
      delete_stage: {
        Args: { p_stage: string; p_target?: string; ws: string }
        Returns: number
      }
      inbox_contacts: {
        Args: {
          p_batas?: number
          p_belum_dibaca?: boolean
          p_cari?: string
          p_cs?: string
          p_dari?: string
          p_iklan?: string
          p_kursor_id?: string
          p_kursor_waktu?: string
          p_menunggu?: boolean
          p_sampai?: string
          p_stage?: string
          p_sumber?: string
          p_tanpa_cs?: boolean
          p_urutan?: string
          p_wa_number?: string
          ws: string
        }
        Returns: {
          ad_id: string
          arah_pesan_terakhir: Database["public"]["Enums"]["arah_pesan"]
          assigned_to: string
          dibaca_pada: string
          id: string
          jumlah_closing: number
          menunggu_balasan_sejak: string
          nama: string
          nomor_hp: string
          pesan_terakhir_cuplikan: string
          pesan_terakhir_pada: string
          referral_headline: string
          stage_id: string
          sumber: string
          total_closing: number
          wa_number_id_terakhir: string
          workspace_id: string
        }[]
      }
      inbox_number_summary: {
        Args: { ws: string }
        Returns: {
          belum_dibaca: number
          menunggu: number
          total: number
          wa_number_id: string
        }[]
      }
      inbox_summary: {
        Args: { ws: string }
        Returns: {
          belum_dibaca: number
          iklan: number
          menunggu: number
          total: number
        }[]
      }
      ingest_message: {
        Args: {
          p_arah: Database["public"]["Enums"]["arah_pesan"]
          p_customer_name: string
          p_customer_phone: string
          p_dari_history: boolean
          p_dikirim_pada: string
          p_isi: string
          p_media_id: string
          p_media_mime: string
          p_nama_file: string
          p_phone_number_id: string
          p_referral: Json
          p_tipe: string
          p_wa_message_id: string
        }
        Returns: string
      }
      ingest_messages: { Args: { p_messages: Json }; Returns: Json }
      is_member: { Args: { ws: string }; Returns: boolean }
      is_super_admin: { Args: never; Returns: boolean }
      log_admin_access: {
        Args: {
          p_aksi: string
          p_path: string
          p_user: string
          p_workspace: string
        }
        Returns: boolean
      }
      log_page_visit: {
        Args: { p_halaman: string; p_user: string; p_workspace: string }
        Returns: boolean
      }
      mark_all_contacts_read: { Args: { ws: string }; Returns: number }
      my_coworker_ids: { Args: never; Returns: string[] }
      my_workspace_ids: {
        Args: { roles?: Database["public"]["Enums"]["peran_workspace"][] }
        Returns: string[]
      }
      pilot_json_array: { Args: { v: Json }; Returns: Json }
      pipeline_contacts: {
        Args: {
          p_batas?: number
          p_cs?: string
          p_ids?: string[]
          p_kursor_id?: string
          p_kursor_waktu?: string
          p_stage?: string
          p_tanpa_riwayat?: boolean
          p_wa_number?: string
          ws: string
        }
        Returns: {
          ad_id: string
          arah_pesan_terakhir: Database["public"]["Enums"]["arah_pesan"]
          assigned_to: string
          id: string
          jumlah_closing: number
          menunggu_balasan_sejak: string
          nama: string
          nomor_hp: string
          pesan_terakhir_cuplikan: string
          pesan_terakhir_pada: string
          referral_headline: string
          stage_id: string
          sumber: string
          total_closing: number
          urut: string
          wa_number_id_terakhir: string
          workspace_id: string
        }[]
      }
      pipeline_counts: {
        Args: {
          p_cs?: string
          p_tanpa_riwayat?: boolean
          p_wa_number?: string
          ws: string
        }
        Returns: {
          nilai: number
          riwayat: number
          stage_id: string
          total: number
        }[]
      }
      pipeline_customers: {
        Args: {
          p_batas?: number
          p_cs?: string
          p_ids?: string[]
          p_kursor_id?: string
          p_kursor_waktu?: string
          p_stage?: string
          p_tanpa_riwayat?: boolean
          p_wa_number?: string
          ws: string
        }
        Returns: {
          ad_id: string
          arah_pesan_terakhir: Database["public"]["Enums"]["arah_pesan"]
          assigned_to: string
          id: string
          jumlah_closing: number
          menunggu_balasan_sejak: string
          nama: string
          nomor_hp: string
          pesan_terakhir_cuplikan: string
          pesan_terakhir_pada: string
          referral_headline: string
          stage_id: string
          sumber: string
          total_closing: number
          threads: Json
          urut: string
          wa_number_id_terakhir: string
          workspace_id: string
        }[]
      }
      pipeline_customer_counts: {
        Args: {
          p_cs?: string
          p_tanpa_riwayat?: boolean
          p_wa_number?: string
          ws: string
        }
        Returns: {
          nilai: number
          riwayat: number
          stage_id: string
          total: number
        }[]
      }
      pipeline_customer_groups: {
        Args: { p_cs?: string; p_wa_number?: string; ws: string }
        Returns: {
          aktivitas: string
          ids: string[]
          jumlah_closing: number
          kunci: string
          stage_id: string
          threads: Json
          tipe: Database["public"]["Enums"]["tipe_stage"]
          total_closing: number
          utama: string
        }[]
      }
      pipeline_customer_multi: {
        Args: { p_cs?: string; p_ids?: string[]; p_wa_number?: string; ws: string }
        Returns: {
          aktivitas: string
          ids: string[]
          jumlah_closing: number
          kunci: string
          stage_id: string
          threads: Json
          tipe: Database["public"]["Enums"]["tipe_stage"]
          total_closing: number
          utama: string
        }[]
      }
      pilot_metrics: {
        Args: { dari: string; sampai: string; ws: string }
        Returns: Json
      }
      raise_ops_alert: {
        Args: { p_detail: string; p_jenis: string; p_judul: string }
        Returns: {
          baru: boolean
          id: number
        }[]
      }
      recompute_contact_last_message: {
        Args: { p_contact: string }
        Returns: undefined
      }
      reorder_stages: {
        Args: { stage_ids: string[]; ws: string }
        Returns: undefined
      }
      resolve_ops_alert: { Args: { p_jenis: string }; Returns: number }
      role_in: {
        Args: { ws: string }
        Returns: Database["public"]["Enums"]["peran_workspace"]
      }
      shares_workspace: { Args: { other_user: string }; Returns: boolean }
      split_multi_number_contacts: {
        Args: { p_workspace?: string }
        Returns: Json
      }
      webhook_event_stats: {
        Args: never
        Returns: {
          diterima_terakhir: string
          error_terakhir: string
          error_terakhir_pada: string
          gagal: number
          sumber: string
          tertunda: number
          tertunda_terlama: string
          total: number
        }[]
      }
      workspace_ad_names: {
        Args: { ws: string }
        Returns: {
          meta_ad_id: string
          nama: string
        }[]
      }
    }
    Enums: {
      alasan_lost:
        | "harga"
        | "tidak_membalas"
        | "tidak_sesuai"
        | "kompetitor"
        | "hanya_bertanya"
        | "lainnya"
      arah_pesan: "masuk" | "keluar"
      peran_workspace: "owner" | "supervisor" | "cs"
      status_deal: "closing" | "lost"
      tipe_stage: "normal" | "closing" | "lost"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      alasan_lost: [
        "harga",
        "tidak_membalas",
        "tidak_sesuai",
        "kompetitor",
        "hanya_bertanya",
        "lainnya",
      ],
      arah_pesan: ["masuk", "keluar"],
      peran_workspace: ["owner", "supervisor", "cs"],
      status_deal: ["closing", "lost"],
      tipe_stage: ["normal", "closing", "lost"],
    },
  },
} as const
