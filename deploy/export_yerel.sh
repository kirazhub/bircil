#!/usr/bin/env bash
# Yerel veritabanını dump al (Ubuntu'ya taşımak için).
# Yerel makinede çalıştır: bash deploy/export_yerel.sh
set -euo pipefail
DB="${DB:-bircil}"
OUT="${OUT:-./bircil_gecmis.sql.gz}"
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
echo "==> $DB dump alınıyor → $OUT"
pg_dump "$DB" | gzip > "$OUT"
echo "✔ Hazır: $OUT ($(du -h "$OUT" | cut -f1))"
echo "Şimdi şununla sunucuya kopyala:"
echo "  scp $OUT root@<SUNUCU_IP>:/tmp/"