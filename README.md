# vibr-api

Backend untuk **vibr**, aplikasi mobile pembuat konten AI dan penjadwal posting media sosial (capstone).
NestJS + TypeORM + PostgreSQL, dengan pola yang sama seperti proyek `build-framework`
(modul per fitur, DTO + `class-validator`, interceptor response, Joi config, soft delete).

Struktur database dan ERD: [docs/DATABASE.md](docs/DATABASE.md).

## Tools Menjalankan Project 

Butuh Node.js 22+ dan Docker.

```bash
npm install
cp .env.example .env        # lalu ganti JWT_SECRET dan DB_PASSWORD
npm run db:up               # PostgreSQL di Docker
npm run build
npm run seed                # data demo (opsional)
npm run start:dev
```

API berjalan di `http://localhost:<PORT>/api` (`PORT` dari `.env`; di `.env.example` nilainya `3000`). Semua endpoint
ada di bawah prefix `/api`. Login demo setelah seed: `zahira@vibr.app` / `Password123`.

Cara mencoba endpoint di Postman, langkah demi langkah: [docs/PANDUAN-PRAKTIK.md](docs/PANDUAN-PRAKTIK.md).
Referensi semua endpoint: [docs/API.md](docs/API.md).

Jika port 5432 sudah terpakai, ubah `DB_PORT` di `.env` (mis. `5433`); Docker dan aplikasi memakai nilai yang sama.

```bash
npm test          # unit test
npm run lint
```

## Format response

```json
{ "success": true, "statusCode": 200, "message": "Success", "data": { } }
{ "success": false, "statusCode": 400, "message": "Validation failed", "errors": ["..."] }
```

Semua endpoint butuh header `Authorization: Bearer <accessToken>` kecuali yang ditandai sebagai publik.

## API Specification

- **Dokumentasi Role & Hak Akses:** [`docs/ROLES_AND_PERMISSIONS.md`](docs/ROLES_AND_PERMISSIONS.md)
- **Penjelasan rinci tiap endpoint:** [`docs/API.md`](docs/API.md)
- **Base URL:** `https://vibr.my.id/api` (production) atau `http://localhost:<PORT>/api` (lokal)
- **Content-Type:** `application/json`
- **Autentikasi:** `Authorization: Bearer <accessToken>`, kecuali endpoint publik
- **Validasi:** field yang tidak dikenal ditolak dengan `400 Bad Request`

### Kode Status HTTP Umum

| Status | Keterangan |
| :--- | :--- |
| `200 OK` | Permintaan berhasil. |
| `201 Created` | Data baru berhasil dibuat. |
| `202 Accepted` | Diterima dan diproses di latar belakang (AI job). |
| `400 Bad Request` | Validasi gagal. |
| `401 Unauthorized` | Token tidak ada, salah, atau kedaluwarsa; akun disuspend atau dihapus; atau email/password salah. |
| `403 Forbidden` | Bukan admin, fitur dimatikan admin, akun tidak aktif, atau izin platform kurang. |
| `404 Not Found` | Data tidak ada atau milik user lain. |
| `409 Conflict` | Data duplikat atau statusnya tidak bisa diubah. |
| `429 Too Many Requests` | Batas pemakaian AI tercapai. |
| `502`–`504` | Layanan luar (AI, Canva, Meta) gagal atau tidak merespons. |

---

### 1. Health (`/health`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Mengecek apakah server berjalan. | `200` |

---

### 2. Auth (`/auth`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Mendaftarkan user baru (role `user`) dan mengembalikan `accessToken`. | `201` |
| `POST` | `/auth/login` | Login dengan email dan password, mengembalikan `accessToken`. | `200` |
| `POST` | `/auth/google` | Login atau daftar otomatis dengan akun Google. | `200` |
| `POST` | `/auth/forgot-password` | Membuat token reset (berlaku 15 menit). Email belum dikirim; token hanya muncul di response selain production. | `200` |
| `POST` | `/auth/reset-password` | Mengganti password memakai token reset. | `200` |

**Contoh Payload `POST /auth/register`**
```json
{
  "name": "Budi Santoso",
  "email": "budi@example.com",
  "password": "password123"
}
```

**Contoh Payload `POST /auth/login`**
```json
{
  "email": "budi@example.com",
  "password": "password123"
}
```

