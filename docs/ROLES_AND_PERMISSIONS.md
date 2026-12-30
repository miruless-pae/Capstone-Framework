# Dokumentasi Role & Hak Akses

Dokumen ini menjelaskan kontrol akses, daftar **role**, matriks hak akses, dan aturan akses seluruh endpoint **vibr-api**.
Semua path diawali `/api`.

---

## 1. Arsitektur Autentikasi & Otorisasi

Vibr memakai **role tetap** (`user` dan `admin`), pengecekan **kepemilikan data**, dan **feature flag**. Tidak ada tabel
permission seperti `<module>.<action>`.

1. **Endpoint publik (`@Public()`)**: dapat diakses tanpa login.
2. **JWT (`JwtAuthGuard`)**: berlaku untuk semua endpoint lain. Memeriksa header `Authorization: Bearer <accessToken>`.
   Token berlaku 7 hari (`JWT_EXPIRES_IN`). Token tidak valid → `401`.
   Status dan role dibaca dari database pada setiap permintaan, jadi suspend, hapus akun, dan perubahan role langsung
   berlaku tanpa menunggu token kedaluwarsa. Akun yang disuspend atau dihapus → `401`.
3. **Role admin (`AdminGuard`)**: dipasang di semua `/admin/*`. Role selain `admin` → `403`.
4. **Kepemilikan data**: endpoint user hanya mengembalikan data milik pemilik token, juga bila ia admin. Data milik orang
   lain → `404`.
5. **Feature flag (`@RequireFeature`)**: fitur yang dimatikan admin → `403`.
6. **Role default**: akun baru dari `/auth/register` atau `/auth/google` selalu mendapat role `user`.

---

## 2. Daftar Role

| Role | Deskripsi | Cakupan Utama |
| :--- | :--- | :--- |
| **Publik** | Pengunjung tanpa login | Daftar, login, dan reset password. |
| **`user`** | Pengguna aplikasi (role default) | Mengelola brand, media, konten AI, jadwal posting, komentar, dan wawasan miliknya sendiri. |
| **`admin`** | Pengelola sistem | Semua kemampuan `user` untuk datanya sendiri, ditambah memantau seluruh sistem, mengelola user, dan mengatur fitur. |

---

## 3. Matriks Role vs Hak Akses

| Modul | `user` | `admin` |
| :--- | :--- | :--- |
| **Akun** | Melihat, mengubah, dan menghapus akunnya sendiri | Sama, ditambah melihat semua user, mengubah status dan role, menghapus user, menambah admin |
| **Brand** | Melihat, membuat, mengubah, dan menghapus brand miliknya | Sama, ditambah melihat semua brand |
| **Akun sosial** | Menghubungkan dan memutuskan Facebook, Instagram, Threads miliknya | Sama, ditambah melihat semua akun sosial |
| **Canva** | Menghubungkan Canva, membuat dan mengekspor desain | Sama |
| **Media & folder** | Mengunggah, melihat, memindahkan, dan menghapus miliknya | Sama |
| **AI gambar & caption** | Membuat gambar, menghapus background, membuat dan mengubah caption | Sama, ditambah melihat semua AI job |
| **Asisten AI** | Chat, melihat, dan menghapus percakapannya | Sama |
| **Jadwal & posting** | Membuat, mengubah, menjadwalkan, menerbitkan, dan menghapus miliknya | Sama, ditambah melihat semua posting |
| **Wawasan** | Melihat performa brand miliknya | Sama, ditambah analitik seluruh sistem |
| **Komentar** | Melihat, membalas, dan menandai selesai di posting miliknya | Sama, ditambah melihat dan menandai semua komentar |
| **Notifikasi & aktivitas** | Miliknya sendiri | Sama, ditambah log aktivitas semua user |
| **Feature flag** | — | Melihat, membuat, mengubah, mematikan, dan menghapus |
| **Konfigurasi sistem** | — | Mengelola model AI, credential platform, aturan konten, aturan alert, dan setting |

**Yang tidak bisa dilakukan `admin`:** mengubah, menerbitkan, atau menghapus posting user; membalas komentar atas nama user;
melihat password atau token akun sosial user; dan membaca percakapan user dengan asisten AI.

---

## 4. Feature Flag

