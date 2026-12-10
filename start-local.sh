#!/usr/bin/env bash
# One-command local start for SNAPROOM (macOS / Linux / Windows Git Bash).
# Needs: Node.js 20+ and Docker Desktop (running). Run from the project folder:  ./start-local.sh
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n\033[1;31m▶ %s\033[0m\n' "$1"; }

command -v node >/dev/null || { echo "Node.js is not installed. Get the LTS version from https://nodejs.org"; exit 1; }
command -v docker >/dev/null || { echo "Docker Desktop is not installed. Get it from https://www.docker.com/products/docker-desktop"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker Desktop is installed but not running. Open it, wait until it says 'running', then run this again."; exit 1; }

if [ ! -d node_modules ]; then say "Installing libraries (first time only, 1–2 min)"; npm install; fi

say "Starting the database (first time downloads a few GB — 5–10 min)"
# Right after Docker (re)starts the database can still be booting; give it a few tries.
for attempt in 1 2 3 4 5; do
  if npx supabase start; then break; fi
  [ "$attempt" = 5 ] && { echo "The database did not start. Try: npx supabase stop   then run this script again."; exit 1; }
  echo "Database still warming up — retrying in 15 s ($attempt/5)…"; sleep 15
done

say "Writing connection settings"
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY)=')"
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON_KEY=%s\n' "$API_URL" "$ANON_KEY" > .env.local
printf 'SNAPROOM_FUNCTIONS_URL=%s/functions/v1\n' "$API_URL" > supabase/functions/.env

say "Starting server functions (QR sharing, account deletion)"
npx supabase functions serve > supabase-functions.log 2>&1 &
FN_PID=$!
trap 'kill $FN_PID 2>/dev/null || true; echo; echo "Stopped. The database keeps running in Docker; stop it with: npx supabase stop"' EXIT

say "Starting SNAPROOM → open http://localhost:5173   (emails: http://127.0.0.1:54324)   Ctrl+C to stop"
npm run dev
