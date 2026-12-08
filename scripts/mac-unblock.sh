#!/bin/bash
# Leaders Key EMERGENCY UNBLOCK (docs/RESTRICTED_MODE.md, "Emergencies").
# Removes restricted mode from this Mac completely. Works with the agent broken or uninstalled.
#
#   sudo /bin/bash scripts/mac-unblock.sh          asks once, then does everything
#   sudo /bin/bash scripts/mac-unblock.sh --yes    no question
#   /bin/bash scripts/mac-unblock.sh --print       shows the steps, changes nothing
#   /bin/bash scripts/mac-unblock.sh --own         an employee's own Mac (Phase 10b): only
#                                                  turns off proxies set to 127.0.0.1:28100
#
# Steps (company MacBook):
#   1. Stops the proxy helper and deletes /Library/LaunchDaemons/com.leaderskey.proxyguard.plist.
#   2. Turns off the web and secure web proxy and clears the bypass list on EVERY network service.
#   3. Deletes "/Library/Application Support/LeadersKey" (machine.json, the helper) and
#      /Library/Logs/LeadersKey.
# Within about 5 seconds the agent stops all blocking (no setup file) and reports "setup
# removed" to the owner: that alert is expected after running this.
# The proxy settings are shown before and after (/usr/sbin/scutil --proxy).
# It does not bring back automatic proxy (PAC), auto-discovery or SOCKS settings the Mac had
# before the setup (the setup turns them off); set those again by hand if they were used.
set -euo pipefail
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH

LABEL="com.leaderskey.proxyguard"
PLIST="/Library/LaunchDaemons/com.leaderskey.proxyguard.plist"

PRINT=0
ASSUME_YES=0
OWN=0
OWN_PORT=28100
while [ $# -gt 0 ]; do
  case "$1" in
    --print) PRINT=1 ;;
    --yes) ASSUME_YES=1 ;;
    --own) OWN=1 ;;
    *)
      /usr/bin/sed -n '2,9p' "$0"
      exit 2
      ;;
  esac
  shift
done

run() {
  if [ "$PRINT" -eq 1 ]; then
    printf '  would run:'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@" || echo "  (did not work, continuing): $1"
  fi
}

[ "$(/usr/bin/uname -s)" = "Darwin" ] || {
  echo "This script is for macOS only." >&2
  exit 1
}

if [ "$OWN" -eq 1 ]; then
  # An own Mac has no root helper or setup files: the agent changed the web proxies as the
  # employee, and only those are turned off (any other proxy setting is left alone).
  echo "Proxy settings now:"
  /usr/sbin/scutil --proxy || true
  SERVICES="$(/usr/sbin/networksetup -listallnetworkservices 2>/dev/null | /usr/bin/tail -n +2 | /usr/bin/sed 's/^\*//' || true)"
  while IFS= read -r svc; do
    [ -n "$svc" ] || continue
    for kind in web secureweb; do
      current="$(/usr/sbin/networksetup "-get${kind}proxy" "$svc" 2>/dev/null || true)"
      if printf '%s\n' "$current" | /usr/bin/grep -q '^Enabled: Yes' &&
        printf '%s\n' "$current" | /usr/bin/grep -qx 'Server: 127.0.0.1' &&
        printf '%s\n' "$current" | /usr/bin/grep -qx "Port: $OWN_PORT"; then
        echo "  $svc: the $kind proxy points at the agent"
        run /usr/sbin/networksetup "-set${kind}proxystate" "$svc" off
      fi
    done
  done <<EOF
$SERVICES
EOF
  echo "Done. If macOS said an admin is needed, run it again with sudo from an admin account."
  exit 0
fi

if [ "$PRINT" -eq 0 ] && [ "$(/usr/bin/id -u)" -ne 0 ]; then
  echo "Run it with sudo from an admin account (or add --print to only see the steps)." >&2
  exit 1
fi

echo "Proxy settings now:"
/usr/sbin/scutil --proxy || true
echo

if [ "$PRINT" -eq 0 ] && [ "$ASSUME_YES" -eq 0 ]; then
  printf 'Remove Leaders Key restricted mode from this Mac? [y/N] '
  answer=""
  read -r answer </dev/tty || answer=""
  case "$answer" in
    y | Y | yes | YES) ;;
    *)
      echo "Nothing was changed."
      exit 1
      ;;
  esac
fi

echo "Step 1: stop and remove the proxy helper"
run /bin/launchctl bootout "system/$LABEL"
run /bin/rm -f "$PLIST"

echo "Step 2: turn off the web proxies on every network service"
SERVICES="$(/usr/sbin/networksetup -listallnetworkservices 2>/dev/null | /usr/bin/tail -n +2 | /usr/bin/sed 's/^\*//' || true)"
while IFS= read -r svc; do
  [ -n "$svc" ] || continue
  echo "  $svc"
  run /usr/sbin/networksetup -setwebproxystate "$svc" off
  run /usr/sbin/networksetup -setsecurewebproxystate "$svc" off
  run /usr/sbin/networksetup -setproxybypassdomains "$svc" Empty
done <<EOF
$SERVICES
EOF

echo "Step 3: delete the setup files and logs"
run /bin/rm -rf "/Library/Application Support/LeadersKey"
run /bin/rm -rf "/Library/Logs/LeadersKey"

echo
echo "Proxy settings after:"
/usr/sbin/scutil --proxy || true
echo
echo "Done. Websites work again. The agent now says 'Restricted mode: not used on this computer'"
echo "and the owner gets a 'setup removed' alert (expected)."