| Key | Yang dimatikan |
| :--- | :--- |
| `ai_image_generation` | Buat gambar, regenerate, desain Canva, dan optimasi prompt |
| `remove_background` | Hapus background |
| `ai_caption` | Buat caption dari teks maupun gambar |
| `ai_chat` | Mengirim pesan ke asisten (riwayat tetap bisa dibuka) |
| `threads_scheduling` | Menjadwalkan posting ke Threads (jadwal yang sudah ada tetap tayang) |

Kelima flag ini tidak bisa dihapus atau diganti key-nya. Flag lain hanya tersimpan sebagai catatan.

---

## 5. Matriks Akses Endpoint (URL)

### A. Publik (Tanpa Login)

| Method | Endpoint | Keterangan | Catatan |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Mengecek apakah server berjalan. | — |
| `POST` | `/auth/register` | Mendaftarkan user baru (role `user`) dan mengembalikan `accessToken`. | — |
| `POST` | `/auth/login` | Login dengan email dan password, mengembalikan `accessToken`. | — |
| `POST` | `/auth/google` | Login atau daftar otomatis dengan akun Google. | — |
| `POST` | `/auth/forgot-password` | Membuat token reset (berlaku 15 menit). Email belum dikirim; token hanya muncul di response selain production. | — |
| `POST` | `/auth/reset-password` | Mengganti password memakai token reset. | — |
| `GET` | `/social/oauth/:platform/callback` | Dipanggil oleh platform setelah user memberi izin (halaman HTML). | — |
| `GET` | `/canva/oauth/callback` | Dipanggil oleh Canva setelah user memberi izin (halaman HTML). | — |

### B. Wajib Login (`user` dan `admin`, hanya data milik sendiri)

