#!/bin/bash
# Leaders Key proxy helper (docs/RESTRICTED_MODE.md). Installed by restricted-setup.sh as
# "/Library/Application Support/LeadersKey/proxy-guard.sh" and run by launchd as root every
# 15 seconds (with --port <port>). It never blocks anything itself; the agent decides what is
# allowed.
#
#   - The restricted account (named in machine.json) is on screen: every enabled network service
#     gets web + secure web proxy 127.0.0.1:<port> (the agent), the bypass list
#     "localhost 127.0.0.1", and no automatic proxy or SOCKS proxy.
#     If the agent is not running, that account has no websites until it is opened again.
#   - Any other account or the login window: only OUR proxy entries are turned off.
#   - No valid machine.json (missing, not owned by root, writable by others, unreadable): OUR
#     proxy entries are turned off for everyone, so a broken setup never leaves the Mac without
#     websites. The agent stops filtering in that case too.
#
# Only changes are logged, to /Library/Logs/LeadersKey/proxy-guard.log (kept under ~1 MB).
# `proxy-guard.sh --print` shows what it would change and changes nothing.
set -euo pipefail
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
umask 022

DIR="/Library/Application Support/LeadersKey"
MARKER="$DIR/machine.json"
LOG_DIR="/Library/Logs/LeadersKey"
LOG="$LOG_DIR/proxy-guard.log"
LOG_MAX_BYTES=1048576
BYPASS="localhost 127.0.0.1"

PRINT=0
# The port from the LaunchDaemon, used to turn our entries off when machine.json is not usable.
ARG_PORT=28100
usage() {
  echo "usage: proxy-guard.sh [--port <1024-65535>] [--print]" >&2
  exit 2
}
while [ $# -gt 0 ]; do
  case "$1" in
    --print)
      PRINT=1
      shift
      ;;
    --port)
      [ $# -ge 2 ] || usage
      ARG_PORT="$2"
      shift 2
      ;;
    *) usage ;;
  esac
done

valid_port() {
  [[ "$1" =~ ^[0-9]{4,5}$ ]] && [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]
}
valid_port "$ARG_PORT" || usage

log() {
  if [ "$PRINT" -eq 1 ]; then
    echo "$*"
    return 0
  fi
  /bin/mkdir -p "$LOG_DIR"
  if [ -f "$LOG" ] && [ "$(/usr/bin/stat -f %z "$LOG")" -gt "$LOG_MAX_BYTES" ]; then
    /bin/mv -f "$LOG" "$LOG.1"
  fi
  printf '%s %s\n' "$(/bin/date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$LOG"
}

# Runs a networksetup change, or only shows it with --print. A failure is logged, not fatal.
change() {
  if [ "$PRINT" -eq 1 ]; then
    printf '  would run: /usr/sbin/networksetup'
    printf ' %q' "$@"
    printf '\n'
    return 0
  fi
  /usr/sbin/networksetup "$@" >/dev/null 2>&1 || log "could not change a proxy setting ($1) for a service"
}

if [ "$PRINT" -eq 0 ] && [ "$(/usr/bin/id -u)" -ne 0 ]; then
  echo "proxy-guard.sh runs as root (launchd)." >&2
  exit 1
fi

# "Yes 127.0.0.1 28100" from -getwebproxy / -getsecurewebproxy.
proxy_of() {
  local out
  out="$(/usr/sbin/networksetup "$1" "$2" 2>/dev/null)" || out=""
  printf '%s\n' "$out" | /usr/bin/awk -F': ' '
    /^Enabled:/ { e = $2 } /^Server:/ { s = $2 } /^Port:/ { p = $2 }
    END { print e " " s " " p }'
}

# Enabled services (the first line is a note; disabled ones start with "*").
services() {
  /usr/sbin/networksetup -listallnetworkservices 2>/dev/null | /usr/bin/tail -n +2 |
    /usr/bin/grep -v '^\*' || true
}

