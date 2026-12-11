#!/usr/bin/env bash
# Leaders Key: first installation on a Linux (or macOS) server PC. The client's PC runs Windows:
# use install.ps1 there. Same steps; see docs/DEPLOYMENT.md "Linux server".
#
#   bash deploy/install.sh
#
# On Linux, Ollama must listen where Docker can reach it (OLLAMA_HOST=172.17.0.1:11434, the docker
# bridge, never 0.0.0.0) and the firewall must block 11434 and 5432 from the network.
set -euo pipefail
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DEPLOY"
COMPOSE=(docker compose -f docker-compose.prod.yml)

docker info >/dev/null 2>&1 || { echo "Docker is not running." >&2; exit 1; }

echo "== Building the server"
"${COMPOSE[@]}" build server

set_value() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  grep -v -E "^${key}=" .env >"$tmp" || true
  printf '%s=%s\n' "$key" "$value" >>"$tmp"
  cat "$tmp" >.env
  rm -f "$tmp"
}

if [ -f .env ]; then
  echo "deploy/.env exists: kept as it is."
else
  echo "== Creating deploy/.env with new random secrets"
  "${COMPOSE[@]}" run --rm --no-deps -v "${DEPLOY}:/deploy" \
    --entrypoint node server /app/scripts/setup-env.mjs \
    --example /deploy/.env.production.example --out /deploy/.env --db-host db
  chmod 600 .env
  read -r -p "Public address, e.g. https://work.example.com: " URL
  read -r -p "Owner's email: " EMAIL
  read -r -s -p "Cloudflare tunnel token (Enter to add later): " TOKEN
  echo
  set_value APP_BASE_URL "${URL%/}"
  set_value OWNER_EMAIL "$EMAIL"
  set_value VAPID_SUBJECT "mailto:${EMAIL}"
  set_value TUNNEL_TOKEN "$TOKEN"
  set_value BACKUP_DIR "${DEPLOY}/../backups"
  echo "Read OWNER_PASSWORD in deploy/.env, log in, then change it."
fi

mkdir -p downloads
PROFILE=()
grep -qE '^TUNNEL_TOKEN=.+' .env && PROFILE=(--profile tunnel)
echo "== Starting"
"${COMPOSE[@]}" "${PROFILE[@]}" up -d

PORT="$(grep -E '^HTTP_PORT=' .env | cut -d= -f2)"
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${PORT:-8080}/api/v1/health" >/dev/null 2>&1; then
    echo "Running: http://127.0.0.1:${PORT:-8080}/status"
    echo "Add a nightly backup: crontab -e, then the line in scripts/backup.sh."
    exit 0
  fi
  sleep 5
done
"${COMPOSE[@]}" logs --tail 80 server
echo "The server did not answer in 5 minutes (log above)." >&2
exit 1