| Method | Endpoint | Keterangan | Catatan |
| :--- | :--- | :--- | :--- |
| `GET` | `/users/me` | Menampilkan profil user yang login. | — |
| `PATCH` | `/users/me` | Mengubah nama atau foto profil. | — |
| `DELETE` | `/users/me` | Menghapus akun beserta seluruh datanya secara permanen. | — |
| `GET` | `/brands` | Menampilkan semua brand milik user beserta akun sosial dan logo. | — |
| `GET` | `/brands/:id` | Menampilkan detail brand. | — |
| `POST` | `/brands` | Membuat brand baru. | — |
| `PATCH` | `/brands/:id` | Mengubah brand, termasuk logo lewat `logoAssetId`. | — |
| `DELETE` | `/brands/:id` | Menghapus brand (soft delete). | — |
| `GET` | `/social/oauth/providers` | Menampilkan platform yang bisa dihubungkan. | — |
| `GET` | `/social/oauth/:platform/connect` | Mengembalikan `url` izin platform. Query wajib: `brandId`. | — |
| `POST` | `/social/oauth/:platform/import-token` | Menghubungkan akun dengan token manual (untuk pengembangan). | — |
| `GET` | `/brands/:brandId/social-accounts` | Menampilkan akun sosial milik brand. | — |
| `DELETE` | `/social-accounts/:id` | Memutuskan akun sosial dan menghapus tokennya. | — |
| `GET` | `/canva/oauth/connect` | Mengembalikan `url` izin Canva. | — |
| `GET` | `/canva/oauth/status` | Mengecek apakah Canva sudah terhubung. | — |
| `DELETE` | `/canva/oauth/disconnect` | Memutuskan koneksi Canva. | — |
| `POST` | `/canva/assets/upload` | Mengunggah gambar referensi (`multipart/form-data`, field `file`, maks. 10 MB). | — |
| `GET` | `/canva/brand-kits` | Menampilkan brand kit di Canva user. | — |
| `GET` | `/canva/tools` | Menampilkan tool Canva yang tersedia. | — |
| `POST` | `/canva/execute` | Menjalankan satu tool Canva di akun user. | — |
| `GET` | `/canva-accounts` | Menampilkan data akun Canva yang tersimpan. | — |
| `POST` | `/canva-accounts` | Menyimpan data akun Canva. | — |
| `DELETE` | `/canva-accounts/:id` | Menghapus data akun Canva. | — |
| `POST` | `/generator` | Membuat desain Canva dari prompt. Perlu Canva terhubung. | Flag `ai_image_generation` |
| `GET` | `/generator/:jobId` | Mengecek status pembuatan desain. | — |
| `GET` | `/generator/:jobId/export/png` | Mengunduh desain sebagai PNG (binary). | — |
| `POST` | `/generator/:jobId/save-to-library` | Menyimpan desain ke Library brand. | — |
| `GET` | `/generator/history` | Menampilkan riwayat desain. Query: `page`, `limit`, `status`, `search`, `sort`. | — |
| `GET` | `/generator/history/:jobId` | Menampilkan detail satu desain. | — |
| `POST` | `/brands/:brandId/storage/upload-intent` | Meminta `uploadUrl` untuk mengunggah file langsung ke storage. | — |
| `POST` | `/brands/:brandId/media` | Mendaftarkan file yang sudah diunggah. | — |
| `GET` | `/brands/:brandId/media` | Menampilkan media. Query: `origin`, `type`, `folderId`. | — |
| `PATCH` | `/media/:id` | Memindahkan media ke folder lain (`null` = keluar dari folder). | — |
| `DELETE` | `/media/:id` | Menghapus media (soft delete). | — |
| `GET` | `/brands/:brandId/folders` | Menampilkan folder milik brand. | — |
| `POST` | `/brands/:brandId/folders` | Membuat folder. Nama harus unik per brand. | — |
| `PATCH` | `/folders/:id` | Mengubah nama folder. | — |
| `DELETE` | `/folders/:id` | Menghapus folder. Media di dalamnya tetap ada. | — |
| `POST` | `/brands/:brandId/ai-jobs/generate-image` | Membuat gambar dengan AI di latar belakang. Tidak memerlukan Canva. | Flag `ai_image_generation` |
| `POST` | `/brands/:brandId/ai-jobs/remove-background` | Menghapus background gambar di latar belakang. | Flag `remove_background` |
| `POST` | `/ai-jobs/:id/regenerate` | Membuat ulang gambar dengan pengaturan yang sama. | Flag `ai_image_generation` |
| `GET` | `/ai-jobs/:id` | Mengecek status job dan hasilnya. | — |
| `GET` | `/brands/:brandId/ai-jobs` | Menampilkan riwayat AI job. Query: `jobType`. | — |
| `POST` | `/brands/:brandId/captions/generate` | Membuat caption dari teks dengan AI dan menyimpannya. | Flag `ai_caption` |
| `GET` | `/brands/:brandId/captions` | Menampilkan caption milik brand. | — |
| `GET` | `/captions/:id` | Menampilkan detail caption. | — |
| `PATCH` | `/captions/:id` | Mengubah caption atau hashtag. | — |
| `DELETE` | `/captions/:id` | Menghapus caption. | — |
| `POST` | `/gemini/caption-from-image` | Membuat caption dari gambar (tidak disimpan). | Flag `ai_caption` |
| `POST` | `/gemini/optimize` | Mengubah prompt menjadi spesifikasi desain (tidak disimpan). | Flag `ai_image_generation` |
| `POST` | `/chat` | Mengirim pesan ke asisten. Bisa menyertakan gambar (`multipart/form-data`, field `image`, maks. 5 MB). | Flag `ai_chat` |
| `GET` | `/chat/conversations` | Menampilkan daftar percakapan. | — |
| `GET` | `/chat/conversations/:id/messages` | Menampilkan isi percakapan. | — |
| `DELETE` | `/chat/conversations/:id` | Menghapus percakapan. | — |
| `GET` | `/brands/:brandId/schedules` | Menampilkan jadwal. Query: `status`, `from`, `to`, `page`, `limit`. | — |
| `GET` | `/brands/:brandId/calendar` | Menampilkan jadwal per tanggal. Query: `month` (wajib, `YYYY-MM`), `timezone`. | — |
| `GET` | `/schedules/:id` | Menampilkan detail jadwal. | — |
| `POST` | `/brands/:brandId/schedules` | Membuat jadwal (`scheduledAt` diisi) atau draft (kosong). | Flag `threads_scheduling` untuk akun Threads |
| `PATCH` | `/schedules/:id` | Mengubah jadwal yang belum tayang. | Flag `threads_scheduling` untuk akun Threads |
| `POST` | `/schedules/:id/schedule` | Menjadwalkan draft. | Flag `threads_scheduling` untuk akun Threads |
| `POST` | `/schedules/:id/unschedule` | Mengembalikan jadwal menjadi draft. | — |
| `POST` | `/schedules/:id/publish-now` | Menerbitkan ke platform saat itu juga. | — |
| `DELETE` | `/schedules/:id` | Menghapus jadwal (soft delete). | — |
| `GET` | `/brands/:brandId/published-posts` | Menampilkan posting yang sudah tayang. Query: `platform`, `page`, `limit`. | — |
| `GET` | `/published-posts/:id` | Menampilkan detail posting dan riwayat statistiknya. | — |
| `GET` | `/brands/:brandId/dashboard/home` | Menampilkan ringkasan halaman utama. Query: `timezone`. | — |
| `GET` | `/brands/:brandId/insights/performance` | Menampilkan performa posting. Query: `days` (7, 14, 30, 60, 90), `platform`, `postType`. | — |
| `GET` | `/brands/:brandId/insights/overview` | Menampilkan reach, engagement, dan jam terbaik. Query: `range` (`7d`, `30d`, `90d`), `platform`, `timezone`. | — |
| `POST` | `/brands/:brandId/insights/sync` | Menarik statistik dan komentar terbaru dari platform (paling sering tiap 5 menit). | — |
| `GET` | `/brands/:brandId/comments` | Menampilkan komentar. Query: `filter` (`all`, `positive`, `questions`, `negative`, `neutral`), `publishedPostId` (satu postingan saja), `from`, `to`. | — |
| `POST` | `/comments/:id/replies` | Mengirim balasan ke platform asal dan menandai komentar selesai. | — |
| `POST` | `/comments/:id/resolve` | Menandai komentar selesai. | — |
| `POST` | `/comments/:id/reopen` | Membuka kembali komentar. | — |
| `POST` | `/comments/:id/analyze` | Menganalisis sentimen komentar dengan AI. | — |
| `GET` | `/notifications` | Menampilkan notifikasi. Query: `unreadOnly`, `page`, `limit`. | — |
| `POST` | `/notifications/:id/read` | Menandai satu notifikasi sudah dibaca. | — |
| `POST` | `/notifications/read-all` | Menandai semua notifikasi sudah dibaca. | — |
| `DELETE` | `/notifications/:id` | Menghapus notifikasi. | — |
| `GET` | `/activity-logs` | Menampilkan aktivitas user sendiri. Query: `entity`, `entityId`, `page`, `limit`. | — |