restrict() {
  local svc="$1" port="$2" ours="Yes 127.0.0.1 $2" out
  if [ "$(proxy_of -getwebproxy "$svc")" != "$ours" ]; then
    change -setwebproxy "$svc" 127.0.0.1 "$port" off
    log "$svc: web proxy set to the agent"
  fi
  if [ "$(proxy_of -getsecurewebproxy "$svc")" != "$ours" ]; then
    change -setsecurewebproxy "$svc" 127.0.0.1 "$port" off
    log "$svc: secure web proxy set to the agent"
  fi
  out="$(/usr/sbin/networksetup -getproxybypassdomains "$svc" 2>/dev/null | /usr/bin/tr '\n' ' ')" || out=""
  if [ "${out% }" != "$BYPASS" ]; then
    change -setproxybypassdomains "$svc" localhost 127.0.0.1
    log "$svc: bypass list set"
  fi
  if /usr/sbin/networksetup -getautoproxyurl "$svc" 2>/dev/null | /usr/bin/grep -q '^Enabled: Yes'; then
    change -setautoproxystate "$svc" off
    log "$svc: automatic proxy (PAC) turned off"
  fi
  if /usr/sbin/networksetup -getproxyautodiscovery "$svc" 2>/dev/null | /usr/bin/grep -qi ': on'; then
    change -setproxyautodiscovery "$svc" off
    log "$svc: proxy auto-discovery turned off"
  fi
  if /usr/sbin/networksetup -getsocksfirewallproxy "$svc" 2>/dev/null | /usr/bin/grep -q '^Enabled: Yes'; then
    change -setsocksfirewallproxystate "$svc" off
    log "$svc: SOCKS proxy turned off"
  fi
}

# Turns off only the entries that point at the agent (127.0.0.1:<port>).
release() {
  local svc="$1" ours="Yes 127.0.0.1 $2" why="$3"
  if [ "$(proxy_of -getwebproxy "$svc")" = "$ours" ]; then
    change -setwebproxystate "$svc" off
    log "$svc: web proxy turned off ($why)"
  fi
  if [ "$(proxy_of -getsecurewebproxy "$svc")" = "$ours" ]; then
    change -setsecurewebproxystate "$svc" off
    log "$svc: secure web proxy turned off ($why)"
  fi
}

# machine.json is not usable: never leave our proxy on for anyone, then stop.
not_set_up() {
  local svc
  [ -z "$1" ] || log "$1"
  while IFS= read -r svc; do
    [ -n "$svc" ] || continue
    release "$svc" "$ARG_PORT" "no valid setup file"
  done <<EOF
$(services)
EOF
  exit 0
}

# Owned by root, not a link, and not writable by group or others (the agent checks the same).
root_owned() {
  local perm
  [ ! -L "$1" ] || return 1
  [ "$(/usr/bin/stat -f %u "$1")" = "0" ] || return 1
  perm="$(/usr/bin/stat -f %Lp "$1")"
  case "${perm: -2}" in
    *[2367]*) return 1 ;;
  esac
  return 0
}

# --- The setup marker: read with plutil, never executed ---------------------------------------

[ -d "$DIR" ] && [ -f "$MARKER" ] || not_set_up ""
root_owned "$DIR" || not_set_up "the LeadersKey folder is not owned by root or is writable by others"
root_owned "$MARKER" || not_set_up "machine.json is not owned by root or is writable by others"
VERSION="$(/usr/bin/plutil -extract version raw -o - "$MARKER" 2>/dev/null || true)"
USER_NAME="$(/usr/bin/plutil -extract user raw -o - "$MARKER" 2>/dev/null || true)"
PORT="$(/usr/bin/plutil -extract port raw -o - "$MARKER" 2>/dev/null || true)"
[ "$VERSION" = "1" ] || not_set_up "machine.json has an unknown version"
[[ "$USER_NAME" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$ ]] || not_set_up "machine.json has no valid user"
valid_port "$PORT" || not_set_up "machine.json has no valid port"
if [ "$PORT" != "$ARG_PORT" ]; then
  # An old LaunchDaemon with another port: our entries for that port go too.
  log "machine.json port $PORT differs from the LaunchDaemon's $ARG_PORT"
fi

CONSOLE="$(/usr/bin/stat -f %Su /dev/console 2>/dev/null || true)"

while IFS= read -r svc; do
  [ -n "$svc" ] || continue
  if [ "$CONSOLE" = "$USER_NAME" ]; then
    restrict "$svc" "$PORT"
  else
    release "$svc" "$PORT" "another account is on screen"
  fi
  if [ "$PORT" != "$ARG_PORT" ]; then release "$svc" "$ARG_PORT" "old port"; fi
done <<EOF
$(services)
EOF
