# Spesifikasi API Vibr

Referensi seluruh endpoint backend Vibr: siapa yang boleh memakainya, apa yang dikirim, dan apa yang dikembalikan.

| | |
|---|---|
| Base URL production | `https://vibr.my.id/api` |
| Base URL lokal | `http://localhost:<PORT>/api` |
| Format | JSON (kecuali unggah gambar chat/Canva dan ekspor PNG) |
| Autentikasi | `Authorization: Bearer <accessToken>` |

> Baru mulai? Ikuti dulu [PANDUAN-PRAKTIK.md](PANDUAN-PRAKTIK.md), langkah demi langkah dengan Postman.

Dokumen terkait: [hak akses user dan admin](ROLES_AND_PERMISSIONS.md) · [ringkasan endpoint](../README.md#api-specification)

## Persiapan

1. Jalankan database dan API:
   ```bash
   npm run db:up
   npm run build
   npm run seed        # data demo (opsional, tapi disarankan)
   npm run start:dev
   ```
2. Buat **Environment** di Postman dengan variabel:

   | Variabel | Nilai awal |
   |---|---|
   | `baseUrl` | `http://localhost:3100/api` (sesuai `PORT` di `.env`) |
   | `token` | kosong, diisi setelah login |
   | `brandId`, `socialAccountId`, `mediaId`, `folderId`, `captionId`, `scheduleId`, `publishedPostId`, `commentId`, `aiJobId`, `canvaAccountId`, `notificationId` | kosong, diisi dari response |

3. Untuk semua request **selain yang ditandai publik**, tambahkan header
   `Authorization: Bearer {{token}}`. Cara mudah: tab **Authorization** di collection → Type *Bearer Token* → `{{token}}`.
4. Request `POST` / `PATCH` memakai header `Content-Type: application/json` (Body → raw → JSON).

**Tips otomatisasi.** Di tab *Tests* request login, tempel agar token tersimpan otomatis:

```javascript
const res = pm.response.json();
pm.environment.set("token", res.data.accessToken);
```

Cara yang sama untuk ID lain, mis. di request "Buat brand": `pm.environment.set("brandId", pm.response.json().data.id);`

## Format response

```json
{ "success": true,  "statusCode": 200, "message": "Success", "data": { } }
{ "success": false, "statusCode": 400, "message": "Validation failed", "errors": ["..."] }
```

Kode yang umum: `200` OK, `201` dibuat, `202` diterima dan diproses di latar belakang (AI job),
`400` validasi gagal, `401` token salah/tidak ada atau akun disuspend/dihapus, `403` bukan admin / fitur dimatikan / akun tidak aktif / izin platform
kurang, `404` tidak ditemukan atau milik user lain, `409` konflik (duplikat / status tidak boleh diubah),
`429` batas pemakaian AI tercapai, `502`–`504` layanan luar (AI, Canva, Meta) gagal atau tidak merespons.

Field yang tidak dikenal di body atau query ditolak dengan `400`.

## Urutan tes yang disarankan

Login → Buat brand → Hubungkan akun sosial → Daftarkan media → (Generate caption) → Buat jadwal →
Publish now → Lihat kalender / published posts / insights → komentar → notifikasi.

Login demo setelah seed: `zahira@vibr.app` / `Password123`. Seed sudah mengisi brand "Vibr Studio", 2 akun
(Instagram, Facebook), 22 jadwal, 20 posting tayang beserta statistiknya, dan 4 komentar. Ambil `brandId` dari
`GET /brands`.

---

## 1. Health

### GET `{{baseUrl}}/health` (publik)
Tanpa body.

---

## 2. Auth (semua publik)

### POST `{{baseUrl}}/auth/register`
```json
{
  "name": "Budi Santoso",
  "email": "budi@example.com",
  "password": "Password123"
}
```
Password 8–72 karakter. Email yang sudah terdaftar (termasuk akun yang dihapus) → `409`.
Response berisi `accessToken` dan `user`.

### POST `{{baseUrl}}/auth/login`
```json
{
  "email": "zahira@vibr.app",
  "password": "Password123"
}
```
Salah email/password → `401`. Akun `suspended` → `403`.

### POST `{{baseUrl}}/auth/google`
```json
{ "idToken": "<ID token dari Google Sign-In>" }
```
Mendaftarkan akun otomatis bila emailnya belum ada. Response sama seperti login, ditambah `isNewUser`.
Token tidak valid → `401`. Akun tidak aktif → `403`.

### POST `{{baseUrl}}/auth/forgot-password`
```json
{ "email": "zahira@vibr.app" }
```
Selain production, response menyertakan `resetToken` (belum ada layanan email).

### POST `{{baseUrl}}/auth/reset-password`
```json
{
  "token": "<resetToken dari forgot-password>",
  "password": "PasswordBaru123"
}
```
Token berlaku 15 menit.

---

## 3. Profil (`/users`)

### GET `{{baseUrl}}/users/me`
Tanpa body.

### PATCH `{{baseUrl}}/users/me`
```json
{
  "name": "Zahira Putri",
  "avatarUrl": "https://example.com/avatar.png"
}
```
Semua field opsional.

### DELETE `{{baseUrl}}/users/me`
Tanpa body. Menghapus akun **secara permanen** beserta brand, jadwal, media dan filenya, caption, komentar, token akun
sosial, dan riwayat chat. Tidak bisa dibatalkan. Posting yang sudah tayang di platform tidak ikut terhapus.

---

## 4. Brand

### POST `{{baseUrl}}/brands`
```json
{
  "name": "Kopi Senja",
  "description": "Kedai kopi lokal dengan suasana hangat.",
  "industry": "Food & Beverage",
  "toneOfVoice": "santai, ramah, sedikit humor",
  "primaryColor": "#7C3AED",
  "secondaryColor": "#34D399"
}
```
Hanya `name` yang wajib. Warna harus format `#RRGGBB`. Simpan `data.id` sebagai `brandId`.

### GET `{{baseUrl}}/brands`
Daftar brand milik user (beserta akun sosial dan logo).

### GET `{{baseUrl}}/brands/{{brandId}}`

### PATCH `{{baseUrl}}/brands/{{brandId}}`
```json
{
  "name": "Kopi Senja Official",
  "toneOfVoice": "profesional",
  "primaryColor": "#112233",
  "logoAssetId": "{{mediaId}}"
}
```
Semua opsional. `logoAssetId` harus media milik brand ini, jadi: buat brand → daftarkan media (bagian 7) → PATCH.

### DELETE `{{baseUrl}}/brands/{{brandId}}`

---

## 5. Akun sosial

### GET `{{baseUrl}}/brands/{{brandId}}/social-accounts`

Token akun tidak pernah muncul di response. Simpan `data[].id` sebagai `socialAccountId`.

### GET `{{baseUrl}}/social/oauth/providers`
Platform yang siap dihubungkan di server ini: `{ "platforms": ["facebook", "instagram", "threads"] }`.

### GET `{{baseUrl}}/social/oauth/:platform/connect?brandId={{brandId}}`
`platform`: `facebook` | `instagram` | `threads`. Response: `{ "url": "…", "state": "…" }`. Buka `url` di browser;
setelah user memberi izin, platform memanggil callback dan akun tersimpan di brand.

### GET `{{baseUrl}}/social/oauth/:platform/callback` (publik)
Dipanggil oleh Meta/Threads, bukan oleh client. Diverifikasi lewat `state` dan menampilkan halaman hasil (HTML).

### POST `{{baseUrl}}/social/oauth/:platform/import-token`
```json
{ "brandId": "{{brandId}}", "accessToken": "<User Access Token dari Graph API Explorer>" }
```
Cadangan untuk pengembangan bila dialog OAuth tidak menampilkan Halaman/akun.

### DELETE `{{baseUrl}}/social-accounts/{{socialAccountId}}`
Memutuskan akun dan menghapus tokennya.

---

## 6. Akun Canva (milik user)

Cara yang dipakai aplikasi adalah OAuth:

| Method | Path | Fungsi |
|---|---|---|
| GET | `/canva/oauth/connect` | Mengembalikan `url` untuk dibuka di browser |
| GET | `/canva/oauth/callback` (publik) | Dipanggil Canva, menampilkan halaman hasil |
| GET | `/canva/oauth/status` | `{ connected, expiresAt, scope }` |
| DELETE | `/canva/oauth/disconnect` | Memutuskan koneksi |

Endpoint `/canva-accounts` di bawah menyimpan data akun terpisah dari koneksi OAuth tersebut.

### GET `{{baseUrl}}/canva-accounts`

### POST `{{baseUrl}}/canva-accounts`
```json
{
  "canvaUserId": "canva-user-123",
  "accessToken": "token-akses-canva",
  "refreshToken": "token-refresh-canva",
  "expiresAt": "2027-01-01T00:00:00Z"
}
```

### DELETE `{{baseUrl}}/canva-accounts/{{canvaAccountId}}`

---

## 7. Library media

API tidak menerima file media. Urutannya:

1. `POST /brands/:brandId/storage/upload-intent` untuk mendapat `uploadUrl` dan `storageKey`.
2. `PUT` isi file ke `uploadUrl` dengan `headers` yang diberikan.
3. `POST /brands/:brandId/media` untuk mendaftarkan metadatanya.

### POST `{{baseUrl}}/brands/{{brandId}}/storage/upload-intent`
```json
{ "filename": "latte.png", "mimeType": "image/png", "size": 245000, "purpose": "media" }
```
`purpose` opsional: `media` | `thumbnail`. Response berisi `method`, `uploadUrl`, `headers`, `storageKey`, dan
`expiresAt`.

### POST `{{baseUrl}}/brands/{{brandId}}/media`
```json
{
  "storageKey": "brands/kopi-senja/2026/11/latte.png",
  "filename": "latte.png",
  "mimeType": "image/png",
  "size": 245000,
  "type": "image",
  "origin": "gallery",
  "folderId": "{{folderId}}",
  "width": 1080,
  "height": 1080,
  "thumbnail": "brands/kopi-senja/2026/11/latte-thumb.png"
}
```
Wajib: `storageKey`, `filename`, `mimeType`, `size` (byte). Lainnya opsional.
`type`: `image` | `video` (otomatis dari `mimeType` bila kosong). `origin`: `gallery` | `image_ai` | `canva` | `background_removal`.
Untuk video tambahkan `"duration": 15` (detik). Gambar maksimal 10 MB (`10485760`), lebih → `400`.
Response berisi `url` dan `thumbnailUrl` (dari `STORAGE_BASE_URL` + key). Simpan `data.id` sebagai `mediaId`.

Contoh video:
```json
{
  "storageKey": "brands/kopi-senja/2026/11/reel.mp4",
  "filename": "reel.mp4",
  "mimeType": "video/mp4",
  "size": 8400000,
  "width": 1080,
  "height": 1920,
  "duration": 15
}
```

### GET `{{baseUrl}}/brands/{{brandId}}/media`
Query opsional: `?origin=image_ai&type=image&folderId={{folderId}}`

### PATCH `{{baseUrl}}/media/{{mediaId}}`  (pindah folder)
```json
{ "folderId": "{{folderId}}" }
```
Keluarkan dari folder: `{ "folderId": null }`.

### DELETE `{{baseUrl}}/media/{{mediaId}}`

---

## 8. Folder

### GET `{{baseUrl}}/brands/{{brandId}}/folders`

### POST `{{baseUrl}}/brands/{{brandId}}/folders`
```json
{ "name": "Campaign Oktober" }
```
Nama kembar dalam satu brand → `409`. Simpan `data.id` sebagai `folderId`.

### PATCH `{{baseUrl}}/folders/{{folderId}}`
```json
{ "name": "Campaign November" }
```

### DELETE `{{baseUrl}}/folders/{{folderId}}`
Folder dihapus, media di dalamnya tetap ada tanpa folder.

---

## 9. Dashboard

### GET `{{baseUrl}}/brands/{{brandId}}/dashboard/home`
Query opsional: `?timezone=Asia/Jakarta`. Berisi sapaan, statistik (terjadwal, tayang minggu ini, perlu dibalas),
jadwal hari ini, dan daftar tools.

---

## 10. AI jobs (gambar)

Semua endpoint pembuat job menjawab **`202`** dengan job berstatus `pending`; proses jalan di latar belakang.
Polling `GET /ai-jobs/{{aiJobId}}` sampai `status` = `completed` atau `failed`.
Hasilnya otomatis masuk Library brand. Fitur ini tidak memerlukan Canva.

### POST `{{baseUrl}}/brands/{{brandId}}/ai-jobs/generate-image`
```json
{
  "prompt": "Secangkir latte dengan latar ungu pastel, gaya minimalis",
  "style": "minimal",
  "tone": "Casual",
  "aspectRatio": "1:1",
  "referenceAssetIds": ["{{mediaId}}"]
}
```
Hanya `prompt` yang wajib. `tone` teks bebas; bila kosong memakai tone brand.
`style`: `realistic` | `illustration` | `minimal` | `vibrant`. `aspectRatio`: `1:1` | `16:9` | `5:4` | `4:3` | `3:2` | `2:1` | `9:16` | `4:5` | `3:4` | `2:3` | `1:2`.
Gambar dibuat Cloudflare Worker bila `CLOUDFLARE_WORKER_URL` dan `CLOUDFLARE_WORKER_SECRET` diisi; kalau tidak, lewat 9router.
`referenceAssetIds` = maksimal 4 media milik brand (`referenceAssetId` versi lama masih diterima). Simpan `data.id` sebagai `aiJobId`.

### GET `{{baseUrl}}/ai-jobs/{{aiJobId}}`
Setelah `completed`, response menyertakan `resultAsset` (media hasil, `origin: image_ai`) dan
`outputJson.mediaAssetId`. Jika `failed`, alasannya di `outputJson.error`.

### POST `{{baseUrl}}/ai-jobs/{{aiJobId}}/regenerate`
Tanpa body. Membuat job baru (`regenerate_image`) dengan parameter yang sama.

### POST `{{baseUrl}}/brands/{{brandId}}/ai-jobs/remove-background`
```json
{ "mediaAssetId": "{{mediaId}}" }
```
Hasilnya PNG transparan sebagai media baru dengan `origin: background_removal`.

### GET `{{baseUrl}}/brands/{{brandId}}/ai-jobs`
Query opsional: `?jobType=generate_image`
(`generate_image` | `regenerate_image` | `remove_background` | `caption` | `sentiment`).

---

## 11. Caption

### POST `{{baseUrl}}/brands/{{brandId}}/captions/generate`
```json
{ "prompt": "Promo kopi susu gula aren, beli 2 gratis 1 akhir pekan ini" }
```
Hasil disimpan dan tercatat di AI jobs. Simpan `data.id` sebagai `captionId`.

### GET `{{baseUrl}}/brands/{{brandId}}/captions`

### GET `{{baseUrl}}/captions/{{captionId}}`

### PATCH `{{baseUrl}}/captions/{{captionId}}`
```json
{
  "caption": "Weekend jadi lebih manis. Beli 2 gratis 1!",
  "hashtags": ["KopiSenja", "PromoAkhirPekan"]
}
```
Hashtag tanpa tanda `#`. Caption maks. 2200 karakter.

### DELETE `{{baseUrl}}/captions/{{captionId}}`

---

## 12. Jadwal posting (`/schedules`)

Satu jadwal = satu akun sosial. Untuk Instagram **dan** Facebook buat dua jadwal.

### POST `{{baseUrl}}/brands/{{brandId}}/schedules`
Draft dengan caption manual dan dua media (urutan array = urutan tampil):
```json
{
  "socialAccountId": "{{socialAccountId}}",
  "title": "Promo akhir pekan",
  "postType": "post",
  "caption": "Weekend jadi lebih manis ☕",
  "mediaAssetIds": ["{{mediaId}}"]
}
```
Terjadwal dengan caption AI yang tersimpan (isi `captionId` **atau** `caption`, tidak keduanya):
```json
{
  "socialAccountId": "{{socialAccountId}}",
  "title": "Promo akhir pekan",
  "postType": "reel",
  "captionId": "{{captionId}}",
  "mediaAssetIds": ["{{mediaId}}"],
  "scheduledAt": "2026-12-01T02:00:00Z"
}
```
Wajib: `socialAccountId`, `title`. `postType`: `post` | `story` | `reel`. Maks. 10 media.
Dengan `scheduledAt` (harus di masa depan) status `scheduled`; tanpa itu `draft`.
Akun harus berstatus `connected` dan milik brand ini. Simpan `data.id` sebagai `scheduleId`.

### GET `{{baseUrl}}/brands/{{brandId}}/schedules`
Query opsional: `?status=scheduled&from=2026-11-01T00:00:00Z&to=2026-11-30T23:59:59Z&page=1&limit=20`
(`status`: `draft` | `scheduled` | `publishing` | `published` | `failed`).

### GET `{{baseUrl}}/schedules/{{scheduleId}}`

### PATCH `{{baseUrl}}/schedules/{{scheduleId}}`
```json
{
  "title": "Promo akhir pekan (revisi)",
  "caption": "Caption baru",
  "mediaAssetIds": ["{{mediaId}}"],
  "scheduledAt": "2026-12-02T03:00:00Z"
}
```
Semua opsional; `mediaAssetIds` mengganti seluruh daftar media. Jadwal berstatus `publishing`/`published` → `409`.

### POST `{{baseUrl}}/schedules/{{scheduleId}}/schedule`
```json
{ "scheduledAt": "2026-12-01T02:00:00Z" }
```

### POST `{{baseUrl}}/schedules/{{scheduleId}}/unschedule`
Tanpa body. Kembali ke `draft`.

### POST `{{baseUrl}}/schedules/{{scheduleId}}/publish-now`
Tanpa body. Menerbitkan ke platform saat itu juga. Berhasil → status `published` dan muncul di `published-posts`; gagal →
status `failed` dan alasannya dikirim lewat notifikasi. Jadwal `failed` boleh dicoba lagi.

Aturan platform: Instagram wajib punya media; Threads maksimal 1 media dan teksnya dipotong di 500 karakter; Facebook
boleh hanya teks, tetapi tidak video bersama media lain. `story` dan `reel` hanya dibedakan di Instagram. `USE_MOCK_PUBLISHER=true` di env membuat penerbitan hanya simulasi.

### DELETE `{{baseUrl}}/schedules/{{scheduleId}}`

### GET `{{baseUrl}}/brands/{{brandId}}/calendar?month=2026-11`
Query: `month` wajib (`YYYY-MM`), `timezone` opsional (default `Asia/Jakarta`).
Jadwal dikelompokkan per tanggal lokal.

---

## 13. Posting yang sudah tayang

### GET `{{baseUrl}}/brands/{{brandId}}/published-posts`
Query opsional: `?platform=instagram&page=1&limit=20`. Tiap item membawa snapshot statistik terbaru.

### GET `{{baseUrl}}/published-posts/{{publishedPostId}}`
Detail beserta seluruh riwayat snapshot (untuk grafik). Ambil `publishedPostId` dari list di atas.

---

## 14. Insights

### GET `{{baseUrl}}/brands/{{brandId}}/insights/overview`
Query opsional: `?range=30d&platform=instagram&timezone=Asia/Jakarta`
(`range`: `7d` | `30d` | `90d`, default `7d`).
Berisi total reach, engagement rate, jumlah posting terlacak, rata-rata reach per posting, best post time,
dan grafik engagement. Persentase perubahan `null` bila periode sebelumnya kosong.

### GET `{{baseUrl}}/brands/{{brandId}}/insights/performance`
Query opsional: `?days=30&platform=threads&postType=post` (`days`: `7` | `14` | `30` | `60` | `90`, default `7`).
Dipakai layar Wawasan di aplikasi. Hanya menghitung posting yang tayang dalam periode itu.
```json
{
  "days": 30, "postCount": 1, "trackedCount": 1,
  "totals": { "views": 200, "interactions": 10, "engagementRate": 5, "avgReachPerPost": null },
  "series": [{ "date": "2026-12-29", "views": 200, "interactions": 10, "engagementRate": 5, "avgReachPerPost": null }],
  "topPosts": [{ "id": "…", "title": "Promo", "platform": "threads", "postType": "post",
                 "publishedAt": "…", "interactions": 10, "engagementRate": 5 }],
  "sync": { "syncedAt": "…", "issues": [{ "platform": "facebook", "accountName": "Toko", "issue": "permission" }] }
}
```
`null` berarti platform tidak memberikan datanya. `issue`: `permission` (izin kurang), `expired` (hubungkan ulang akun),
atau `error`.

### POST `{{baseUrl}}/brands/{{brandId}}/insights/sync`
Tanpa body. Menarik statistik dan komentar terbaru dari Facebook, Instagram, dan Threads, paling sering sekali per 5 menit
per brand. Server juga menariknya otomatis tiap 6 jam bila `SCHEDULER_ENABLED` aktif.

---

## 15. Komentar

### GET `{{baseUrl}}/brands/{{brandId}}/comments`
Query opsional: `?filter=questions&from=2026-11-01T00:00:00Z&to=2026-11-30T23:59:59Z`
(`filter`: `all` | `positive` | `questions` | `negative` | `neutral`).
Tambahkan `publishedPostId=<uuid>` untuk komentar pada satu postingan yang sudah tayang.
Berisi `counts`, `priority` (belum selesai dan berlabel negative/question), dan `recent`.
Simpan salah satu `id` sebagai `commentId`.

### POST `{{baseUrl}}/comments/{{commentId}}/analyze`
Tanpa body. Analisis sentimen AI; membuat/memperbarui label (`positive` | `negative` | `question` | `neutral`).
Komentar stiker atau gambar tampil sebagai `[Stiker atau gambar]` dan berlabel `neutral`.

### POST `{{baseUrl}}/comments/{{commentId}}/replies`
```json
{ "replyText": "Terima kasih! Tutorialnya segera kami buat 💜" }
```
Balasan dikirim ke platform asalnya, lalu komentar ditandai selesai. Bila platform menolak, tidak ada yang disimpan:
`403` (izin kurang atau koneksi berakhir) atau `502`.

### POST `{{baseUrl}}/comments/{{commentId}}/resolve`
Tanpa body.

### POST `{{baseUrl}}/comments/{{commentId}}/reopen`
Tanpa body.

---

## 16. Notifikasi

### GET `{{baseUrl}}/notifications`
Query opsional: `?unreadOnly=true&page=1&limit=20`. Response menyertakan jumlah `unread`.

### POST `{{baseUrl}}/notifications/{{notificationId}}/read`
Tanpa body.

### POST `{{baseUrl}}/notifications/read-all`
Tanpa body.

### DELETE `{{baseUrl}}/notifications/{{notificationId}}`

---

## 17. Audit log

### GET `{{baseUrl}}/activity-logs`
Query opsional: `?entity=post_schedules&entityId=<uuid>&page=1&limit=20`.
Hanya log milik user yang login.

---

## 18. Asisten AI (chat)

### POST `{{baseUrl}}/chat`
```json
{ "message": "Buatkan ide konten kopi untuk minggu ini", "conversationId": "<uuid, kosongkan untuk percakapan baru>" }
```
Untuk menyertakan gambar, kirim `multipart/form-data` dengan field `image` (JPG, PNG, atau WebP, maks. 5 MB).
Response: `{ "conversationId": "…", "reply": "…" }`. Pesan maks. 5000 karakter.

### GET `{{baseUrl}}/chat/conversations`
### GET `{{baseUrl}}/chat/conversations/:id/messages`
Maksimal 200 pesan.
### DELETE `{{baseUrl}}/chat/conversations/:id`

---

## 19. AI langsung (`/gemini`)

Hasilnya tidak disimpan. Nama path dipertahankan untuk aplikasi yang sudah beredar.

### POST `{{baseUrl}}/gemini/caption-from-image`
```json
{
  "imageUrl": "https://…/latte.png",
  "platform": "instagram",
  "tone": "Casual",
  "language": "id",
  "brandContext": "Kedai kopi lokal",
  "hashtagCount": 5
}
```
Hanya `imageUrl` yang wajib. `tone`: `Professional` | `Casual` | `Playful` | `Witty` | `Inspirational`.
`language`: `id` | `en`. `hashtagCount`: 1–10. Response: `{ "caption": "…", "hashtags": ["…"] }`.

### POST `{{baseUrl}}/gemini/optimize`
Mengubah prompt menjadi spesifikasi desain. Body sama dengan `POST /generator`, tanpa `brandKitId` dan `references`.

---

## 20. Desain Canva (`/generator`, `/canva`)

Memerlukan akun Canva yang terhubung (bagian 6).

### POST `{{baseUrl}}/generator`
```json
{
  "prompt": "Poster promo kopi susu",
  "designType": "poster",
  "targetAudience": "Mahasiswa",
  "preferredStyle": "Minimal",
  "tone": "Casual",
  "orientation": "Portrait",
  "aspectRatio": "4:5",
  "brandKitId": "<opsional>",
  "references": ["<mediaId dari /canva/assets/upload>"]
}
```
Hanya `prompt` yang wajib. `preferredStyle`: `Realistic` | `Illustration` | `Minimal` | `Vibrant`.
`tone`: `Professional` | `Casual` | `Playful`. `orientation`: `Landscape` | `Portrait`. Maks. 10 referensi.
Response berisi `jobId`, `status`, dan `polling.waitSeconds`.

| Method | Path | Fungsi |
|---|---|---|
| GET | `/generator/:jobId` | Cek status. Ikuti `retryAfterSeconds` bila ada |
| GET | `/generator/:jobId/export/png` | Mengunduh PNG (binary, bukan JSON) |
| POST | `/generator/:jobId/save-to-library` | Body `{ "brandId": "…" }`, menyimpan hasil ke Library |
| GET | `/generator/history` | Query `page`, `limit`, `status`, `search`, `sort` |
| GET | `/generator/history/:jobId` | Detail satu desain |
| POST | `/canva/assets/upload` | `multipart/form-data`, field `file` (JPG, PNG, WebP, maks. 10 MB) |
| GET | `/canva/brand-kits` | Brand kit di akun Canva user |
| GET | `/canva/tools` | Tool Canva yang tersedia |
| POST | `/canva/execute` | Body `{ "toolName": "…", "arguments": {} }`, dijalankan di akun Canva user |

---

## 21. Internal (cron)

Bukan untuk client. Wajib header `x-cron-secret: <CRON_SECRET>` atau `Authorization: Bearer <CRON_SECRET>`; selain itu
`401`.

| Method | Path | Fungsi |
|---|---|---|
| POST | `/internal/cron/tick-publish` | Menerbitkan jadwal yang sudah waktunya |
| POST | `/internal/cron/tick-refresh-tokens` | Memperbarui token akun sosial |

---

## 22. Admin (butuh role `admin`)

Admin pertama dibuat oleh `npm run seed` (lihat `src/database/seed.ts`). **Ganti password bawaannya sebelum server dibuka
ke publik.** Token user biasa → `403`.

### 22.1 Pemantauan dan pengelolaan user

Semua daftar menerima `?page=1&limit=50&search=…` (`limit` maks. 200) dan mengembalikan
`{ items, total, page, limit, pages }`.

| Method | Path | Fungsi |
|---|---|---|
| GET | `/admin/dashboard` | Jumlah seluruh data dan 10 aktivitas terakhir |
| GET | `/admin/analytics` | Statistik posting dan komentar, per platform, dan 5 brand teratas |
| GET | `/admin/users` | Daftar user (cari nama atau email) |
| POST | `/admin/users` | Menambah admin |
| GET | `/admin/users/:id` | Detail user beserta brand |
| PATCH | `/admin/users/:id` | Mengubah `status` dan/atau `role` |
| DELETE | `/admin/users/:id` | Soft delete: akun tidak bisa login, datanya tetap tersimpan |
| GET | `/admin/brands` · `/admin/brands/:id` | Daftar dan detail brand |
| GET | `/admin/social-accounts` | Daftar akun sosial yang terhubung |
| GET | `/admin/posts` · `/admin/posts/:id` | Jadwal dan posting semua brand |
| GET | `/admin/ai-jobs` | Daftar AI job |
| GET | `/admin/comments` · `/admin/comments/:id` | Daftar dan detail komentar |
| PATCH | `/admin/comments/:id/resolve` | Body `{ "resolved": true }` |
| GET | `/admin/activity-logs` | Log aktivitas semua user |

Body `POST /admin/users` (`password` minimal 8 karakter; `role` opsional, default `admin`):
```json
{ "name": "Admin Kedua", "email": "admin2@example.com", "password": "<password>", "role": "admin" }
```
Body `PATCH /admin/users/:id` (`status`: `active` | `suspended`; `role`: `user` | `admin`):
```json
{ "status": "suspended" }
```

> Bagian 22.2–22.5 dan 22.7 baru menyimpan data dan belum memengaruhi aplikasi. Lihat [Batasan Saat Ini](ROLES_AND_PERMISSIONS.md#6-batasan-saat-ini).

### 22.2 AI Models — `/admin/ai-models`

| Method | Path | Catatan |
|---|---|---|
| GET  | `/`       | Daftar semua model (urut useCase, lalu displayName) |
| GET  | `/:id`    | Detail satu model |
| POST | `/`       | Tambah model baru. `isDefault: true` otomatis un-set default lain pada useCase sama |
| PATCH| `/:id`    | Partial update |
| DELETE| `/:id`   | Soft delete |

Body `POST /`:
```json
{
  "modelId": "sdxl-turbo",
  "displayName": "SDXL Turbo",
  "provider": "replicate",
  "useCase": "image_generation",
  "costPer1k": "0.012",
  "monthlyCapUsd": "250.00",
  "isEnabled": true,
  "isDefault": false,
  "notes": "Fallback cepat untuk variant image."
}
```

### 22.3 Platform Credentials — `/admin/platform-credentials`

API key per platform (shared pool), BUKAN token user. `secretRef` adalah pointer ke vault — nilai asli di luar DB.

| Method | Path | Catatan |
|---|---|---|
| GET  | `/`             | List |
| GET  | `/:id`          | Detail |
| POST | `/`             | Tambah credential baru |
| PATCH| `/:id`          | Partial update |
| POST | `/:id/rotate`   | Rotate secret: update `secretRef` + set `lastRotatedAt=now()` |
| DELETE| `/:id`         | Soft delete |

Body `POST /:id/rotate`:
```json
{ "secretRef": "vault://platform/ig/prod-v2", "expiresAt": "2027-06-01T00:00:00Z" }
```

### 22.4 Content Rules — `/admin/content-rules`

`GET /` · `GET /:id` · `POST /` · `PATCH /:id` · `DELETE /:id` (soft delete). Field: `name`, `type` (`keyword` | `regex` | `ai_toxicity` | `ai_sentiment`),
`patterns` (array), `threshold` (0..1), `action` (`warn`|`block`|`review`), `state` (`draft`|`active`|`disabled`), `priority` (0..10000).

### 22.5 Alert Rules — `/admin/alert-rules`

`GET /` · `GET /:id` · `POST /` · `PATCH /:id` · `DELETE /:id` (soft delete). Field: `event`, `condition`, `debounceMinutes`, `priority` (`low`|`medium`|`high`|`critical`), `channel` (`email`|`slack`|`webhook`|`inapp`), `target`, `recipients` (array UUID admin), `state`.

### 22.6 Feature Flags — `/admin/feature-flags`

| Method | Path | Catatan |
|---|---|---|
| GET  | `/`           | List |
| GET  | `/:id`        | Detail |
| POST | `/`           | Tambah flag. `key`: huruf kecil + underscore |
| PATCH| `/:id`        | Partial update |
| POST | `/:id/kill`   | Kill switch: paksa `state=off`, biarkan rolloutPercent & audience |
| DELETE| `/:id`       | Soft delete |

Hanya lima key di [Feature Flag](ROLES_AND_PERMISSIONS.md#4-feature-flag) yang berpengaruh. Key itu tidak
bisa diganti. `state`: `on` | `off` | `partial` (sebagian user sesuai `rolloutPercent`, 0–100).

### 22.7 System Settings — `/admin/system-settings`

Key/value jsonb untuk konfigurasi global (`maintenance_mode`, `backup.schedule`, `storage.quota_gb`, dst).

| Method | Path | Catatan |
|---|---|---|
| GET  | `/`           | List semua setting |
| GET  | `/:key`       | Ambil by key |
| PUT  | `/`           | Upsert (`{ "key": "...", "value": ..., "description": "..." }`) |
| DELETE| `/:key`      | Soft delete |

Body `PUT /` (contoh toggle maintenance):
```json
{
  "key": "maintenance_mode",
  "value": { "enabled": true, "message": "Upgrade jam 03:00 WIB" }
}
```

---

## Contoh tes negatif

| Skenario | Request | Hasil |
|---|---|---|
| Tanpa token | `GET /brands` tanpa header | `401` |
| Body salah | `POST /brands` dengan `{ "primaryColor": "merah" }` | `400` |
| Field tak dikenal | `POST /brands` dengan `{ "name": "A", "foo": 1 }` | `400` (whitelist) |
| Data user lain | `GET /brands/<id brand user lain>` | `404` |
| Jadwal masa lalu | `POST .../schedules` dengan `scheduledAt` kemarin | `400` |
| Caption ganda | `POST .../schedules` dengan `captionId` **dan** `caption` | `400` |
| Edit setelah tayang | `PATCH /schedules/{{scheduleId}}` setelah publish | `409` |
| Folder kembar | `POST .../folders` dengan nama yang sama | `409` |
| Gambar > 10 MB | `POST .../media` dengan `"size": 20000000` | `400` |
| User biasa akses admin | `GET /admin/ai-models` pakai token user biasa | `403` |
| Admin tanpa token | `GET /admin/ai-models` tanpa Authorization | `401` |
| Flag key invalid | `POST /admin/feature-flags` dengan `"key": "AI_V"` (huruf besar) | `400` |
