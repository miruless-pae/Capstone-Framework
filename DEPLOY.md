# Deploy vibr-api ke Vercel + Supabase

Panduan langkah demi langkah, sekali jalan untuk capstone.

## 1. Supabase — siapkan Postgres & Storage

### Buat project

1. Masuk https://supabase.com → **New project**
2. Region: `Southeast Asia (Singapore)` (atau terdekat user).
3. Set **Database Password** → simpan. Ini password yang masuk ke `DATABASE_URL`.

### Ambil connection string (POOLER, bukan direct)

Project dashboard → **Project Settings → Database → Connection Pooling**:

- Mode: **Transaction** (wajib untuk serverless/Vercel)
- Host: `aws-0-<region>.pooler.supabase.com`
- Port: **6543**
- User: `postgres.<project-ref>`

Copy connection string, tambahkan `?pgbouncer=true`:

```
postgresql://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true
```

### Bikin bucket storage

Project dashboard → **Storage → New bucket**:

- Nama: `vibr-media`
- **Public bucket**: ON (biar URL object bisa dibaca FE tanpa token)
- File size limit: 50 MB (atau sesuai kebutuhan)

### Ambil S3 credentials untuk Storage

Project dashboard → **Project Settings → Storage → S3 Access Keys**:

- **New access key** → copy `Access Key ID` dan `Secret Access Key`
- Endpoint: `https://<project-ref>.supabase.co/storage/v1/s3`
- Region: `ap-southeast-1` (atau sesuai region project)
- Public base URL (untuk STORAGE_BASE_URL): `https://<project-ref>.supabase.co/storage/v1/object/public/vibr-media`

## 2. Bootstrap schema (sekali saja)

Dari lokal (bukan di Vercel):

```bash
# 1. Build
npm install
npm run build

# 2. Set .env dengan DATABASE_URL Supabase di atas, SSL=true
# 3. Jalankan bootstrap
npm run bootstrap:supabase
```

Script ini:
1. Connect ke Supabase dengan SSL
2. `synchronize=true` sekali → bikin semua tabel dari entity
3. Jalankan `001_admin_layer.sql` + `002_social_oauth.sql` (idempoten)

Selesai, Supabase punya skema lengkap. Setelah ini **jangan jalankan lagi** kecuali schema berubah besar.

## 3. (Opsional) Seed data demo

```bash
npm run seed
```

Berisi akun demo (Zahira dkk). Skip kalau tidak perlu.

## 4. Vercel — deploy backend

### Push ke GitHub

```bash
git init  # kalau belum
git remote add origin https://github.com/<user>/vibr-api.git
git add .
git commit -m "feat: social oauth + vercel deploy"
git push -u origin main
```

### Import di Vercel

1. https://vercel.com/new → pilih repo
2. **Framework preset**: Other
3. **Build Command**: `npm run build` (otomatis dari vercel.json)
4. **Install Command**: `npm install --no-audit --no-fund`
5. **Root Directory**: kosong (root repo)

### Set Environment Variables di Vercel

Project → **Settings → Environment Variables**. Tambahkan semua:

