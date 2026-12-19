#!/usr/bin/env bash
set -Eeuo pipefail

APP_NAME="beltah-md-sessions"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"

if [[ ! -f .env ]]; then
  echo "Missing .env. Copy .env.example to .env and set SESSION_API_KEY first."
  exit 1
fi

set -a
# shellcheck disable=SC1091
source ./.env
set +a

if [[ -z "${SESSION_API_KEY:-}" || "$SESSION_API_KEY" == "REPLACE_WITH_A_LONG_RANDOM_SECRET" ]]; then
  echo "Set a private SESSION_API_KEY in .env before deploying."
  exit 1
fi

export PORT="${PORT:-3010}"
export DATA_DIR="${DATA_DIR:-/var/lib/beltah-md-sessions/data}"
export MAX_ACTIVE_JOBS="${MAX_ACTIVE_JOBS:-4}"
export FRONTEND_ORIGINS="${FRONTEND_ORIGINS:-https://beltah-md-sessions.vercel.app}"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required (version 20 or later)."
  exit 1
fi
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  echo "Node.js 20+ is required. Found: $(node -v)"
  exit 1
fi

if ! command -v pm2 >/dev/null 2>&1; then
  npm install --global pm2
fi

mkdir -p "$DATA_DIR"
if [[ ! -w "$DATA_DIR" ]]; then
  echo "No write permission for $DATA_DIR."
  echo "Create it and assign ownership to this deployment user, then run again."
  exit 1
fi

npm install --omit=dev
chmod 600 .env

# This targets ONLY this app name. It does not run pm2 delete all or restart other apps.
pm2 startOrReload ecosystem.config.cjs --only "$APP_NAME" --update-env
pm2 save

echo
echo "Session generator deployed as PM2 app: $APP_NAME"
echo "Health check: http://127.0.0.1:$PORT/health"
echo "Other PM2 applications were not touched."
echo
echo "For automatic startup after VPS reboot, run the command printed by: pm2 startup"
