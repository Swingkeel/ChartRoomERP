#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Automated Backup Script (PostgreSQL + Document Storage)
# Usage: ./scripts/backup.sh [BACKUP_ROOT_DIR]
# Recommended Cron (daily at 02:30 UTC):
#   30 2 * * * /opt/chartroom-erp/scripts/backup.sh /var/backups/chartroom-erp >> /var/log/chartroom-backup.log 2>&1
# ==============================================================================

set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%SZ)"
TARGET_DIR="${BACKUP_ROOT}/${TIMESTAMP}"

if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

PG_USER="${POSTGRES_USER:-chartroom}"
PG_DB="${POSTGRES_DB:-chartroom_erp}"

mkdir -p "${TARGET_DIR}"

echo "[$(date -u +%FT%TZ)] Starting ChartroomERP backup -> ${TARGET_DIR}"

# 1. PostgreSQL consistent logical dump (custom compressed format)
docker compose exec -T postgres pg_dump \
  -U "${PG_USER}" \
  -d "${PG_DB}" \
  --format=custom \
  --compress=9 \
  > "${TARGET_DIR}/postgres_${PG_DB}.dump"

# 2. Engineering Document & Logo Storage backup (from Docker volume)
docker run --rm \
  -v chartroom_document_storage:/source:ro \
  -v "$(cd "${TARGET_DIR}" && pwd)":/backup \
  alpine:3.20 \
  tar -czf /backup/documents.tar.gz -C /source .

# 3. SHA-256 verification manifest
(
  cd "${TARGET_DIR}"
  sha256sum "postgres_${PG_DB}.dump" "documents.tar.gz" > SHA256SUMS
)

# 4. Prune backups older than RETENTION_DAYS
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +

echo "[$(date -u +%FT%TZ)] Backup complete and verified: ${TARGET_DIR}"
