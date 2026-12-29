# vibr-ai-agent (chatbot) di VPS

Alur: aplikasi → `vibr-api` (`/api/chat`, cek login) → `ai-agent` → 9router.
Agent dan database-nya (`ai-agent-db`, pgvector) hanya bisa dicapai dari jaringan
Docker. Data utama di `vibr-db` tidak disentuh.

Syarat: 9router sudah jalan ([DEPLOY-9ROUTER.md](DEPLOY-9ROUTER.md)).

## 1. Cek kapasitas

```bash
free -h
df -h /
```

Agent memuat model embedding di memori. Sediakan sekitar 1,5 GB memori kosong
(kolom `available`) dan 6 GB disk. Kalau kurang, tambah RAM/swap dulu.

## 2. Ambil kode agent

```bash
cd ~
git clone https://github.com/miruless-pae/agent-ai-mobile.git vibr-ai-agent
```

Foldernya harus sejajar dengan `~/Capstone-Framework`.

## 3. Isi rahasia (sekali saja)

Lakukan sebelum perintah `docker compose` lain; Compose menolak jalan kalau kosong.

```bash
cd ~/Capstone-Framework
grep -q '^AI_AGENT_DB_PASSWORD=.' .env || cat >> .env <<EOT

AI_AGENT_DB_PASSWORD=$(openssl rand -hex 24)
VIBR_AI_INTERNAL_API_KEY=$(openssl rand -hex 32)
EOT
docker compose config -q
```

`AI_AGENT_DB_PASSWORD` hanya dibaca saat database pertama kali dibuat.

## 4. Jalankan agent dan isi knowledge base

Build pertama mengunduh PyTorch dan model embedding, jadi bisa lama.

```bash
docker compose build ai-agent
docker compose up -d ai-agent
docker compose exec ai-agent python -m scripts.ingest_knowledge
```

Baris terakhir harus menampilkan `Knowledge indexing completed.`

## 5. Perbarui API

```bash
docker compose build api && docker compose up -d --no-deps api && docker compose restart nginx
```

## 6. Periksa

```bash
docker compose exec api node -e '
const e = process.env;
fetch(e.VIBR_AI_BASE_URL + "/api/v1/chat/", {
  method: "POST",
  headers: { "content-type": "application/json", "X-Internal-API-Key": e.VIBR_AI_INTERNAL_API_KEY, "X-User-ID": "tes-deploy" },
  body: JSON.stringify({ message: "Apa itu Vibr?" }),
}).then(async (r) => console.log(r.status, await r.text()))'
```

Harus `200` dengan jawaban tentang Vibr. Kalau gagal:
`docker compose logs --tail 50 ai-agent ninerouter`.

## Memperbarui agent atau knowledge base

```bash
cd ~/vibr-ai-agent && git pull
cd ~/Capstone-Framework
for f in ../vibr-ai-agent/migrations/*.sql; do
  docker compose exec -T ai-agent-db psql -v ON_ERROR_STOP=1 -U postgres -d vibr_ai < "$f"
done
docker compose build ai-agent && docker compose up -d ai-agent
docker compose exec ai-agent python -m scripts.ingest_knowledge
```

Migrasi aman dijalankan berulang dan harus selesai sebelum agent versi baru jalan.
Perbarui agent dulu, baru `api`.
Dokumen yang dihapus dari `knowledge_base/` tidak ikut terhapus dari database.
Perubahan `schema.sql` harus disertai file di `migrations/` untuk database yang sudah ada.
