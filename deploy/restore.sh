#!/usr/bin/env bash
# Leaders Key: restore a backup on a Linux (or macOS) server PC. Windows: restore.ps1.
#   bash deploy/restore.sh <file.dump> --test   (into a temporary database; changes nothing)
#   bash deploy/restore.sh <file.dump>          (REPLACES all data; asks first)
set -euo pipefail
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DEPLOY"
COMPOSE=(docker compose -f docker-compose.prod.yml)
FILE="${1:?usage: restore.sh <file.dump> [--test]}"
[ -f "$FILE" ] || { echo "No file $FILE" >&2; exit 1; }
value() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2-; }
PGUSER="$(value POSTGRES_USER)"
PGDB="$(value POSTGRES_DB)"
INSIDE=/tmp/leaderskey-restore.dump
"${COMPOSE[@]}" cp "$FILE" "db:${INSIDE}"

if [ "${2:-}" = "--test" ]; then
  "${COMPOSE[@]}" exec -T db dropdb -U "$PGUSER" --if-exists restore_test
  "${COMPOSE[@]}" exec -T db createdb -U "$PGUSER" restore_test
  "${COMPOSE[@]}" exec -T db pg_restore -U "$PGUSER" -d restore_test --no-owner "$INSIDE"
  "${COMPOSE[@]}" exec -T db psql -U "$PGUSER" -d restore_test -c \
    'select (select count(*) from users) as users, (select count(*) from work_sessions) as work_sessions, (select count(*) from tasks) as tasks;'
  "${COMPOSE[@]}" exec -T db dropdb -U "$PGUSER" restore_test
  "${COMPOSE[@]}" exec -T db rm -f "$INSIDE"
  echo "Restore test passed. The live data was not touched."
  exit 0
fi

read -r -p "This REPLACES all Leaders Key data. Type RESTORE to continue: " ANSWER
[ "$ANSWER" = "RESTORE" ] || { echo "Cancelled."; exit 0; }
"${COMPOSE[@]}" stop server
"${COMPOSE[@]}" exec -T db pg_restore -U "$PGUSER" -d "$PGDB" --clean --if-exists --no-owner "$INSIDE"
"${COMPOSE[@]}" exec -T db rm -f "$INSIDE"
PROFILE=()
grep -qE '^TUNNEL_TOKEN=.+' .env && PROFILE=(--profile tunnel)
"${COMPOSE[@]}" "${PROFILE[@]}" up -d
echo "Restored. Check http://127.0.0.1:$(value HTTP_PORT)/status"
