#!/usr/bin/env bash
# ==============================================================================
# ChartroomERP — Guided Linux Server Installer (Docker + Private LAN / VPN)
# Usage: ./scripts/install.sh [--non-interactive] [--app-url=URL] [--bind-host=IP] [--port=3000]
# ==============================================================================

set -euo pipefail

NON_INTERACTIVE=false
ARG_APP_URL=""
ARG_BIND_HOST=""
ARG_PORT=""

for arg in "$@"; do
  case "$arg" in
    --non-interactive)
      NON_INTERACTIVE=true
      ;;
    --app-url=*)
      ARG_APP_URL="${arg#*=}"
      ;;
    --bind-host=*)
      ARG_BIND_HOST="${arg#*=}"
      ;;
    --port=*)
      ARG_PORT="${arg#*=}"
      ;;
    -h|--help)
      echo "Usage: $0 [--non-interactive] [--app-url=http://192.168.1.50:3000] [--bind-host=0.0.0.0] [--port=3000]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_ROOT}"

echo "============================================================"
echo "  ChartroomERP — Linux Server Installer (Private LAN / VPN)"
echo "============================================================"

# 1. Preflight checks
for cmd in docker openssl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: Required command '$cmd' was not found in PATH."
    exit 1
  fi
done

if ! docker compose version >/dev/null 2>&1; then
  echo "Error: Docker Compose plugin ('docker compose') is not available."
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Error: Cannot connect to Docker daemon. Add your user to the 'docker' group or run with sudo."
  exit 1
fi

echo "[1/4] Docker & Compose verified."

# Ensure scripts are executable
chmod +x "${PROJECT_ROOT}/scripts/"*.sh

# 2. Detect primary LAN/VPN IP suggestion
DETECTED_IP=""
if command -v hostname >/dev/null 2>&1; then
  DETECTED_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
fi
DEFAULT_PORT="${ARG_PORT:-3000}"
DEFAULT_BIND_HOST="${ARG_BIND_HOST:-0.0.0.0}"
if [[ -n "${ARG_APP_URL}" ]]; then
  DEFAULT_APP_URL="${ARG_APP_URL}"
elif [[ -n "${DETECTED_IP}" ]]; then
  DEFAULT_APP_URL="http://${DETECTED_IP}:${DEFAULT_PORT}"
else
  DEFAULT_APP_URL="http://localhost:${DEFAULT_PORT}"
fi

# 3. Create or preserve .env with strong generated secrets
UPDATE_ENV=true
if [[ -f ".env" ]]; then
  if [[ "${NON_INTERACTIVE}" == "true" ]]; then
    UPDATE_ENV=false
    echo "[2/4] Existing .env detected; preserving current configuration."
  else
    read -r -p ".env already exists. Keep existing .env? [Y/n]: " KEEP_ENV
    if [[ ! "${KEEP_ENV}" =~ ^[Nn]$ ]]; then
      UPDATE_ENV=false
      echo "[2/4] Preserving existing .env."
    fi
  fi
fi

if [[ "${UPDATE_ENV}" == "true" ]]; then
  if [[ ! -f ".env.example" ]]; then
    echo "Error: .env.example not found in ${PROJECT_ROOT}."
    exit 1
  fi

  APP_URL_VAL="${DEFAULT_APP_URL}"
  BIND_HOST_VAL="${DEFAULT_BIND_HOST}"
  BIND_PORT_VAL="${DEFAULT_PORT}"

  if [[ "${NON_INTERACTIVE}" != "true" ]]; then
    read -r -p "LAN/VPN URL browsers will open [${DEFAULT_APP_URL}]: " INPUT_URL
    APP_URL_VAL="${INPUT_URL:-${DEFAULT_APP_URL}}"

    read -r -p "Host IP to bind (0.0.0.0 for all LAN/VPN interfaces, or a specific VPN IP) [${DEFAULT_BIND_HOST}]: " INPUT_BIND
    BIND_HOST_VAL="${INPUT_BIND:-${DEFAULT_BIND_HOST}}"

    read -r -p "Host port [${DEFAULT_PORT}]: " INPUT_PORT
    BIND_PORT_VAL="${INPUT_PORT:-${DEFAULT_PORT}}"
  fi

  SESSION_SECRET_VAL="$(openssl rand -hex 32)"
  POSTGRES_PASSWORD_VAL="$(openssl rand -hex 24)"

  cp ".env.example" ".env"

  # Update key=value entries safely using awk (no delimiter collisions)
  TMP_ENV="$(mktemp)"
  awk -v url="${APP_URL_VAL}" \
      -v bhost="${BIND_HOST_VAL}" \
      -v bport="${BIND_PORT_VAL}" \
      -v ssec="${SESSION_SECRET_VAL}" \
      -v pgpass="${POSTGRES_PASSWORD_VAL}" '
    BEGIN { FS="="; OFS="=" }
    /^APP_URL=/ { print "APP_URL", url; next }
    /^APP_BIND_HOST=/ { print "APP_BIND_HOST", bhost; next }
    /^APP_BIND_PORT=/ { print "APP_BIND_PORT", bport; next }
    /^SESSION_SECRET=/ { print "SESSION_SECRET", ssec; next }
    /^POSTGRES_PASSWORD=/ { print "POSTGRES_PASSWORD", pgpass; next }
    { print }
  ' ".env" > "${TMP_ENV}"
  mv "${TMP_ENV}" ".env"
  chmod 600 ".env"

  echo "[2/4] Generated .env with random SESSION_SECRET and POSTGRES_PASSWORD (permissions 0600)."
fi

# Read final configured port and URL for health check
set -a
# shellcheck disable=SC1091
source ".env"
set +a
FINAL_PORT="${APP_BIND_PORT:-3000}"
FINAL_URL="${APP_URL:-http://localhost:${FINAL_PORT}}"
HEALTH_HOST="${APP_BIND_HOST:-127.0.0.1}"
if [[ "${HEALTH_HOST}" == "0.0.0.0" ]]; then
  HEALTH_HOST="127.0.0.1"
fi

echo "[3/4] Building and starting PostgreSQL + ChartroomERP containers..."
docker compose up -d --build

echo "[4/4] Waiting for ChartroomERP health check at http://${HEALTH_HOST}:${FINAL_PORT}/api/health ..."
READY=false
for _ in $(seq 1 30); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS "http://${HEALTH_HOST}:${FINAL_PORT}/api/health" >/dev/null 2>&1; then
      READY=true
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -qO- "http://${HEALTH_HOST}:${FINAL_PORT}/api/health" >/dev/null 2>&1; then
      READY=true
      break
    fi
  else
    READY=true
    break
  fi
  sleep 2
done

if [[ "${READY}" != "true" ]]; then
  echo "Warning: Health check did not respond within 60s. Inspect logs with: docker compose logs -f app"
  exit 1
fi

echo ""
echo "============================================================"
echo "  ChartroomERP is running!"
echo "  Open in your browser: ${FINAL_URL}"
echo ""
echo "  Next steps:"
echo "   1. Enter your company name, tagline, optional logo, and admin login."
echo "   2. For LAN-only firewall hardening (optional):"
echo "      sudo ufw allow from 192.168.0.0/16 to any port ${FINAL_PORT} proto tcp"
echo "   3. Upgrade later from GitHub with: ./scripts/upgrade.sh"
echo "============================================================"
