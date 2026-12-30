# VIBR Admin Panel — Struktur & Spesifikasi Desain

> Dokumen ini menjelaskan seluruh halaman admin panel VIBR beserta komponen, data, dan logika yang diambil langsung dari struktur backend (NestJS + TypeORM).

---

## 🔐 Scope Admin

**Monitoring** (read-only dari data user-facing): Dashboard, Users, Brands, Posts, Social Accounts, AI Jobs, Comments, Analytics, Activity Logs.

**Settings / Platform CRUD** (dikelola admin, bukan user): AI Models, Platform API Keys, Content Policy, Alert Rules, Feature Flags, System Settings.

Admin TIDAK membuat Brand/Post/SocialAccount — itu domain user. Admin hanya memantau + moderation (suspend/delete/retry) + konfigurasi platform.

Auth: user dengan `role = 'admin'` (kolom baru di tabel `users`). Endpoint di-protect `AdminGuard` + prefix `/admin/…`. Seeder bikin admin pertama: `admin@vibr.app` / `AdminPass123`.

## 🗂️ Navigasi Sidebar (versi akhir)

```
(tanpa header)
└── Dashboard

MONITORING
├── Users
├── Brands
├── Posts
├── Social Accounts
├── AI Jobs
├── Comments Moderation
├── Analytics
└── Activity Logs

SETTINGS
├── AI Models
├── Platform APIs
├── Content Policy
├── Notifications (Alert Rules)
└── System
```

---

## 1. Dashboard

**Endpoint backend:** `GET /brands/:brandId/dashboard/home`
**Service:** `DashboardService.home()`

### Stat Cards (4 kartu)

| Kartu | Sumber Data | Logika |
|---|---|---|
| **Total Users** | `users` table | `COUNT(*)` where `status = 'active'` |
| **Active Brands** | `brands` table | `COUNT(*)` where `deleted_at IS NULL` |
| **Posts Published** | `post_schedules` | `COUNT(*)` where `status = 'published'` dalam 7 hari terakhir |
| **AI Jobs Today** | `ai_jobs` | `COUNT(*)` where `created_at >= today` |

Tiap kartu menampilkan: **nilai**, **persentase perubahan** vs bulan lalu, **ikon warna** sesuai kategori.

### Tabel "Recent Users"

| Kolom | Field Entity | Keterangan |
|---|---|---|
| Avatar + Nama | `user.name`, `user.avatarUrl` | Avatar bulat + nama |
| Email | `user.email` | — |
| Status | `user.status` | Badge: `active` (hijau) / `suspended` (merah) |
| Last Login | `user.lastLogin` | Format relatif ("2 hours ago") |

### Panel "Platform Overview"

| Item | Sumber | Logika |
|---|---|---|
| Instagram | `social_accounts` | `COUNT(*)` where `platform = 'instagram'` AND `status = 'connected'` |
| Facebook | `social_accounts` | `COUNT(*)` where `platform = 'facebook'` AND `status = 'connected'` |
| Threads | `social_accounts` | `COUNT(*)` where `platform = 'threads'` AND `status = 'connected'` |

### Quick Stats

- **Posts Today** → `post_schedules` where `published_at >= today`
- **Failed Posts** → `post_schedules` where `status = 'failed'`
- **Pending AI Jobs** → `ai_jobs` where `status IN ('pending', 'processing')`

---

## 2. User Management

**Entity:** `User` (`src/users/entities/user.entity.ts`)
**Enum:** `UserStatus` → `active` | `suspended`

### Layout

```
┌─────────────────────────────────────────────────┐
│ [Search input]  [Filter: Status ▼]  [+ Add User]│
├─────────────────────────────────────────────────┤
│ USER          EMAIL          STATUS   PROVIDER   │
│               AUTH           BADGE    LAST LOGIN  │
│─────────────────────────────────────────────────│
│ Avatar+Nama   email@...      🟢Active  local     │
│ Avatar+Nama   email@...      🔴Suspended google  │
│ ...                                              │
├─────────────────────────────────────────────────┤
│ ← 1 2 3 ... →  Showing 1-10 of 1,247            │
└─────────────────────────────────────────────────┘
```

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| User | `name`, `avatarUrl` | Avatar + nama |
| Email | `email` | Unique |
| Status | `status` | Badge warna: `active`=hijau, `suspended`=merah |
| Auth Provider | `authProvider` | `local` atau `google` |
| Last Login | `lastLogin` | Timestamp relatif, null = "Never" |
| Actions | — | Tombol: **Suspend/Activate**, **View Detail**, **Delete** |