**Contoh Payload `POST /auth/google`**
```json
{
  "idToken": "<id-token-dari-google>"
}
```

**Contoh Payload `POST /auth/reset-password`**
```json
{
  "token": "<token-reset>",
  "password": "passwordbaru123"
}
```

*Password 8–72 karakter.*

---

### 3. Users (`/users/me`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/users/me` | Menampilkan profil user yang login. | `200` |
| `PATCH` | `/users/me` | Mengubah nama atau foto profil. | `200` |
| `DELETE` | `/users/me` | Menghapus akun beserta seluruh datanya secara permanen. | `200` |

**Contoh Payload `PATCH /users/me`**
```json
{
  "name": "Budi",
  "avatarUrl": "https://example.com/foto.png"
}
```

---

### 4. Brands (`/brands`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/brands` | Menampilkan semua brand milik user beserta akun sosial dan logo. | `200` |
| `GET` | `/brands/:id` | Menampilkan detail brand. | `200` |
| `POST` | `/brands` | Membuat brand baru. | `201` |
| `PATCH` | `/brands/:id` | Mengubah brand, termasuk logo lewat `logoAssetId`. | `200` |
| `DELETE` | `/brands/:id` | Menghapus brand (soft delete). | `200` |

**Contoh Payload `POST /brands` & `PATCH /brands/:id`**
```json
{
  "name": "Kopi Senja",
  "description": "Kedai kopi lokal",
  "industry": "Food & Beverage",
  "toneOfVoice": "santai, ramah",
  "primaryColor": "#7C3AED",
  "secondaryColor": "#34D399"
}
```

*Hanya `name` yang wajib. Warna berformat `#RRGGBB`.*

---

### 5. Akun Sosial (`/social/oauth`, `/social-accounts`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/social/oauth/providers` | Menampilkan platform yang bisa dihubungkan. | `200` |
| `GET` | `/social/oauth/:platform/connect` | Mengembalikan `url` izin platform. Query wajib: `brandId`. | `200` |
| `GET` | `/social/oauth/:platform/callback` | Dipanggil oleh platform setelah user memberi izin (halaman HTML). | `200` |
| `POST` | `/social/oauth/:platform/import-token` | Menghubungkan akun dengan token manual (untuk pengembangan). | `201` |
| `GET` | `/brands/:brandId/social-accounts` | Menampilkan akun sosial milik brand. | `200` |
| `DELETE` | `/social-accounts/:id` | Memutuskan akun sosial dan menghapus tokennya. | `200` |

**Contoh Payload `POST /social/oauth/:platform/import-token`**
```json
{
  "brandId": "<uuid-brand>",
  "accessToken": "<user-access-token>"
}
```

*`:platform`: `facebook` | `instagram` | `threads`.*

---

### 6. Canva (`/canva`, `/canva-accounts`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/canva/oauth/connect` | Mengembalikan `url` izin Canva. | `200` |
| `GET` | `/canva/oauth/callback` | Dipanggil oleh Canva setelah user memberi izin (halaman HTML). | `200` |
| `GET` | `/canva/oauth/status` | Mengecek apakah Canva sudah terhubung. | `200` |
| `DELETE` | `/canva/oauth/disconnect` | Memutuskan koneksi Canva. | `200` |
| `POST` | `/canva/assets/upload` | Mengunggah gambar referensi (`multipart/form-data`, field `file`, maks. 10 MB). | `201` |
| `GET` | `/canva/brand-kits` | Menampilkan brand kit di Canva user. | `200` |
| `GET` | `/canva/tools` | Menampilkan tool Canva yang tersedia. | `200` |
| `POST` | `/canva/execute` | Menjalankan satu tool Canva di akun user. | `201` |
| `GET` | `/canva-accounts` | Menampilkan data akun Canva yang tersimpan. | `200` |
| `POST` | `/canva-accounts` | Menyimpan data akun Canva. | `201` |
| `DELETE` | `/canva-accounts/:id` | Menghapus data akun Canva. | `200` |

**Contoh Payload `POST /canva/execute`**
```json
{
  "toolName": "<nama-tool>",
  "arguments": {}
}
```

---

