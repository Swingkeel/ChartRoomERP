#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Zero-Data-Loss GitHub Upgrade Script
# Backs up all persistent Docker volumes, pulls latest code (ignoring fileMode
# noise from chmod +x), rebuilds stateless app, and verifies DB migrations.
# Usage: ./scripts/upgrade.sh [BACKUP_ROOT_DIR]
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_ROOT}"

DEFAULT_BACKUP_ROOT="./backups"
if [[ -d "/var/backups/chartroom-erp" && -w "/var/backups/chartroom-erp" ]] || [[ -w "/var/backups" ]]; then
  DEFAULT_BACKUP_ROOT="/var/backups/chartroom-erp"
fi
BACKUP_ROOT="${1:-${DEFAULT_BACKUP_ROOT}}"

echo "============================================================"
echo "  ChartroomERP — Backup-First GitHub Upgrade"
echo "============================================================"

for cmd in git docker; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: Required command '$cmd' was not found."
    exit 1
  fi
done

if ! docker compose version >/dev/null 2>&1; then
  echo "Error: Docker Compose plugin ('docker compose') is not available."
  exit 1
fi

if [[ ! -d ".git" ]]; then
  echo "Error: ${PROJECT_ROOT} is not a Git repository."
  exit 1
fi

# Guard against unexpected local tracked edits while ignoring chmod +x filemode diffs
DIRTY_FILES="$(git -c core.fileMode=false status --porcelain --untracked-files=no)"
if [[ -n "${DIRTY_FILES}" ]]; then
  echo "Error: Local tracked file modifications detected in ${PROJECT_ROOT}:"
  echo "${DIRTY_FILES}"
  echo "Commit or stash your changes before running upgrade.sh so your edits are not lost."
  exit 1
fi

echo "[1/5] Creating verified backup of all data volumes in ${BACKUP_ROOT}..."
"${PROJECT_ROOT}/scripts/backup.sh" "${BACKUP_ROOT}"
LATEST_BACKUP="$(find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d | sort | tail -n 1 || true)"

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "${CURRENT_BRANCH}" == "HEAD" ]]; then
  echo "Error: Repository is in detached HEAD state. Check out your main branch first (e.g., git checkout main)."
  exit 1
fi

echo "[2/5] Pulling latest commits from origin/${CURRENT_BRANCH}..."
git fetch origin "${CURRENT_BRANCH}"
git -c core.fileMode=false pull --ff-only origin "${CURRENT_BRANCH}"
chmod +x "${PROJECT_ROOT}/scripts/"*.sh

echo "[3/5] Ensuring PostgreSQL is healthy before rebuilding app..."
docker compose up -d postgres
PG_USER="chartroom"
PG_DB="chartroom_erp"
if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
  PG_USER="${POSTGRES_USER:-chartroom}"
  PG_DB="${POSTGRES_DB:-chartroom_erp}"
fi
for _ in $(seq 1 25); do
  if docker compose exec -T postgres pg_isready -U "${PG_USER}" -d "${PG_DB}" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "[4/5] Rebuilding and restarting stateless ChartroomERP container..."
docker compose up -d --build app

PORT_TO_CHECK="${APP_BIND_PORT:-3000}"
BIND_TO_CHECK="127.0.0.1"
if [[ -n "${APP_BIND_HOST:-}" && "${APP_BIND_HOST}" != "0.0.0.0" ]]; then
  BIND_TO_CHECK="${APP_BIND_HOST}"
fi
HEALTH_URL="http://${BIND_TO_CHECK}:${PORT_TO_CHECK}/api/health"

echo "[5/5] Verifying application health and schema migrations at ${HEALTH_URL}..."
HEALTH_JSON=""
for _ in $(seq 1 30); do
  if command -v curl >/dev/null 2>&1; then
    HEALTH_JSON="$(curl -fsS "${HEALTH_URL}" 2>/dev/null || true)"
  elif command -v wget >/dev/null 2>&1; then
    HEALTH_JSON="$(wget -qO- "${HEALTH_URL}" 2>/dev/null || true)"
  fi
  if [[ -n "${HEALTH_JSON}" ]] && [[ "${HEALTH_JSON}" == *'"status":"ok"'* ]]; then
    echo "Upgrade complete! ChartroomERP is healthy."
    echo "Health check: ${HEALTH_JSON}"
    if [[ -n "${LATEST_BACKUP}" ]]; then
      echo "Pre-upgrade backup saved at: ${LATEST_BACKUP}"
      echo "If you ever need to roll back: ./scripts/restore.sh ${LATEST_BACKUP}"
    fi
    exit 0
  fi
  sleep 2
done

echo "Warning: Container rebuilt, but health endpoint did not report ready within 60s."
echo "Inspect startup & migration logs with: docker compose logs -f app"
if [[ -n "${LATEST_BACKUP}" ]]; then
  echo "To restore your pre-upgrade snapshot: ./scripts/restore.sh ${LATEST_BACKUP}"
fi
exit 1