### Filter & Search

- **Search:** by `name` atau `email` (ILIKE)
- **Filter Status:** All / Active / Suspended
- **Sort:** Name (A-Z), Last Login (newest), Created (newest)

### Aksi Admin

| Aksi | Logika Backend |
|---|---|
| Suspend User | `UPDATE users SET status = 'suspended' WHERE id = ?` |
| Activate User | `UPDATE users SET status = 'active' WHERE id = ?` |
| Delete User | Soft delete (`deleted_at = NOW()`) — cascade ke brands |
| Reset Password | Generate token → `resetTokenHash`, `resetTokenExpiresAt` |

### Detail User (Side Panel / Modal)

```
┌── User Detail ──────────────────────┐
│ [Avatar besar]                      │
│ Nama: Amirul Madjid                 │
│ Email: amirul@email.com             │
│ Provider: Google (google_id: xxx)   │
│ Status: 🟢 Active                   │
│ Joined: 15 Oct 2026                 │
│ Last Login: 2 hours ago             │
│                                     │
│ ── Brands (3) ──────────────────    │
│ • Brand A — 2 social accounts       │
│ • Brand B — 1 social account        │
│ • Brand C — 0 social accounts       │
│                                     │
│ ── Recent Activity ─────────────    │
│ • Created post "..." — 2h ago       │
│ • Connected Instagram — 1d ago      │
│                                     │
│ [Suspend]  [Reset Password]         │
└─────────────────────────────────────┘
```

---

## 3. Brand Management

**Entity:** `Brand` (`src/brands/entities/brand.entity.ts`)

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Brand | `name`, `logoAsset.url` | Logo + nama |
| Owner | `user.name`, `user.email` | Relasi `ManyToOne → User` |
| Industry | `industry` | Nullable |
| Tone of Voice | `toneOfVoice` | Teks pendek ("santai, ramah") |
| Colors | `primaryColor`, `secondaryColor` | Dot warna hex |
| Social Accounts | `socialAccounts.length` | Count per platform |
| Posts | `schedules.length` | Total post schedules |
| Created | `createdAt` | Timestamp |

### Filter

- **Search:** by brand `name` atau owner `name`
- **Filter Industry:** dropdown unique industries
- **Filter:** Has social accounts / No social accounts

### Detail Brand

```
┌── Brand Detail ─────────────────────┐
│ [Logo]  Brand Name                  │
│ Owner: Amirul Madjid                │
│ Industry: Technology                │
│ Tone: "santai, ramah, sedikit humor"│
│ Colors: 🔵 #4F46E5  🟡 #F59E0B    │
│                                     │
│ ── Social Accounts (3) ──────────   │
│ 📸 Instagram @vibr.studio Connected │
│ 📘 Facebook @vibr        Connected  │
│ 🧵 Threads @vibr         Expired    │
│                                     │
│ ── Stats ────────────────────────   │
│ Media Assets: 142 files (2.3 GB)    │
│ Captions Generated: 56              │
│ Posts Scheduled: 24                 │
│ Posts Published: 89                 │
│ AI Jobs: 34                         │
│                                     │
│ ── Folders ──────────────────────   │
│ 📁 Campaign Q4 (23 files)          │
│ 📁 Product Photos (45 files)       │
└─────────────────────────────────────┘
```

---

## 4. Post Management

**Entity:** `PostSchedule` (`src/post-schedules/entities/post-schedule.entity.ts`)
**Entity:** `PublishedPost` (`src/published-posts/entities/published-post.entity.ts`)
**Enum:** `PostScheduleStatus` → `draft` | `scheduled` | `publishing` | `published` | `failed`
**Enum:** `PostType` → `post` | `story` | `reel`

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Title | `title` | Judul post |
| Brand | `brand.name` | Relasi |
| Platform | `socialAccount.platform` | Icon: IG/FB/Threads |
| Account | `socialAccount.accountName` | "@vibr.studio" |
| Type | `postType` | Badge: post/story/reel |
| Status | `status` | Badge warna per status |
| Scheduled At | `scheduledAt` | Null = belum dijadwalkan |
| Published At | `publishedAt` | Null = belum publish |
| Media | `media.length` | "3 images", "1 video" |

