#!/bin/sh
# Penyala server DEMO publik (data dummy). Dipakai container hosting komunitas.
#  - kunci sesi & cron dibuat ACAK saat menyala (tidak pernah ditulis di konfigurasi publik)
#  - tunggu PostgreSQL, isi data dummy bila kosong, reset otomatis tiap 24 jam
set -e

rand() { node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))"; }
[ -z "$SESSION_SECRET" ] && SESSION_SECRET="$(rand)" && export SESSION_SECRET
[ -z "$CRON_SECRET" ] && CRON_SECRET="$(rand)" && export CRON_SECRET
export DEMO_MODE=1

DB_HOST="${DB_HOST:-db}"
echo "[demo] menunggu database di $DB_HOST:5432 ..."
i=0
until node -e "const s=require('net').connect(5432,process.env.DB_HOST||'db');s.on('connect',()=>process.exit(0));s.on('error',()=>process.exit(1))"; do
  i=$((i + 1))
  if [ "$i" -gt 90 ]; then echo "[demo] database tidak siap"; exit 1; fi
  sleep 2
done

NODE_OPTIONS="--max-old-space-size=160" npx tsx scripts/demo-reset.ts --if-empty

# Reset harian di latar belakang (data kembali ke kondisi dummy awal)
(
  while true; do
    sleep 86400
    NODE_OPTIONS="--max-old-space-size=160" npx tsx scripts/demo-reset.ts || echo "[demo] reset harian gagal"
  done
) &

exec npx next start -H 0.0.0.0 -p 3000
