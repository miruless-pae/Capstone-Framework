#!/usr/bin/env bash
# Backup harian database VIBR dari container vibr-db.
# Menyimpan BACKUP_KEEP salinan terbaru (default 7) di BACKUP_DIR.
# Panduan pasang dan pemulihan: docs/BACKUP-DB.md
set -euo pipefail
umask 077 # isi backup adalah data pengguna: hanya pemilik yang boleh membaca

DIR="${BACKUP_DIR:-$HOME/vibr-backups}"
KEEP="${BACKUP_KEEP:-7}"
CONTAINER="${BACKUP_CONTAINER:-vibr-db}"

[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || { echo "GAGAL: BACKUP_KEEP harus angka minimal 1" >&2; exit 1; }

mkdir -p "$DIR"
tmp="$(mktemp "$DIR/.sementara.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

# Format custom (-Fc) sudah terkompresi dan dibaca dengan pg_restore.
docker exec "$CONTAINER" sh -c 'exec pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$tmp"
docker exec -i "$CONTAINER" pg_restore --list < "$tmp" > /dev/null

file="$DIR/vibr-$(date -u +%Y%m%dT%H%M%SZ).dump"
mv "$tmp" "$file"

# Salinan lama baru dihapus setelah backup baru dipastikan berhasil.
mapfile -t all < <(find "$DIR" -maxdepth 1 -type f -name 'vibr-*Z.dump' | sort)
for ((i = 0; i < ${#all[@]} - KEEP; i++)); do
  rm -f -- "${all[i]}"
done

echo "$(date -u +%FT%TZ) BERHASIL $file ($(du -h "$file" | cut -f1))"
