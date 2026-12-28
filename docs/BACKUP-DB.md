# Backup database

`scripts/backup-db.sh` menyimpan 7 backup terbaru di `~/vibr-backups` pada VM.
Isinya data pengguna: jangan dimasukkan ke GitHub atau bucket publik.

## Pasang (sekali saja, di VM)
```bash
cd ~/Capstone-Framework && git pull --ff-only && bash scripts/backup-db.sh
```
Kalau muncul `BERHASIL`, jadwalkan setiap hari pukul 03:00 menurut jam VM (cek dengan `timedatectl`):

```bash
( crontab -l 2>/dev/null | grep -v 'scripts/backup-db.sh' ; echo '0 3 * * * bash $HOME/Capstone-Framework/scripts/backup-db.sh >> $HOME/vibr-backup.log 2>&1' ) | crontab -
```

## Cek
```bash
ls -lh ~/vibr-backups; tail -5 ~/vibr-backup.log
```

## Uji pemulihan (tidak menyentuh database asli)
```bash
F=$(ls ~/vibr-backups/vibr-*Z.dump | tail -1)
docker exec vibr-db sh -c 'createdb -U "$POSTGRES_USER" vibr_uji'
docker exec -i vibr-db sh -c 'pg_restore -U "$POSTGRES_USER" --exit-on-error -d vibr_uji' < "$F"
docker exec vibr-db sh -c 'psql -U "$POSTGRES_USER" -d vibr_uji -Atc "select count(*) from users"'
docker exec vibr-db sh -c 'dropdb -U "$POSTGRES_USER" vibr_uji'
```
Angka yang muncul harus sama dengan jumlah user pada saat backup dibuat.

## Memulihkan database asli
**Menimpa data sekarang dengan isi backup.** Data setelah waktu backup hilang.
Pilih file lebih dulu, karena langkah backup di bawah bisa menghapus salinan tertua.

```bash
cp ~/vibr-backups/NAMA_FILE.dump ~/pulihkan.dump
bash ~/Capstone-Framework/scripts/backup-db.sh
cd ~/Capstone-Framework && docker compose stop api
docker exec -i vibr-db sh -c 'pg_restore -U "$POSTGRES_USER" --clean --if-exists --single-transaction -d "$POSTGRES_DB"' < ~/pulihkan.dump
docker compose start api && docker compose restart nginx
```

## Salinan di luar VM
Backup ini ikut hilang kalau VM hilang. Unduh berkala dari laptop:
```powershell
scp -r ubuntu@43.133.43.233:vibr-backups .
```
