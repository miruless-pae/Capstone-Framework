# 9router di VPS

9router berjalan sebagai service `ninerouter` di `docker-compose.web.yml`. API
memanggilnya lewat jaringan Docker (`http://ninerouter:20128/v1`). Dari luar VPS
port-nya tidak bisa diakses.

Semua perintah dijalankan di VPS, di `~/Capstone-Framework`, kecuali disebut lain.

## 1. Isi rahasia (sekali saja)

Lakukan sebelum perintah `docker compose` lain; Compose menolak jalan kalau kosong.

```bash
install -m 600 .env ~/vibr.env.bak   # di luar repo supaya tidak ikut ter-commit
grep -q '^NINEROUTER_JWT_SECRET=.' .env || cat >> .env <<EOT

NINEROUTER_INITIAL_PASSWORD=$(openssl rand -hex 16)
NINEROUTER_JWT_SECRET=$(openssl rand -hex 32)
NINEROUTER_API_KEY_SECRET=$(openssl rand -hex 32)
EOT
docker compose config -q
```

Jangan ganti `NINEROUTER_API_KEY_SECRET` setelah API key dibuat; key lama bisa
tidak berlaku lagi.

## 2. Jalankan 9router

```bash
docker compose up -d ninerouter
docker compose logs --tail 30 ninerouter
```

## 3. Buka dashboard lewat SSH tunnel

Di **laptop** (biarkan terminalnya terbuka):

```bash
ssh -L 20128:127.0.0.1:20128 <user>@<ip-vps>
```

Buka http://localhost:20128 dan login. Password-nya dilihat di VPS dengan
`grep NINEROUTER_INITIAL_PASSWORD .env`. Lalu:

1. Hubungkan provider AI. Pilih model yang bisa membaca gambar.
2. Buat API key.
3. Catat ID model (`prefix/model`) atau nama combo.

## 4. Sambungkan API

Isi di `.env` (ganti barisnya kalau sudah ada):

```
NINEROUTER_API_KEY=<key dari dashboard>
NINEROUTER_MODEL=<ID model atau nama combo>
NINEROUTER_IMAGE_MODEL=<ID model gambar, untuk Buat Gambar dan Hapus BG>
```

```bash
docker compose up -d --build api
docker compose restart nginx
```

Daftar model gambar yang tersedia (jalankan setelah API menyala, lalu ulangi dua
perintah di atas kalau `NINEROUTER_IMAGE_MODEL` baru diisi):

```bash
docker compose exec api node -e '
const e = process.env;
fetch(e.NINEROUTER_BASE_URL + "/models/image", { headers: { authorization: "Bearer " + e.NINEROUTER_API_KEY } })
  .then((r) => r.json()).then((j) => console.log((j.data ?? []).map((m) => m.id).join("\n")))'
```

Pilih model Gemini, misalnya `gemini/gemini-2.5-flash-image`. Modelnya harus bisa
mengedit gambar, karena Hapus BG mengirim foto pengguna.

## 5. Periksa

```bash
# Tanpa key harus ditolak (401)
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:20128/v1/chat/completions \
  -H 'content-type: application/json' -d '{"model":"x","messages":[]}'

# Dari container API: harus "200" dan jawaban singkat
docker compose exec api node -e '
const e = process.env;
fetch(e.NINEROUTER_BASE_URL + "/chat/completions", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: "Bearer " + e.NINEROUTER_API_KEY },
  body: JSON.stringify({ model: e.NINEROUTER_MODEL, stream: false, messages: [{ role: "user", content: "Balas: ok" }] }),
}).then(async (r) => console.log(r.status, (await r.text()).slice(0, 500)))'
```

Jawabannya harus JSON berisi `choices`. Setelah itu, buat caption dari gambar di
aplikasi untuk memastikan modelnya bisa membaca gambar. Kalau gagal:
`docker compose logs --tail 50 api ninerouter`.

## Update dan backup

- Update: ganti tag image di `docker-compose.web.yml`, lalu `docker compose up -d ninerouter`.
- Data (akun provider, API key) ada di volume `ninerouter-data`.
  `docker compose down -v` menghapusnya, sama seperti database.