### Status Badge Colors

| Status | Warna | Keterangan |
|---|---|---|
| `draft` | ⚪ Gray | Masih draf |
| `scheduled` | 🔵 Blue | Dijadwalkan, belum tayang |
| `publishing` | 🟡 Yellow | Sedang proses publish |
| `published` | 🟢 Green | Sudah tayang |
| `failed` | 🔴 Red | Gagal publish |

### Filter

- **Status tabs:** All / Draft / Scheduled / Publishing / Published / Failed
- **Platform:** All / Instagram / Facebook / Threads
- **Post Type:** All / Post / Story / Reel
- **Date range:** scheduledAt between start..end
- **Brand:** dropdown

### Detail Post

```
┌── Post Detail ──────────────────────┐
│ Title: "New Collection Launch"      │
│ Brand: VIBR Studio                  │
│ Platform: 📸 Instagram @vibr.studio│
│ Type: Reel                          │
│ Status: 🟢 Published               │
│                                     │
│ ── Media (3) ───────────────────    │
│ [thumb1] [thumb2] [thumb3]          │
│ Carousel — 3 images                 │
│                                     │
│ ── Caption ─────────────────────    │
│ "Check out our latest..."           │
│ #FreshIdeas #Design                 │
│ (AI generated, model: gpt-4)       │
│                                     │
│ ── Timeline ────────────────────    │
│ Created: 1 Dec 2026 10:00          │
│ Scheduled: 2 Dec 2026 09:00        │
│ Published: 2 Dec 2026 09:01        │
│                                     │
│ ── Published Post ──────────────    │
│ Platform Post ID: 17842...          │
│ URL: instagram.com/p/xxx            │
│                                     │
│ ── Analytics ───────────────────    │
│ Impressions: 12,450                 │
│ Reach: 8,230                        │
│ Engagement: 1,045 (8.35%)          │
│ Likes: 892 | Comments: 56          │
│ Shares: 34 | Saves: 63             │
└─────────────────────────────────────┘
```

---

## 5. Social Accounts

**Entity:** `SocialAccount` (`src/social-accounts/entities/social-account.entity.ts`)
**Enum:** `Platform` → `facebook` | `instagram` | `threads`
**Enum:** `SocialAccountStatus` → `connected` | `expired` | `disconnected`

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Platform | `platform` | Icon + nama |
| Account Name | `accountName` | "@vibr.studio" |
| Account ID | `accountId` | ID di platform asal |
| Brand | `brand.name` | Relasi |
| Owner | `brand.user.name` | Via brand → user |
| Status | `status` | Badge warna |
| Token Status | via `oauth_tokens` | Valid / Expired / Missing |
| Connected Since | `createdAt` | — |

### Status Badge Colors

| Status | Warna |
|---|---|
| `connected` | 🟢 Green |
| `expired` | 🟡 Yellow — token perlu refresh |
| `disconnected` | 🔴 Red |

### Filter

- **Platform:** All / Instagram / Facebook / Threads
- **Status:** All / Connected / Expired / Disconnected

---

## 6. Media Library

**Entity:** `MediaAsset` (`src/media/entities/media-asset.entity.ts`)
**Entity:** `Folder` (`src/media/entities/folder.entity.ts`)
**Enum:** `MediaType` → `image` | `video`
**Enum:** `MediaOrigin` → `gallery` | `image_ai` | `canva` | `background_removal`

### Layout: Grid/List Toggle

```
┌─────────────────────────────────────────────────┐
│ [Search]  [Type: All ▼]  [Origin: All ▼]  🔲 📋│
├─────────────────────────────────────────────────┤
│ Grid View:                                      │
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐           │
│ │ img  │ │ img  │ │ vid  │ │ img  │           │
│ │      │ │      │ │  ▶   │ │      │           │
│ ├──────┤ ├──────┤ ├──────┤ ├──────┤           │
│ │name  │ │name  │ │name  │ │name  │           │
│ │1.2MB │ │800KB │ │15MB  │ │2.1MB │           │
│ │🤖 AI │ │📷 Gal│ │📷 Gal│ │🎨 Can│           │
│ └──────┘ └──────┘ └──────┘ └──────┘           │
├─────────────────────────────────────────────────┤
│ Total: 1,247 files • 4.8 GB storage used       │
└─────────────────────────────────────────────────┘
```

### Kolom Tabel (List View)