### 7. Desain Canva (`/generator`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/generator` | Membuat desain Canva dari prompt. Perlu Canva terhubung. | `201` |
| `GET` | `/generator/:jobId` | Mengecek status pembuatan desain. | `200` |
| `GET` | `/generator/:jobId/export/png` | Mengunduh desain sebagai PNG (binary). | `200` |
| `POST` | `/generator/:jobId/save-to-library` | Menyimpan desain ke Library brand. | `201` |
| `GET` | `/generator/history` | Menampilkan riwayat desain. Query: `page`, `limit`, `status`, `search`, `sort`. | `200` |
| `GET` | `/generator/history/:jobId` | Menampilkan detail satu desain. | `200` |

**Contoh Payload `POST /generator`**
```json
{
  "prompt": "Poster promo kopi susu",
  "designType": "poster",
  "targetAudience": "Mahasiswa",
  "preferredStyle": "Minimal",
  "tone": "Casual",
  "orientation": "Portrait",
  "aspectRatio": "4:5"
}
```

**Contoh Payload `POST /generator/:jobId/save-to-library`**
```json
{
  "brandId": "<uuid-brand>"
}
```

*Hanya `prompt` yang wajib. Field tambahan: `brandKitId`, `references` (maks. 10).*

---

### 8. Media & Folder (`/media`, `/folders`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/brands/:brandId/storage/upload-intent` | Meminta `uploadUrl` untuk mengunggah file langsung ke storage. | `201` |
| `POST` | `/brands/:brandId/media` | Mendaftarkan file yang sudah diunggah. | `201` |
| `GET` | `/brands/:brandId/media` | Menampilkan media. Query: `origin`, `type`, `folderId`. | `200` |
| `PATCH` | `/media/:id` | Memindahkan media ke folder lain (`null` = keluar dari folder). | `200` |
| `DELETE` | `/media/:id` | Menghapus media (soft delete). | `200` |
| `GET` | `/brands/:brandId/folders` | Menampilkan folder milik brand. | `200` |
| `POST` | `/brands/:brandId/folders` | Membuat folder. Nama harus unik per brand. | `201` |
| `PATCH` | `/folders/:id` | Mengubah nama folder. | `200` |
| `DELETE` | `/folders/:id` | Menghapus folder. Media di dalamnya tetap ada. | `200` |

**Contoh Payload `POST /brands/:brandId/storage/upload-intent`**
```json
{
  "filename": "latte.png",
  "mimeType": "image/png",
  "size": 245000
}
```

**Contoh Payload `POST /brands/:brandId/media`**
```json
{
  "storageKey": "<storageKey-dari-upload-intent>",
  "filename": "latte.png",
  "mimeType": "image/png",
  "size": 245000
}
```

**Contoh Payload `PATCH /media/:id`**
```json
{
  "folderId": "<uuid-folder>"
}
```

**Contoh Payload `POST /brands/:brandId/folders`**
```json
{
  "name": "Campaign Oktober"
}
```

*Gambar maksimal 10 MB.*

---

### 9. AI Gambar (`/ai-jobs`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/brands/:brandId/ai-jobs/generate-image` | Membuat gambar dengan AI di latar belakang. Tidak memerlukan Canva. | `202` |
| `POST` | `/brands/:brandId/ai-jobs/remove-background` | Menghapus background gambar di latar belakang. | `202` |
| `POST` | `/ai-jobs/:id/regenerate` | Membuat ulang gambar dengan pengaturan yang sama. | `202` |
| `GET` | `/ai-jobs/:id` | Mengecek status job dan hasilnya. | `200` |
| `GET` | `/brands/:brandId/ai-jobs` | Menampilkan riwayat AI job. Query: `jobType`. | `200` |

**Contoh Payload `POST /brands/:brandId/ai-jobs/generate-image`**
```json
{
  "prompt": "Secangkir latte dengan latar ungu pastel",
  "style": "minimal",
  "tone": "Casual",
  "aspectRatio": "1:1",
  "referenceAssetIds": ["<uuid-media>"]
}
```

**Contoh Payload `POST /brands/:brandId/ai-jobs/remove-background`**
```json
{
  "mediaAssetId": "<uuid-media>"
}
```

*Hanya `prompt` yang wajib. `style`: `realistic` | `illustration` | `minimal` | `vibrant`. `aspectRatio`: `1:1` | `4:5` | `9:16` | `5:4` | `16:9`. Cek `GET /ai-jobs/:id` sampai `completed` atau `failed`.*