### C. Khusus `admin`

| Method | Endpoint | Keterangan | Catatan |
| :--- | :--- | :--- | :--- |
| `GET` | `/admin/dashboard` | Menampilkan jumlah seluruh data dan aktivitas terakhir. | — |
| `GET` | `/admin/analytics` | Menampilkan statistik posting, komentar, platform, dan brand teratas. | — |
| `GET` | `/admin/users` | Menampilkan semua user. | — |
| `GET` | `/admin/users/:id` | Menampilkan detail user beserta brand. | — |
| `POST` | `/admin/users` | Menambahkan admin baru. | — |
| `PATCH` | `/admin/users/:id` | Mengubah `status` atau `role` user. | — |
| `DELETE` | `/admin/users/:id` | Menghapus user (soft delete). | — |
| `GET` | `/admin/brands` | Menampilkan semua brand. | — |
| `GET` | `/admin/brands/:id` | Menampilkan detail brand. | — |
| `GET` | `/admin/social-accounts` | Menampilkan semua akun sosial. | — |
| `GET` | `/admin/posts` | Menampilkan semua jadwal dan posting. | — |
| `GET` | `/admin/posts/:id` | Menampilkan detail posting. | — |
| `GET` | `/admin/ai-jobs` | Menampilkan semua AI job. | — |
| `GET` | `/admin/comments` | Menampilkan semua komentar. | — |
| `GET` | `/admin/comments/:id` | Menampilkan detail komentar. | — |
| `PATCH` | `/admin/comments/:id/resolve` | Menandai komentar selesai atau belum. | — |
| `GET` | `/admin/activity-logs` | Menampilkan log aktivitas semua user. | — |
| `GET` | `/admin/feature-flags` | Menampilkan semua feature flag. | — |
| `GET` | `/admin/feature-flags/:id` | Menampilkan detail feature flag. | — |
| `POST` | `/admin/feature-flags` | Menambahkan feature flag baru. | — |
| `PATCH` | `/admin/feature-flags/:id` | Mengubah feature flag. | — |
| `DELETE` | `/admin/feature-flags/:id` | Menghapus feature flag (soft delete). | — |
| `POST` | `/admin/feature-flags/:id/kill` | Mematikan fitur seketika. | — |
| `GET` | `/admin/ai-models` | Menampilkan semua model AI. | — |
| `GET` | `/admin/ai-models/:id` | Menampilkan detail model AI. | — |
| `POST` | `/admin/ai-models` | Menambahkan model AI baru. | — |
| `PATCH` | `/admin/ai-models/:id` | Mengubah model AI. | — |
| `DELETE` | `/admin/ai-models/:id` | Menghapus model AI (soft delete). | — |
| `GET` | `/admin/platform-credentials` | Menampilkan semua credential platform. | — |
| `GET` | `/admin/platform-credentials/:id` | Menampilkan detail credential platform. | — |
| `POST` | `/admin/platform-credentials` | Menambahkan credential platform baru. | — |
| `PATCH` | `/admin/platform-credentials/:id` | Mengubah credential platform. | — |
| `DELETE` | `/admin/platform-credentials/:id` | Menghapus credential platform (soft delete). | — |
| `POST` | `/admin/platform-credentials/:id/rotate` | Mengganti referensi secret credential. | — |
| `GET` | `/admin/content-rules` | Menampilkan semua aturan konten. | — |
| `GET` | `/admin/content-rules/:id` | Menampilkan detail aturan konten. | — |
| `POST` | `/admin/content-rules` | Menambahkan aturan konten baru. | — |
| `PATCH` | `/admin/content-rules/:id` | Mengubah aturan konten. | — |
| `DELETE` | `/admin/content-rules/:id` | Menghapus aturan konten (soft delete). | — |
| `GET` | `/admin/alert-rules` | Menampilkan semua aturan alert. | — |
| `GET` | `/admin/alert-rules/:id` | Menampilkan detail aturan alert. | — |
| `POST` | `/admin/alert-rules` | Menambahkan aturan alert baru. | — |
| `PATCH` | `/admin/alert-rules/:id` | Mengubah aturan alert. | — |
| `DELETE` | `/admin/alert-rules/:id` | Menghapus aturan alert (soft delete). | — |
| `GET` | `/admin/system-settings` | Menampilkan semua setting. | — |
| `GET` | `/admin/system-settings/:key` | Menampilkan satu setting. | — |
| `PUT` | `/admin/system-settings` | Membuat atau mengubah setting. | — |
| `DELETE` | `/admin/system-settings/:key` | Menghapus setting (soft delete). | — |

