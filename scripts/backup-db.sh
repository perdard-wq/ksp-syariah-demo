#!/usr/bin/env bash
# =============================================================================
# Backup database PostgreSQL KSP Syariah -> backups/
#   - ksp_YYYYMMDD_HHMMSS.sql   (plain SQL, bisa dibaca & di-restore dengan psql)
#   - ksp_YYYYMMDD_HHMMSS.dump  (format custom, restore dengan pg_restore)
#
# Pemakaian:
#   ./scripts/backup-db.sh                # baca DATABASE_URL dari env atau file .env
#   BACKUP_DIR=/mnt/nas/ksp RETENTION_DAYS=60 ./scripts/backup-db.sh
#
# Jadwal harian (cron, jam 23:30):
#   30 23 * * * cd /opt/ksp-syariah && ./scripts/backup-db.sh >> backups/backup.log 2>&1
#
# Restore:
#   psql "$URL" < backups/ksp_xxx.sql
#   pg_restore --clean --if-exists --no-owner -d "$URL" backups/ksp_xxx.dump
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ -z "${DATABASE_URL:-}" && -f "$PROJECT_DIR/.env" ]]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' "$PROJECT_DIR/.env" | head -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL tidak ditemukan (env atau .env)" >&2
  exit 1
fi

# pg_dump tidak mengenal parameter Prisma seperti ?schema=public -> buang query string
PG_URL="${DATABASE_URL%%\?*}"

command -v pg_dump >/dev/null 2>&1 || { echo "ERROR: pg_dump tidak ada di PATH (pasang postgresql-client)" >&2; exit 1; }

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d_%H%M%S)"
SQL_FILE="$BACKUP_DIR/ksp_${STAMP}.sql"
DUMP_FILE="$BACKUP_DIR/ksp_${STAMP}.dump"

echo "[$(date '+%F %T')] Backup dimulai -> $BACKUP_DIR"
pg_dump --no-owner --no-privileges --format=plain  --file="$SQL_FILE"  "$PG_URL"
pg_dump --no-owner --no-privileges --format=custom --file="$DUMP_FILE" "$PG_URL"

# Verifikasi file custom dapat dibaca
pg_restore --list "$DUMP_FILE" >/dev/null

echo "[$(date '+%F %T')] OK: $(du -h "$SQL_FILE" | cut -f1) $SQL_FILE"
echo "[$(date '+%F %T')] OK: $(du -h "$DUMP_FILE" | cut -f1) $DUMP_FILE"

# Hapus backup lebih tua dari RETENTION_DAYS hari
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'ksp_*.sql' -o -name 'ksp_*.dump' \) -mtime +"$RETENTION_DAYS" -print -delete || true
echo "[$(date '+%F %T')] Selesai (retensi ${RETENTION_DAYS} hari)."