| Kolom | Field | Keterangan |
|---|---|---|
| Thumbnail | `url`, `thumbnailUrl` | Preview kecil |
| Filename | `filename` | — |
| Type | `type` | Badge: image / video |
| Origin | `origin` | Icon: gallery/AI/canva/bg_removal |
| Brand | `brand.name` | Relasi |
| Folder | `folder.name` | Nullable |
| Size | `size` | Format: "1.2 MB" |
| Dimensions | `width` × `height` | "1080×1350" |
| Duration | `duration` | Hanya video, dalam detik |
| Created | `createdAt` | — |

### Origin Badge

| Origin | Label | Icon |
|---|---|---|
| `gallery` | Gallery | 📷 |
| `image_ai` | AI Generated | 🤖 |
| `canva` | Canva | 🎨 |
| `background_removal` | BG Removed | ✂️ |

### Storage Summary Card

```
Total Files: 1,247
Total Storage: 4.8 GB
├── Images: 1,102 (3.2 GB)
└── Videos: 145 (1.6 GB)

By Origin:
├── Gallery: 856 files
├── AI Generated: 234 files
├── Canva: 102 files
└── BG Removal: 55 files
```

---

## 7. AI Jobs Monitor

**Entity:** `AiJob` (`src/ai-jobs/entities/ai-job.entity.ts`)
**Enum:** `AiJobType` → `generate_image` | `regenerate_image` | `remove_background` | `caption` | `sentiment`
**Enum:** `AiJobStatus` → `pending` | `processing` | `completed` | `failed`
**Enum:** `AiModel` → `flux-schnell` | `sdxl` | `pollinations`
**Enum:** `AiStyle` → `realistic` | `illustration` | `minimal` | `vibrant`
**Enum:** `AspectRatio` → `1:1` | `4:5` | `9:16`

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Job ID | `id` | UUID, truncated |
| Type | `jobType` | Badge warna per type |
| Brand | `brand.name` | Relasi |
| Model | `model` | "flux-schnell", "sdxl", etc. |
| Status | `status` | Badge warna + spinner jika processing |
| Input | `inputJson` | Ringkasan: prompt, style, ratio |
| Output | `outputJson` | Link ke media asset / error message |
| Created | `createdAt` | Timestamp |
| Duration | `updatedAt - createdAt` | Hitung selisih |

### Job Type Badges

| Type | Warna | Label |
|---|---|---|
| `generate_image` | 🟣 Purple | Generate Image |
| `regenerate_image` | 🔵 Blue | Regenerate |
| `remove_background` | 🟠 Orange | Remove BG |
| `caption` | 🟢 Green | Caption |
| `sentiment` | 🔵 Cyan | Sentiment |

### Status Badges

| Status | Warna | Keterangan |
|---|---|---|
| `pending` | ⚪ Gray | Menunggu |
| `processing` | 🟡 Yellow + spinner | Sedang proses |
| `completed` | 🟢 Green | Selesai |
| `failed` | 🔴 Red | Gagal — tampilkan error |

### Filter

- **Status tabs:** All / Pending / Processing / Completed / Failed
- **Job Type:** dropdown multi-select
- **Brand:** dropdown
- **Date range:** createdAt

### Stats Cards (atas halaman)

| Kartu | Logika |
|---|---|
| Total Jobs Today | `COUNT(*)` where `created_at >= today` |
| Processing Now | `COUNT(*)` where `status = 'processing'` |
| Success Rate | `completed / (completed + failed) * 100` |
| Avg Duration | `AVG(updated_at - created_at)` where completed |

---

## 8. Comments Moderation

**Entity:** `Comment` (`src/comments/entities/comment.entity.ts`)
**Entity:** `CommentLabel` (`src/comments/entities/comment-label.entity.ts`)
**Entity:** `CommentReply` (`src/comments/entities/comment-reply.entity.ts`)
**Enum:** `CommentLabelType` → `positive` | `negative` | `question` | `neutral`

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Author | `authorName` | Nama komentator dari platform |
| Message | `message` | Isi komentar |
| Sentiment | `label.label` | Badge: positive/negative/question |
| Post | `publishedPost.schedule.title` | Judul post asal |
| Platform | via `schedule.socialAccount.platform` | Icon |
| Commented At | `commentedAt` | Timestamp |
| Resolved | `resolved` | Checkbox ✅ / ❌ |
| Replies | `replies.length` | Count balasan |

