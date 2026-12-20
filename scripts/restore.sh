#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Restore Script (PostgreSQL + All Data Volumes)
# Usage: ./scripts/restore.sh /var/backups/chartroom-erp/20261214_023000Z
# ==============================================================================

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <BACKUP_TIMESTAMP_DIRECTORY>"
  exit 1
fi

BACKUP_DIR="$1"

if [[ ! -d "${BACKUP_DIR}" ]]; then
  echo "Error: Backup directory not found: ${BACKUP_DIR}"
  exit 1
fi

if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

PG_USER="${POSTGRES_USER:-chartroom}"
PG_DB="${POSTGRES_DB:-chartroom_erp}"
DUMP_FILE="${BACKUP_DIR}/postgres_${PG_DB}.dump"
ABS_BACKUP_DIR="$(cd "${BACKUP_DIR}" && pwd)"

echo "Verifying backup checksums..."
(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS
)

echo "Stopping application container to prevent writes during restore..."
docker compose stop app

echo "Ensuring PostgreSQL container is running..."
docker compose up -d postgres
for _ in $(seq 1 20); do
  if docker compose exec -T postgres pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "Restoring PostgreSQL database (${PG_DB})..."
docker compose exec -T postgres pg_restore \
  -U "${PG_USER}" \
  -d "${PG_DB}" \
  --clean \
  --if-exists \
  --no-owner \
  < "${DUMP_FILE}"

if [[ -f "${BACKUP_DIR}/documents.tar.gz" ]]; then
  echo "Restoring Engineering Document Storage volume..."
  docker run --rm \
    -v chartroom_document_storage:/target \
    -v "${ABS_BACKUP_DIR}":/backup:ro \
    alpine:3.20 \
    sh -c "rm -rf /target/* /target/.[!.]* /target/..?* 2>/dev/null || true; tar -xzf /backup/documents.tar.gz -C /target"
fi

if [[ -f "${BACKUP_DIR}/app_data.tar.gz" ]]; then
  echo "Restoring App Data volume..."
  docker run --rm \
    -v chartroom_app_data:/target \
    -v "${ABS_BACKUP_DIR}":/backup:ro \
    alpine:3.20 \
    sh -c "rm -rf /target/* /target/.[!.]* /target/..?* 2>/dev/null || true; tar -xzf /backup/app_data.tar.gz -C /target"
fi

echo "Starting application container and running forward migrations..."
docker compose up -d app

echo "Restore complete. Verify health at http://localhost:3000/api/health"
