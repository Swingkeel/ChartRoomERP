#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Automated Backup Script (PostgreSQL + All Data Volumes)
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
ABS_TARGET_DIR="$(cd "${TARGET_DIR}" && pwd)"

echo "[$(date -u +%FT%TZ)] Starting ChartroomERP backup -> ${TARGET_DIR}"

# Ensure PostgreSQL service is up before logical dump
if [[ -z "$(docker compose ps -q postgres 2>/dev/null || true)" ]]; then
  docker compose up -d postgres
fi

# Wait briefly for PostgreSQL readiness if just started
for _ in $(seq 1 15); do
  if docker compose exec -T postgres pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

# 1. PostgreSQL consistent logical dump (custom compressed format)
docker compose exec -T postgres pg_dump \
  -U "${PG_USER}" \
  -d "${PG_DB}" \
  --format=custom \
  --compress=9 \
  > "${TARGET_DIR}/postgres_${PG_DB}.dump"

FILES_TO_HASH=("postgres_${PG_DB}.dump")

# 2. Engineering Document & Logo Storage backup (chartroom_document_storage volume)
if docker volume inspect chartroom_document_storage >/dev/null 2>&1; then
  docker run --rm \
    -v chartroom_document_storage:/source:ro \
    -v "${ABS_TARGET_DIR}":/backup \
    alpine:3.20 \
    tar -czf /backup/documents.tar.gz -C /source .
  FILES_TO_HASH+=("documents.tar.gz")
fi

# 3. App Data volume backup (chartroom_app_data volume)
if docker volume inspect chartroom_app_data >/dev/null 2>&1; then
  docker run --rm \
    -v chartroom_app_data:/source:ro \
    -v "${ABS_TARGET_DIR}":/backup \
    alpine:3.20 \
    tar -czf /backup/app_data.tar.gz -C /source .
  FILES_TO_HASH+=("app_data.tar.gz")
fi

# 4. SHA-256 verification manifest
(
  cd "${TARGET_DIR}"
  sha256sum "${FILES_TO_HASH[@]}" > SHA256SUMS
)

# 5. Prune backups older than RETENTION_DAYS
find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +

echo "[$(date -u +%FT%TZ)] Backup complete and verified: ${TARGET_DIR}"