### Sentiment Badges

| Label | Warna | Icon |
|---|---|---|
| `positive` | 🟢 Green | 😊 |
| `negative` | 🔴 Red | 😠 |
| `question` | 🔵 Blue | ❓ |

### Filter

- **Sentiment tabs:** All / Positive / Negative / Question
- **Resolved:** All / Unresolved / Resolved
- **Platform:** All / Instagram / Facebook / Threads
- **Brand:** dropdown

### Logika "Need Reply" (dari Dashboard)

```sql
-- Komentar yang perlu dibalas:
SELECT COUNT(*) FROM comments c
JOIN comment_labels cl ON cl.comment_id = c.id
WHERE c.resolved = false
AND cl.label IN ('negative', 'question')
```

### Detail Komentar (Expandable Row / Side Panel)

```
┌── Comment Detail ───────────────────┐
│ 😠 Negative                         │
│ Author: @user123                    │
│ "Produknya kok lama banget ya..."   │
│ On: "New Collection Launch"         │
│ Platform: Instagram                 │
│ Date: 2 Dec 2026, 14:30            │
│                                     │
│ ── Replies (2) ─────────────────    │
│ @vibr.studio: "Mohon maaf..."       │
│ @user123: "Ok terima kasih"         │
│                                     │
│ [Mark Resolved] [View Post]         │
└─────────────────────────────────────┘
```

---

## 9. Analytics Overview

**Entity:** `AnalyticsSnapshot` (`src/insights/entities/analytics-snapshot.entity.ts`)

### Stat Cards

| Kartu | Field | Logika |
|---|---|---|
| Total Impressions | `impressions` | SUM dari snapshot terbaru per post |
| Total Reach | `reach` | SUM dari snapshot terbaru per post |
| Engagement Rate | `engagementRate` | AVG dari snapshot terbaru |
| Avg Reach/Post | `avgReachPerPost` | AVG dari snapshot terbaru |

> ⚠️ Angka di `analytics_snapshots` bersifat **kumulatif** per `snapshot_date`. Untuk "total saat ini", gunakan snapshot **terbaru** per post — **jangan dijumlahkan antar tanggal**.

### Charts

1. **Engagement Over Time** — Line chart: engagement rate per hari (30 hari terakhir)
2. **Reach vs Impressions** — Bar chart perbandingan per minggu
3. **Interaction Breakdown** — Donut chart: likes / comments / shares / saves
4. **Top Posts** — Tabel post dengan engagement tertinggi

### Filter

- **Date range:** snapshot_date between start..end
- **Brand:** dropdown
- **Platform:** via published_post → schedule → social_account

### Tabel "Top Performing Posts"

| Kolom | Field |
|---|---|
| Post Title | `schedule.title` |
| Platform | `schedule.socialAccount.platform` |
| Impressions | `impressions` |
| Reach | `reach` |
| Engagement | `engagement` |
| Eng. Rate | `engagementRate` |
| Likes | `likes` |
| Comments | `comments` |
| Shares | `shares` |
| Saves | `saves` |

---

## 10. Activity Logs

**Entity:** `ActivityLog` (`src/activity-logs/entities/activity-log.entity.ts`)

> Tabel ini **append-only** — tidak ada `updated_at` atau `deleted_at`.

### Kolom Tabel

| Kolom | Field | Keterangan |
|---|---|---|
| Timestamp | `createdAt` | Format: "2 Dec 2026, 14:30:45" |
| User | `user.name`, `user.email` | Nullable (system actions) |
| Action | `action` | Badge: create/update/delete/publish/connect |
| Entity | `entity` | Nama tabel: "post_schedules", "brands", dll. |
| Entity ID | `entityId` | UUID, link ke detail |
| Metadata | `metadata` | JSON expandable |

### Action Badges

| Action | Warna | Icon |
|---|---|---|
| `create` | 🟢 Green | ➕ |
| `update` | 🔵 Blue | ✏️ |
| `delete` | 🔴 Red | 🗑️ |
| `publish` | 🟣 Purple | 📤 |
| `connect` | 🟡 Yellow | 🔗 |

### Filter

- **Action:** multi-select checkboxes
- **Entity:** dropdown (post_schedules, brands, users, social_accounts, dll.)
- **User:** dropdown / search
- **Date range:** createdAt

### Metadata Expandable