---

### 10. Caption (`/captions`, `/gemini`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/brands/:brandId/captions/generate` | Membuat caption dari teks dengan AI dan menyimpannya. | `201` |
| `GET` | `/brands/:brandId/captions` | Menampilkan caption milik brand. | `200` |
| `GET` | `/captions/:id` | Menampilkan detail caption. | `200` |
| `PATCH` | `/captions/:id` | Mengubah caption atau hashtag. | `200` |
| `DELETE` | `/captions/:id` | Menghapus caption. | `200` |
| `POST` | `/gemini/caption-from-image` | Membuat caption dari gambar (tidak disimpan). | `200` |
| `POST` | `/gemini/optimize` | Mengubah prompt menjadi spesifikasi desain (tidak disimpan). | `200` |

**Contoh Payload `POST /brands/:brandId/captions/generate`**
```json
{
  "prompt": "Promo kopi susu, beli 2 gratis 1"
}
```

**Contoh Payload `PATCH /captions/:id`**
```json
{
  "caption": "Beli 2 gratis 1!",
  "hashtags": [
    "KopiSenja",
    "Promo"
  ]
}
```

**Contoh Payload `POST /gemini/caption-from-image`**
```json
{
  "imageUrl": "https://example.com/latte.png",
  "platform": "instagram",
  "tone": "Casual",
  "language": "id",
  "hashtagCount": 5
}
```

---

### 11. Asisten AI (`/chat`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/chat` | Mengirim pesan ke asisten. Bisa menyertakan gambar (`multipart/form-data`, field `image`, maks. 5 MB). | `200` |
| `GET` | `/chat/conversations` | Menampilkan daftar percakapan. | `200` |
| `GET` | `/chat/conversations/:id/messages` | Menampilkan isi percakapan. | `200` |
| `DELETE` | `/chat/conversations/:id` | Menghapus percakapan. | `200` |

**Contoh Payload `POST /chat`**
```json
{
  "message": "Buatkan ide konten kopi untuk minggu ini",
  "conversationId": "<uuid-percakapan>"
}
```

*Kosongkan `conversationId` untuk memulai percakapan baru.*

---

### 12. Jadwal Posting (`/schedules`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/brands/:brandId/schedules` | Menampilkan jadwal. Query: `status`, `from`, `to`, `page`, `limit`. | `200` |
| `GET` | `/brands/:brandId/calendar` | Menampilkan jadwal per tanggal. Query: `month` (wajib, `YYYY-MM`), `timezone`. | `200` |
| `GET` | `/schedules/:id` | Menampilkan detail jadwal. | `200` |
| `POST` | `/brands/:brandId/schedules` | Membuat jadwal (`scheduledAt` diisi) atau draft (kosong). | `201` |
| `PATCH` | `/schedules/:id` | Mengubah jadwal yang belum tayang. | `200` |
| `POST` | `/schedules/:id/schedule` | Menjadwalkan draft. | `200` |
| `POST` | `/schedules/:id/unschedule` | Mengembalikan jadwal menjadi draft. | `200` |
| `POST` | `/schedules/:id/publish-now` | Menerbitkan ke platform saat itu juga. | `200` |
| `DELETE` | `/schedules/:id` | Menghapus jadwal (soft delete). | `200` |

**Contoh Payload `POST /brands/:brandId/schedules`**
```json
{
  "socialAccountId": "<uuid-akun-sosial>",
  "title": "Promo akhir pekan",
  "postType": "post",
  "caption": "Weekend jadi lebih manis",
  "mediaAssetIds": [
    "<uuid-media>"
  ],
  "scheduledAt": "2027-02-01T02:00:00Z"
}
```

**Contoh Payload `POST /schedules/:id/schedule`**
```json
{
  "scheduledAt": "2027-02-01T02:00:00Z"
}
```

*Wajib: `socialAccountId` dan `title`. Isi `caption` atau `captionId`, tidak keduanya. `postType`: `post` | `story` | `reel`. Maks. 10 media. Satu jadwal untuk satu akun sosial.*

---

### 13. Posting Tayang (`/published-posts`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/brands/:brandId/published-posts` | Menampilkan posting yang sudah tayang. Query: `platform`, `page`, `limit`. | `200` |
| `GET` | `/published-posts/:id` | Menampilkan detail posting dan riwayat statistiknya. | `200` |

