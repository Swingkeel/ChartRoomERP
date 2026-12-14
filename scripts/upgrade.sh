#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Zero-Data-Loss GitHub Upgrade Script
# Backs up PostgreSQL + Document Storage, pulls latest code, rebuilds app only.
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

echo "[1/4] Creating verified backup in ${BACKUP_ROOT}..."
"${PROJECT_ROOT}/scripts/backup.sh" "${BACKUP_ROOT}"

echo "[2/4] Pulling latest commits from GitHub..."
git pull --ff-only

echo "[3/4] Rebuilding and restarting stateless ChartroomERP container..."
docker compose up -d --build app

PORT_TO_CHECK="3000"
BIND_TO_CHECK="127.0.0.1"
if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
  PORT_TO_CHECK="${APP_BIND_PORT:-3000}"
  if [[ -n "${APP_BIND_HOST:-}" && "${APP_BIND_HOST}" != "0.0.0.0" ]]; then
    BIND_TO_CHECK="${APP_BIND_HOST}"
  fi
fi

echo "[4/4] Verifying application health..."
for _ in $(seq 1 25); do
  if command -v curl >/dev/null 2>&1 && curl -fsS "http://${BIND_TO_CHECK}:${PORT_TO_CHECK}/api/health" >/dev/null 2>&1; then
    echo "Upgrade complete! ChartroomERP is healthy and running the latest version."
    exit 0
  elif command -v wget >/dev/null 2>&1 && wget -qO- "http://${BIND_TO_CHECK}:${PORT_TO_CHECK}/api/health" >/dev/null 2>&1; then
    echo "Upgrade complete! ChartroomERP is healthy and running the latest version."
    exit 0
  fi
  sleep 2
done

echo "Warning: Container rebuilt, but health endpoint did not respond in 50s. Check: docker compose logs -f app"
exit 1