```
NODE_ENV                        = production
DATABASE_URL                    = postgresql://postgres.xxx:...@aws-0-...pooler.supabase.com:6543/postgres?pgbouncer=true
DB_SSL                          = true
DB_POOL_MAX                     = 1

JWT_SECRET                      = <64 hex random>
JWT_EXPIRES_IN                  = 7d
TOKEN_ENCRYPTION_KEY            = <64 hex random>
CRON_SECRET                     = <32 hex random>

STORAGE_DRIVER                  = s3
S3_ENDPOINT                     = https://<project-ref>.supabase.co/storage/v1/s3
S3_REGION                       = ap-southeast-1
S3_BUCKET                       = vibr-media
S3_ACCESS_KEY_ID                = <supabase s3 access key>
S3_SECRET_ACCESS_KEY            = <supabase s3 secret key>
S3_FORCE_PATH_STYLE             = true
STORAGE_BASE_URL                = https://<project-ref>.supabase.co/storage/v1/object/public/vibr-media

META_APP_ID                     = <dari Meta Developer>
META_APP_SECRET                 = <dari Meta Developer>
META_REDIRECT_URI               = https://<app-name>.vercel.app/api/social/oauth/meta/callback
META_GRAPH_VERSION              = v21.0

THREADS_APP_ID                  = <dari Meta Developer (app Threads terpisah)>
THREADS_APP_SECRET              = <dari Meta Developer>
THREADS_REDIRECT_URI            = https://<app-name>.vercel.app/api/social/oauth/threads/callback

USE_MOCK_PUBLISHER              = false
SCHEDULER_ENABLED               = false
SOCIAL_TOKEN_REFRESH_ENABLED    = false

FRONTEND_URL                    = https://<frontend>.vercel.app

# Google / Canva / 9router — opsional, kosongkan kalau belum dipakai
GOOGLE_CLIENT_ID                =
CANVA_CLIENT_ID                 =
CANVA_CLIENT_SECRET             =
CANVA_REDIRECT_URI              =
NINEROUTER_BASE_URL             = https://<host-9router>/v1
NINEROUTER_API_KEY              =
NINEROUTER_MODEL                =
```

Generate hex random:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Deploy

Trigger deploy di Vercel. Pertama kali ~2-3 menit (install + nest build + bundle lambda).

### Update Meta/Threads redirect URI

Sesudah dapat URL `https://<app-name>.vercel.app`:

- Meta Developer → App Dashboard → **Facebook Login → Settings → Valid OAuth Redirect URIs**:
  ```
  https://<app-name>.vercel.app/api/social/oauth/meta/callback
  ```
- Threads app → **Use cases → Access the Threads API → Settings → Redirect Callback URLs**:
  ```
  https://<app-name>.vercel.app/api/social/oauth/threads/callback
  ```

## 5. Verifikasi

### Smoke test API
```bash
curl https://<app-name>.vercel.app/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@vibr.local","password":"ChangeMe123!"}'
```

### Cek cron jobs

Vercel dashboard → **Settings → Cron Jobs** → harus muncul 2:
- `/api/internal/cron/tick-publish` — tiap menit
- `/api/internal/cron/tick-refresh-tokens` — tiap 03:00 UTC harian

Trigger manual pertama kali:
```bash
curl -X POST https://<app-name>.vercel.app/api/internal/cron/tick-publish \
  -H "Authorization: Bearer $CRON_SECRET"
# → {"processed": 0}
```

### Lihat logs

Vercel dashboard → **Logs** (realtime). Untuk query function/cron spesifik, filter by function name.

## 6. Troubleshooting

**"too many connections"** → naikkan `DB_POOL_MAX=1` sudah default, tapi cek Supabase pooler mode = Transaction, bukan Session.

**"self-signed certificate"** → `DB_SSL=true` + TypeORM config pakai `rejectUnauthorized: false` (sudah di `app.module.ts`).

**Cron tidak jalan** → cek plan Vercel. Hobby = minimum harian. Pro = minimum 1 menit. Kalau Hobby, ubah `vercel.json`:
```json
"schedule": "0 */6 * * *"   // tiap 6 jam
```

**OAuth callback 404** → redirect URI di Meta/Threads harus **PERSIS** sama dengan env `META_REDIRECT_URI` / `THREADS_REDIRECT_URI`. Beda trailing slash atau http/https = gagal.

**Vercel function timeout (10s hobby, 60s pro)** → upload besar: naikkan maxDuration di `vercel.json` (pro aja), atau offload ke client-side direct-to-S3 pakai presigned PUT (sudah didukung storage module).

## 7. Local dev tetap bisa

Local `.env` pakai `DB_HOST=localhost` + Postgres docker-compose, `SCHEDULER_ENABLED=true` (setInterval jalan), s3mock untuk storage. Config file ini otomatis switch berdasarkan `NODE_ENV` + presence `DATABASE_URL`.