---

### 14. Dashboard & Wawasan (`/dashboard`, `/insights`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/brands/:brandId/dashboard/home` | Menampilkan ringkasan halaman utama. Query: `timezone`. | `200` |
| `GET` | `/brands/:brandId/insights/performance` | Menampilkan performa posting. Query: `days` (7, 14, 30, 60, 90), `platform`, `postType`. | `200` |
| `GET` | `/brands/:brandId/insights/overview` | Menampilkan reach, engagement, dan jam terbaik. Query: `range` (`7d`, `30d`, `90d`), `platform`, `timezone`. | `200` |
| `POST` | `/brands/:brandId/insights/sync` | Menarik statistik dan komentar terbaru dari platform (paling sering tiap 5 menit). | `200` |

---

### 15. Komentar (`/comments`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/brands/:brandId/comments` | Menampilkan komentar. Query: `filter` (`all`, `positive`, `questions`, `negative`, `neutral`), `publishedPostId` (satu postingan saja), `from`, `to`. | `200` |
| `POST` | `/comments/:id/replies` | Mengirim balasan ke platform asal dan menandai komentar selesai. | `201` |
| `POST` | `/comments/:id/resolve` | Menandai komentar selesai. | `200` |
| `POST` | `/comments/:id/reopen` | Membuka kembali komentar. | `200` |
| `POST` | `/comments/:id/analyze` | Menganalisis sentimen komentar dengan AI. | `200` |

**Contoh Payload `POST /comments/:id/replies`**
```json
{
  "replyText": "Terima kasih!"
}
```

---

### 16. Notifikasi & Aktivitas (`/notifications`, `/activity-logs`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/notifications` | Menampilkan notifikasi. Query: `unreadOnly`, `page`, `limit`. | `200` |
| `POST` | `/notifications/:id/read` | Menandai satu notifikasi sudah dibaca. | `200` |
| `POST` | `/notifications/read-all` | Menandai semua notifikasi sudah dibaca. | `200` |
| `DELETE` | `/notifications/:id` | Menghapus notifikasi. | `200` |
| `GET` | `/activity-logs` | Menampilkan aktivitas user sendiri. Query: `entity`, `entityId`, `page`, `limit`. | `200` |

---

### 17. Admin: Pemantauan & User (`/admin`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/admin/dashboard` | Menampilkan jumlah seluruh data dan aktivitas terakhir. | `200` |
| `GET` | `/admin/analytics` | Menampilkan statistik posting, komentar, platform, dan brand teratas. | `200` |
| `GET` | `/admin/users` | Menampilkan semua user. | `200` |
| `GET` | `/admin/users/:id` | Menampilkan detail user beserta brand. | `200` |
| `POST` | `/admin/users` | Menambahkan admin baru. | `201` |
| `PATCH` | `/admin/users/:id` | Mengubah `status` atau `role` user. | `200` |
| `DELETE` | `/admin/users/:id` | Menghapus user (soft delete). | `200` |
| `GET` | `/admin/brands` | Menampilkan semua brand. | `200` |
| `GET` | `/admin/brands/:id` | Menampilkan detail brand. | `200` |
| `GET` | `/admin/social-accounts` | Menampilkan semua akun sosial. | `200` |
| `GET` | `/admin/posts` | Menampilkan semua jadwal dan posting. | `200` |
| `GET` | `/admin/posts/:id` | Menampilkan detail posting. | `200` |
| `GET` | `/admin/ai-jobs` | Menampilkan semua AI job. | `200` |
| `GET` | `/admin/comments` | Menampilkan semua komentar. | `200` |
| `GET` | `/admin/comments/:id` | Menampilkan detail komentar. | `200` |
| `PATCH` | `/admin/comments/:id/resolve` | Menandai komentar selesai atau belum. | `200` |
| `GET` | `/admin/activity-logs` | Menampilkan log aktivitas semua user. | `200` |

**Contoh Payload `POST /admin/users`**
```json
{
  "name": "Admin Kedua",
  "email": "admin2@example.com",
  "password": "password123",
  "role": "admin"
}
```

**Contoh Payload `PATCH /admin/users/:id`**
```json
{
  "status": "suspended",
  "role": "user"
}
```

**Contoh Payload `PATCH /admin/comments/:id/resolve`**
```json
{
  "resolved": true
}
```