```json
{
  "field": "status",
  "oldValue": "draft",
  "newValue": "scheduled",
  "scheduledAt": "2026-12-02T09:00:00Z"
}
```

---

## 🎨 Design System Tokens

### Warna

| Token | Hex | Penggunaan |
|---|---|---|
| `primary/500` | `#4F46E5` | Tombol utama, link, sidebar aktif |
| `primary/600` | `#4338CA` | Hover state |
| `primary/50` | `#EEF2FF` | Background highlight |
| `primary/100` | `#E0E7FF` | Selected state background |
| `neutral/white` | `#FFFFFF` | Card background |
| `neutral/gray-50` | `#F9FAFB` | Page background |
| `neutral/gray-100` | `#F3F4F6` | Table header, divider |
| `neutral/gray-200` | `#E5E7EB` | Border, stroke |
| `neutral/gray-400` | `#9CA3AF` | Placeholder text |
| `neutral/gray-500` | `#6B7280` | Secondary text |
| `neutral/gray-700` | `#374151` | Body text |
| `neutral/gray-900` | `#111827` | Heading, sidebar background |
| `semantic/success` | `#22C55E` | Active, published, positive |
| `semantic/warning` | `#F59E0B` | Expired, publishing, processing |
| `semantic/error` | `#EF4444` | Suspended, failed, negative |
| `semantic/info` | `#3B82F6` | Scheduled, info, question |

### Typography

| Style | Font | Size | Weight |
|---|---|---|---|
| Heading 1 | Inter | 24px | Bold (700) |
| Heading 2 | Inter | 20px | Bold (700) |
| Heading 3 | Inter | 16px | Semi Bold (600) |
| Body | Inter | 14px | Regular (400) |
| Body Medium | Inter | 14px | Medium (500) |
| Caption | Inter | 13px | Regular (400) |
| Small | Inter | 12px | Medium (500) |
| Label | Inter | 11px | Semi Bold (600), UPPERCASE, tracking +0.5px |

### Spacing

| Token | Value |
|---|---|
| `spacing/4` | 4px |
| `spacing/8` | 8px |
| `spacing/12` | 12px |
| `spacing/16` | 16px |
| `spacing/20` | 20px |
| `spacing/24` | 24px |
| `spacing/32` | 32px |
| `spacing/40` | 40px |
| `spacing/48` | 48px |

### Radius

| Token | Value | Penggunaan |
|---|---|---|
| `radius/sm` | 4px | Input, small elements |
| `radius/md` | 8px | Cards, buttons |
| `radius/lg` | 12px | Main cards, panels |
| `radius/xl` | 16px | Modal, large panels |
| `radius/full` | 9999px | Badge, avatar |

### Shadow

| Style | Value | Penggunaan |
|---|---|---|
| Card Shadow | `0 1px 3px rgba(0,0,0,0.05)` | Cards, panels |
| Dropdown Shadow | `0 4px 12px rgba(0,0,0,0.1)` | Dropdowns, popups |
| Modal Shadow | `0 8px 24px rgba(0,0,0,0.15)` | Modal overlay |

---

## 📐 Layout Spesifikasi

| Elemen | Ukuran |
|---|---|
| **Full page** | 1440 × 900 (desktop) |
| **Sidebar** | 260px fixed width |
| **Content area** | Fluid (1180px = 1440 - 260) |
| **Content padding** | 32px horizontal, 24px vertical |
| **Card gap** | 20px |
| **Table row height** | ~48px (12px padding atas bawah) |
| **Stat card** | Fluid width, 4 kolom equal |

---

## 🔗 Relasi Entity untuk Admin

```
User (1) ──→ (N) Brand
Brand (1) ──→ (N) SocialAccount
Brand (1) ──→ (N) PostSchedule
Brand (1) ──→ (N) MediaAsset
Brand (1) ──→ (N) AiJob
Brand (1) ──→ (N) GeneratedCaption
Brand (1) ──→ (N) Folder

PostSchedule (1) ──→ (0..1) PublishedPost
PostSchedule (N) ←──→ (1) SocialAccount
PostSchedule (N) ←──→ (0..1) GeneratedCaption
PostSchedule (1) ──→ (N) PostScheduleMedia ──→ MediaAsset

PublishedPost (1) ──→ (N) AnalyticsSnapshot
PublishedPost (1) ──→ (N) Comment
Comment (1) ──→ (0..1) CommentLabel
Comment (1) ──→ (N) CommentReply

User (1) ──→ (N) Notification
User (1) ──→ (N) ActivityLog
User (1) ──→ (N) CanvaAccount
```

