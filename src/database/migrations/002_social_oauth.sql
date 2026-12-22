-- ============================================================================
-- Migration 002: Social OAuth foundation
-- ============================================================================
-- Fondasi alur OAuth server-side untuk social_accounts (Meta: Facebook /
-- Instagram / Threads, dan platform tambahan di PR berikutnya).
--
-- Perubahan:
--   1. oauth_states digeneralisasi: tambah kolom `provider` + `brand_id` supaya
--      tabel yang sama dipakai Canva dan social accounts.
--   2. oauth_tokens dibersihkan: token eksisting mungkin masih plaintext;
--      dengan pindah ke enkripsi di level aplikasi (AES-256-GCM via
--      TokenEncryption), baris lama tidak lagi bisa didekripsi. Aman dihapus
--      karena belum ada data produksi (web front-end belum dirilis).
--
-- Script idempoten.
--
-- Apply di production:
--   psql "$DATABASE_URL" -f src/database/migrations/002_social_oauth.sql
-- ============================================================================

BEGIN;

-- 1. oauth_states: pastikan ada (dev biasanya dibuat lewat synchronize) -------

CREATE TABLE IF NOT EXISTS "oauth_states" (
  "state"       varchar(128) PRIMARY KEY,
  "verifier"    text,
  "user_id"     uuid,
  "expires_at"  timestamptz NOT NULL,
  "created_at"  timestamptz NOT NULL DEFAULT now()
);

-- verifier kini opsional (PKCE tergantung provider).
ALTER TABLE "oauth_states" ALTER COLUMN "verifier" DROP NOT NULL;

-- Kolom baru.
ALTER TABLE "oauth_states"
  ADD COLUMN IF NOT EXISTS "provider" varchar(32) NOT NULL DEFAULT 'canva';
ALTER TABLE "oauth_states"
  ADD COLUMN IF NOT EXISTS "brand_id" uuid;

-- Hapus default setelah semua baris lama terisi.
ALTER TABLE "oauth_states" ALTER COLUMN "provider" DROP DEFAULT;

CREATE INDEX IF NOT EXISTS "ix_oauth_states_expires_at" ON "oauth_states" ("expires_at");
CREATE INDEX IF NOT EXISTS "ix_oauth_states_user_id"    ON "oauth_states" ("user_id");
CREATE INDEX IF NOT EXISTS "ix_oauth_states_brand_id"   ON "oauth_states" ("brand_id");

-- 2. oauth_tokens: purge data lama agar semua baris baru terenkripsi ----------

-- Hanya baris yang belum terenkripsi (format TokenEncryption: 3 segmen base64
-- dipisah ":") yang dihapus. Baris yang sudah terenkripsi aman.
DELETE FROM "oauth_tokens"
  WHERE "access_token" IS NOT NULL
    AND "access_token" !~ '^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$';

COMMIT;