### D. Internal (Header `x-cron-secret`)

| Method | Endpoint | Keterangan | Catatan |
| :--- | :--- | :--- | :--- |
| `POST` | `/internal/cron/tick-publish` | Menerbitkan jadwal yang sudah waktunya. | — |
| `POST` | `/internal/cron/tick-refresh-tokens` | Memperbarui token akun sosial. | — |

---

## 6. Batasan Saat Ini

- **Baru tersimpan, belum memengaruhi aplikasi:** AI Models, Platform Credentials, Content Rules, Alert Rules, dan System
  Settings (termasuk `maintenance_mode`).
- **Lupa password** belum mengirim email, jadi belum bisa diselesaikan user di production.

---

## 7. Menjalankan Seed & Menguji Akses

1. Isi data demo di database lokal:
   ```bash
   npm run seed
   ```

   | Role | Email | Password |
   | :--- | :--- | :--- |
   | `user` | `zahira@vibr.app` | `Password123` |
   | `admin` | `admin@vibr.app` | Lihat `ADMIN_PASSWORD` di [`src/database/seed.ts`](../src/database/seed.ts) |

   Ganti password admin sebelum server dibuka ke publik.
2. Contoh pengujian:
   - **Tanpa token:** `GET /health` → `200`, `GET /brands` → `401`.
   - **Role `user`:** `GET /brands` → `200`, `GET /admin/users` → `403`.
   - **Role `user` membuka brand orang lain:** `GET /brands/:id` → `404`.
   - **Role `admin`:** `GET /admin/users` → `200`.
   - **Flag `ai_caption` dimatikan:** `POST /brands/:brandId/captions/generate` → `403`.