*`status`: `active` | `suspended`. `role`: `user` | `admin`. Semua daftar menerima `page`, `limit` (maks. 200), dan `search`.*

---

### 18. Admin: Feature Flags (`/admin/feature-flags`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/admin/feature-flags` | Menampilkan semua feature flag. | `200` |
| `GET` | `/admin/feature-flags/:id` | Menampilkan detail feature flag. | `200` |
| `POST` | `/admin/feature-flags` | Menambahkan feature flag baru. | `201` |
| `PATCH` | `/admin/feature-flags/:id` | Mengubah feature flag. | `200` |
| `DELETE` | `/admin/feature-flags/:id` | Menghapus feature flag (soft delete). | `200` |
| `POST` | `/admin/feature-flags/:id/kill` | Mematikan fitur seketika. | `201` |

**Contoh Payload `POST /admin/feature-flags`**
```json
{
  "key": "fitur_baru",
  "label": "Fitur baru",
  "state": "partial",
  "rolloutPercent": 50
}
```

*`state`: `on` | `off` | `partial`.*

---

### 19. Admin: Konfigurasi (`/admin/*`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `GET` | `/admin/ai-models` | Menampilkan semua model AI. | `200` |
| `GET` | `/admin/ai-models/:id` | Menampilkan detail model AI. | `200` |
| `POST` | `/admin/ai-models` | Menambahkan model AI baru. | `201` |
| `PATCH` | `/admin/ai-models/:id` | Mengubah model AI. | `200` |
| `DELETE` | `/admin/ai-models/:id` | Menghapus model AI (soft delete). | `200` |
| `GET` | `/admin/platform-credentials` | Menampilkan semua credential platform. | `200` |
| `GET` | `/admin/platform-credentials/:id` | Menampilkan detail credential platform. | `200` |
| `POST` | `/admin/platform-credentials` | Menambahkan credential platform baru. | `201` |
| `PATCH` | `/admin/platform-credentials/:id` | Mengubah credential platform. | `200` |
| `DELETE` | `/admin/platform-credentials/:id` | Menghapus credential platform (soft delete). | `200` |
| `POST` | `/admin/platform-credentials/:id/rotate` | Mengganti referensi secret credential. | `201` |
| `GET` | `/admin/content-rules` | Menampilkan semua aturan konten. | `200` |
| `GET` | `/admin/content-rules/:id` | Menampilkan detail aturan konten. | `200` |
| `POST` | `/admin/content-rules` | Menambahkan aturan konten baru. | `201` |
| `PATCH` | `/admin/content-rules/:id` | Mengubah aturan konten. | `200` |
| `DELETE` | `/admin/content-rules/:id` | Menghapus aturan konten (soft delete). | `200` |
| `GET` | `/admin/alert-rules` | Menampilkan semua aturan alert. | `200` |
| `GET` | `/admin/alert-rules/:id` | Menampilkan detail aturan alert. | `200` |
| `POST` | `/admin/alert-rules` | Menambahkan aturan alert baru. | `201` |
| `PATCH` | `/admin/alert-rules/:id` | Mengubah aturan alert. | `200` |
| `DELETE` | `/admin/alert-rules/:id` | Menghapus aturan alert (soft delete). | `200` |
| `GET` | `/admin/system-settings` | Menampilkan semua setting. | `200` |
| `GET` | `/admin/system-settings/:key` | Menampilkan satu setting. | `200` |
| `PUT` | `/admin/system-settings` | Membuat atau mengubah setting. | `200` |
| `DELETE` | `/admin/system-settings/:key` | Menghapus setting (soft delete). | `200` |

**Contoh Payload `POST /admin/ai-models`**
```json
{
  "modelId": "sdxl-turbo",
  "displayName": "SDXL Turbo",
  "provider": "replicate",
  "useCase": "image_generation",
  "costPer1k": "0.012"
}
```

**Contoh Payload `POST /admin/platform-credentials`**
```json
{
  "platform": "instagram",
  "label": "IG production",
  "appId": "<app-id>",
  "secretRef": "vault://platform/ig/prod"
}
```

**Contoh Payload `POST /admin/content-rules`**
```json
{
  "name": "Kata kasar",
  "type": "keyword",
  "patterns": [
    "contoh"
  ],
  "action": "block"
}
```

