#!/usr/bin/env bash
# Leaders Key: database backup with pg_dump (Linux / macOS server PC, or Git Bash on Windows).
# The Windows server PC uses deploy\backup.ps1 (nightly task from install.ps1); same result.
#
#   scripts/backup.sh                 -> BACKUP_DIR from deploy/.env (default ./backups)
#   scripts/backup.sh /mnt/usb/lk     -> another folder
#
# Cron example (02:00 every night):
#   0 2 * * * cd /opt/leaderskey && scripts/backup.sh >> /var/log/leaderskey-backup.log 2>&1
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY="${ROOT}/deploy"
ENV_FILE="${DEPLOY}/.env"
[ -f "$ENV_FILE" ] || { echo "No deploy/.env: the server is not installed here." >&2; exit 1; }

env_value() {
  # KEY=value from deploy/.env without sourcing it (values may contain shell characters).
  local v
  v="$(grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r')"
  printf '%s' "${v:-$2}"
}

DIR="${1:-$(env_value BACKUP_DIR "${ROOT}/backups")}"
case "$DIR" in [A-Za-z]:\\*) DIR="${ROOT}/backups" ;; esac # a Windows path in .env: use ./backups
KEEP="$(env_value BACKUP_KEEP_DAYS 30)"
PGUSER="$(env_value POSTGRES_USER workforce)"
PGDB="$(env_value POSTGRES_DB workforce)"
COMPOSE=(docker compose -f "${DEPLOY}/docker-compose.prod.yml")

mkdir -p "$DIR"
FILE="${DIR}/leaderskey-$(date +%Y-%m-%d_%H%M).dump"
INSIDE=/tmp/leaderskey-backup.dump

"${COMPOSE[@]}" exec -T db pg_dump -U "$PGUSER" -d "$PGDB" -Fc -f "$INSIDE"
"${COMPOSE[@]}" exec -T db pg_restore --list "$INSIDE" >/dev/null
"${COMPOSE[@]}" cp "db:${INSIDE}" "$FILE"
"${COMPOSE[@]}" exec -T db rm -f "$INSIDE"
[ -s "$FILE" ] || { echo "$(date '+%F %T') FAILED: empty dump" >&2; exit 1; }
echo "$(date '+%F %T') OK ${FILE} ($(du -h "$FILE" | cut -f1))"

find "$DIR" -name 'leaderskey-*.dump' -type f -mtime "+${KEEP}" -print -delete
