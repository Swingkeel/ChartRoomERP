#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Restore Script (PostgreSQL + Document Storage)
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
DOCS_ARCHIVE="${BACKUP_DIR}/documents.tar.gz"

echo "Verifying backup checksums..."
(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS
)

echo "Stopping application container to prevent writes during restore..."
docker compose stop app

echo "Restoring PostgreSQL database (${PG_DB})..."
docker compose exec -T postgres pg_restore \
  -U "${PG_USER}" \
  -d "${PG_DB}" \
  --clean \
  --if-exists \
  --no-owner \
  < "${DUMP_FILE}"

echo "Restoring Engineering Document Storage volume..."
docker run --rm \
  -v chartroom_document_storage:/target \
  -v "$(cd "${BACKUP_DIR}" && pwd)":/backup:ro \
  alpine:3.20 \
  sh -c "rm -rf /target/* && tar -xzf /backup/documents.tar.gz -C /target"

echo "Starting application container and running forward migrations..."
docker compose up -d app

echo "Restore complete. Verify health at http://localhost:3000/api/health"
