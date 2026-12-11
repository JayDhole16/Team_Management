#!/usr/bin/env bash
# Leaders Key: update a Linux (or macOS) server PC after replacing the project files with the new
# version. The client's Windows PC uses update.ps1. Backs up first; existing settings are kept.
set -euo pipefail
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DEPLOY"
COMPOSE=(docker compose -f docker-compose.prod.yml)
[ -f .env ] || { echo "deploy/.env is missing: run install.sh first." >&2; exit 1; }

echo "== Backup"
bash ../scripts/backup.sh
echo "== Building"
"${COMPOSE[@]}" build server
echo "== Adding new settings (existing values are kept)"
"${COMPOSE[@]}" run --rm --no-deps -v "${DEPLOY}:/deploy" \
  --entrypoint node server /app/scripts/setup-env.mjs \
  --example /deploy/.env.production.example --out /deploy/.env --db-host db --add-missing
PROFILE=()
grep -qE '^TUNNEL_TOKEN=.+' .env && PROFILE=(--profile tunnel)
echo "== Restarting"
"${COMPOSE[@]}" "${PROFILE[@]}" up -d
PORT="$(grep -E '^HTTP_PORT=' .env | cut -d= -f2)"
for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:${PORT:-8080}/api/v1/health" >/dev/null 2>&1 && { echo "Updated and running."; exit 0; }
  sleep 5
done
"${COMPOSE[@]}" logs --tail 80 server
exit 1