---

## 🧱 Backend admin (sudah ter-implement)

6 module baru di `src/admin/*`, semua di-protect `@UseGuards(AdminGuard)`, prefix route `/admin/…`.

| Module | Folder | Base route | Tabel |
|---|---|---|---|
| AI Models | `src/admin/ai-models` | `/admin/ai-models` | `ai_models` |
| Platform Credentials | `src/admin/platform-credentials` | `/admin/platform-credentials` | `platform_credentials` |
| Content Rules | `src/admin/content-rules` | `/admin/content-rules` | `content_rules` |
| Alert Rules | `src/admin/alert-rules` | `/admin/alert-rules` | `alert_rules` |
| Feature Flags | `src/admin/feature-flags` | `/admin/feature-flags` | `feature_flags` |
| System Settings | `src/admin/system-settings` | `/admin/system-settings` | `system_settings` |

**Foundation:**
- `UserRole` enum di `src/common/enums.ts`
- Kolom `role` di `User` entity (default `USER`)
- JWT payload bawa `role`; `AuthUser` interface juga punya `role`
- `AdminGuard` di `src/common/guards/admin.guard.ts`

**Endpoints khusus (di luar CRUD standard):**
- `POST /admin/platform-credentials/:id/rotate` — rotate secret
- `POST /admin/feature-flags/:id/kill` — kill switch (paksa state=off)
- `PUT /admin/system-settings` — upsert by key

Detail body + response di `docs/API.md` bagian 18.

---

## 🚀 Setup & Run

**Development** (TypeORM `synchronize: true` bikin tabel otomatis):
```bash
npm run db:up
npm run build
npm run seed
npm run start:dev
```

**Production** (migration manual):
```bash
npm run build
npm run migrate:admin    # jalankan src/database/migrations/001_admin_layer.sql
npm run seed             # idempoten — admin pertama dibuat jika belum ada
npm run start:prod
```

**Seed data admin:**
- 1 admin user (`admin@vibr.app` / `AdminPass123` — ganti segera)
- 4 AI models (sdxl, flux-schnell, gpt-4, claude-haiku)
- 3 platform credentials (IG prod, FB prod, Threads sandbox)
- 2 content rules (profanity, phone leak)
- 2 alert rules (ai_job.failed, token.expiring)
- 3 feature flags (ai_video_generation partial 10%, threads_scheduling on, canva_import_v2 partial 20%)
- 3 system settings (maintenance_mode, backup.schedule, storage.quota_gb)

---

## ✅ Checklist Implementasi

**Backend admin layer**
- [x] `UserRole` enum + kolom `role` di `users`
- [x] `AdminGuard` + role di JWT payload
- [x] 6 admin modules (ai-models, platform-credentials, content-rules, alert-rules, feature-flags, system-settings)
- [x] Seeder admin pertama + sample data
- [x] Migration SQL idempoten untuk production
- [x] Endpoint docs di `docs/API.md` bagian 18

**Admin dashboard UI (Figma)**
- [x] Sidebar navigation dengan active state (Dashboard / MONITORING / SETTINGS)
- [x] Dashboard: stat cards + recent users table + platform overview
- [x] User Management: table + detail panel + suspend/activate
- [x] Brand Management: table + detail panel + social accounts nested
- [x] Post Management: table + status tabs + detail dengan timeline
- [x] Social Accounts: monitoring table + status badges
- [x] AI Jobs: monitoring table + stats + filter by type/status
- [x] Comments Moderation: sentiment inbox + resolve workflow
- [x] Analytics: stat cards + charts + top posts table
- [x] Activity Logs: audit trail table
- [x] Settings pages: AI Models, Platform APIs, Content Policy, Notifications, System
- [x] 14 modal drawers (CRUD admin + moderation)
- [x] Figma prototyping: sidebar nav + action buttons + modal close
- [ ] Responsive: sidebar collapsible untuk tablet
- [ ] Dark mode support (opsional)

**Frontend web admin (belum)**
- [ ] Project web admin (Next.js / React) terhubung ke `/admin/*` endpoints
- [ ] Guard client-side yang baca `role` dari JWT
- [ ] Form validation sesuai DTO backend