**Contoh Payload `POST /admin/alert-rules`**
```json
{
  "name": "Publish gagal",
  "event": "post.failed",
  "channel": "email"
}
```

**Contoh Payload `PUT /admin/system-settings`**
```json
{
  "key": "maintenance_mode",
  "value": {
    "enabled": false
  }
}
```

**Baru tersimpan, belum memengaruhi aplikasi.**

---

### 20. Internal Cron (`/internal/cron`)

| Method | Endpoint | Deskripsi | Status |
| :--- | :--- | :--- | :--- |
| `POST` | `/internal/cron/tick-publish` | Menerbitkan jadwal yang sudah waktunya. | `201` |
| `POST` | `/internal/cron/tick-refresh-tokens` | Memperbarui token akun sosial. | `201` |

*Bukan untuk client. Wajib header `x-cron-secret`.*

## Upload file

API **tidak menerima file media**. Client meminta alamat unggah lewat `POST /brands/:brandId/storage/upload-intent`,
mengunggah filenya langsung ke storage (S3), lalu mendaftarkan metadatanya lewat `POST /brands/:brandId/media`.
URL publik dibentuk dari `STORAGE_BASE_URL` + `storageKey`.

## Job penjadwal

[`PostSchedulesSchedulerService`](src/post-schedules/post-schedules-scheduler.service.ts) berjalan otomatis bersama server (tanpa library tambahan).
Tiap putaran ia mengambil jadwal berstatus `scheduled` yang `scheduled_at`-nya sudah lewat, lalu mem-publish ke akun sosialnya.

| Env | Default | Arti |
|---|---|---|
| `SCHEDULER_ENABLED` | `true` | `false` untuk mematikan job (mis. di instance khusus API) |
| `SCHEDULER_INTERVAL_MS` | `30000` | jeda antar pemeriksaan (minimal 1000) |
| `SCHEDULER_BATCH_SIZE` | `20` | maks. jadwal yang diambil per putaran |

Perilakunya:
- **Aman untuk banyak instance.** Jadwal diambil dengan satu query `UPDATE ... FOR UPDATE SKIP LOCKED`, jadi dua server tidak pernah memproses jadwal yang sama.
- **Hasil.** Berhasil: baris `published_posts` dibuat, status `published`, notifikasi "Posting berhasil tayang". Gagal: status `failed` dan notifikasi berisi alasannya.
- **Pulih dari crash.** Jadwal yang macet di `publishing` lebih dari 10 menit diambil ulang. Jika `published_posts` untuk jadwal itu sudah ada, ia hanya ditandai `published` (tidak dikirim dua kali).
- **Tidak ada retry otomatis** untuk jadwal `failed`; user mengulang lewat `POST /schedules/:id/publish-now`.
- Ketepatan waktu sebesar `SCHEDULER_INTERVAL_MS`: dengan default, posting bisa tayang hingga 30 detik setelah jadwal.

## Layanan luar

| Bagian | Sekarang |
|---|---|
| Gambar, hapus background, caption, sentimen | `NineRouterAiProvider` lewat 9router (env `NINEROUTER_*`). Buat Gambar memakai Cloudflare Worker (`CLOUDFLARE_WORKER_URL`, `CLOUDFLARE_WORKER_SECRET`); hapus background memerlukan `NINEROUTER_IMAGE_MODEL` |
| Publish ke platform | Facebook, Instagram, dan Threads. `USE_MOCK_PUBLISHER=true` untuk simulasi |
| Statistik dan komentar | Ditarik otomatis tiap 6 jam (`INSIGHTS_SYNC_INTERVAL_MS`) atau lewat `POST /brands/:brandId/insights/sync` |
| OAuth media sosial dan Canva | Alur redirect/callback di server |
| Email reset password | **Belum ada.** Token hanya dikembalikan di response selain production |
| Pengaturan admin | AI Models, Platform Credentials, Content Rules, Alert Rules, dan System Settings **baru tersimpan**, belum dibaca aplikasi |

## Sebelum production

- Siapkan migration TypeORM (`synchronize` hanya aktif di mode development).
- Batasi `enableCors()` ke origin aplikasi, tambahkan rate limiting pada `/auth/*`.
- `JWT_SECRET` harus acak dan panjang (validasi Joi mensyaratkan minimal 32 karakter).
