# Deploy web publik + admin ke vibr.my.id

| Alamat | Tujuan |
|---|---|
| https://vibr.my.id | web publik (`website-capstone`) |
| https://vibr.my.id/api | vibr-api |
| https://admin.vibr.my.id | web admin (`adminweb-capstone`) |

Alamat lama `43.133.43.233.nip.io` tetap jalan seperti sebelumnya.

## 1. DNS
Tambahkan dua record A ke `43.133.43.233`: host `admin` dan host `www`.
Tunggu sampai keduanya menampilkan IP itu:

```bash
getent hosts admin.vibr.my.id www.vibr.my.id
```

## 2. Ambil kode (di VM)
```bash
cd ~/Capstone-Framework && git pull --ff-only
git clone https://github.com/miruless-pae/website-capstone.git ~/website-capstone
git clone https://github.com/miruless-pae/adminweb-capstone.git ~/adminweb-capstone
```

## 3. Sertifikat HTTPS
nginx berhenti sebentar selama proses ini. Hook ikut tersimpan untuk perpanjangan otomatis.

```bash
command -v certbot || sudo apt install -y certbot
sudo certbot certonly --standalone --cert-name vibr.my.id \
  --pre-hook "docker stop vibr-nginx" --post-hook "docker start vibr-nginx" \
  -d vibr.my.id -d www.vibr.my.id -d admin.vibr.my.id
```

## 4. Aktifkan dan jalankan
Jangan lanjut sebelum langkah 3 berhasil: nginx tidak bisa start tanpa sertifikat.

```bash
cd ~/Capstone-Framework
grep -q '^COMPOSE_FILE=' .env || printf '\nCOMPOSE_FILE=docker-compose.yml:docker-compose.web.yml\n' >> .env
docker compose config -q
docker compose build web
docker compose build admin
docker compose up -d --no-deps web admin nginx
```

## 5. Cek
```bash
docker compose exec nginx nginx -t
curl -I https://vibr.my.id
curl https://vibr.my.id/api/health
curl -I https://admin.vibr.my.id/dashboard   # harus redirect ke /login
curl https://admin.vibr.my.id/api/backend/health
```

## Update berikutnya
```bash
cd ~/website-capstone && git pull --ff-only
cd ~/adminweb-capstone && git pull --ff-only
cd ~/Capstone-Framework && docker compose build web && docker compose build admin
docker compose up -d --no-deps web admin
```

## Kembali ke kondisi semula
Hapus baris `COMPOSE_FILE` dari `.env`, lalu:

```bash
docker stop vibr-web vibr-admin
docker compose up -d --no-deps nginx
```
