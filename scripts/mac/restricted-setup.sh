#!/bin/bash
# Leaders Key: prepare a company MacBook for restricted mode (docs/RESTRICTED_MODE.md).
#
# Run ONCE per Mac, from an ADMIN account, with sudo:
#   sudo /bin/bash scripts/mac/restricted-setup.sh --user <short name>            (log only)
#   sudo /bin/bash scripts/mac/restricted-setup.sh --user <short name> --enforce  (blocking)
# Options: --port <1024-65535> (default 28100), --print (show what would happen, change nothing),
#          --yes (do not ask before each step).
#
# What it does (each step is explained and asked first):
#   1. Writes /Library/Application Support/LeadersKey/machine.json (owned by root): which macOS
#      account is restricted, the agent's port, and log-only or blocking. The agent restricts
#      nothing without this file. A standard user cannot create or change it.
#   2. Installs the proxy helper script next to it (owned by root).
#   3. Installs /Library/LaunchDaemons/com.leaderskey.proxyguard.plist: macOS runs the helper as
#      root every 15 seconds. While the employee's account is on screen, the helper points the
#      Mac's web proxies at the agent (127.0.0.1:<port>); for any other account (yours, the login
#      window) it turns that proxy off again.
#   4. Starts the helper.
# Undo everything with: sudo /bin/bash scripts/mac-unblock.sh
set -euo pipefail
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
umask 022

LABEL="com.leaderskey.proxyguard"
DIR="/Library/Application Support/LeadersKey"
MARKER="$DIR/machine.json"
GUARD="$DIR/proxy-guard.sh"
PLIST="/Library/LaunchDaemons/$LABEL.plist"
SCRIPT_DIR="$(cd "$(/usr/bin/dirname "$0")" && pwd)"

USER_NAME=""
PORT=28100
ENFORCE=0
PRINT=0
ASSUME_YES=0

die() {
  echo "Stopped: $*" >&2
  exit 1
}

usage() {
  /usr/bin/sed -n '2,12p' "$0"
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --user)
      [ $# -ge 2 ] || usage
      USER_NAME="$2"
      shift 2
      ;;
    --port)
      [ $# -ge 2 ] || usage
      PORT="$2"
      shift 2
      ;;
    --enforce)
      ENFORCE=1
      shift
      ;;
    --print)
      PRINT=1
      shift
      ;;
    --yes)
      ASSUME_YES=1
      shift
      ;;
    -h | --help) usage ;;
    *) usage ;;
  esac
done

# Runs a command, or only shows it with --print.
run() {
  if [ "$PRINT" -eq 1 ]; then
    printf '  would run:'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

confirm() {
  if [ "$ASSUME_YES" -eq 1 ] || [ "$PRINT" -eq 1 ]; then
    return 0
  fi
  printf '%s [y/N] ' "$1"
  local answer=""
  read -r answer </dev/tty || answer=""
  case "$answer" in
    y | Y | yes | YES) return 0 ;;
    *) return 1 ;;
  esac
}

# Writes a file owned by root:wheel with the given mode, replacing it in one step.
write_root_file() {
  local path="$1" mode="$2" content="$3"
  if [ "$PRINT" -eq 1 ]; then
    echo "  would write $path (root:wheel, $mode):"
    printf '%s\n' "$content" | /usr/bin/sed 's/^/    /'
    return 0
  fi
  local tmp
  tmp="$(/usr/bin/mktemp "$path.XXXXXX")"
  printf '%s\n' "$content" >"$tmp"
  /usr/sbin/chown root:wheel "$tmp"
  /bin/chmod "$mode" "$tmp"
  /bin/mv -f "$tmp" "$path"
}

# --- Checks: refuse anything that could lock out the wrong account ----------------------------

[ "$(/usr/bin/uname -s)" = "Darwin" ] || die "this script is for macOS only."
if [ "$PRINT" -eq 0 ] && [ "$(/usr/bin/id -u)" -ne 0 ]; then
  die "run it with sudo from an admin account (or add --print to only see the steps)."
fi
[ -n "$USER_NAME" ] || usage
[[ "$USER_NAME" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$ ]] || die "'$USER_NAME' is not a macOS short name."
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65535 ] ||
  die "the port must be a number from 1024 to 65535."
/usr/bin/id "$USER_NAME" >/dev/null 2>&1 || die "there is no macOS account named '$USER_NAME'."
# The account's exact short name (as the console reports it), whatever capitals were typed.
USER_NAME="$(/usr/bin/id -un "$USER_NAME")"
[[ "$USER_NAME" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$ ]] || die "'$USER_NAME' is not a macOS short name."
[ "$USER_NAME" != "root" ] || die "root cannot be the restricted account."
[ "$(/usr/bin/id -u "$USER_NAME")" -ge 500 ] || die "'$USER_NAME' is a system account."
[ "$USER_NAME" != "${SUDO_USER:-}" ] ||
  die "'$USER_NAME' is the admin running this script. Restrict the employee's STANDARD account."
if /usr/sbin/dseditgroup -o checkmember -m "$USER_NAME" admin >/dev/null 2>&1; then
  die "'$USER_NAME' is an administrator. Restricted mode needs a STANDARD account (System Settings > Users & Groups)."
fi
SOURCE="$SCRIPT_DIR/proxy-guard.sh"
[ -f "$SOURCE" ] && [ ! -L "$SOURCE" ] || die "proxy-guard.sh is missing next to this script."
[ ! -L "$DIR" ] || die "$DIR is a link; remove it first."

# The helper will run as root: nobody but root or you may be able to change or swap it.
safe_source() {
  local owner perm
  owner="$(/usr/bin/stat -f %Su "$1")"
  [ "$owner" = "root" ] || [ "$owner" = "${SUDO_USER:-root}" ] || return 1
  perm="$(/usr/bin/stat -f %Lp "$1")"
  case "${perm: -2}" in
    *[2367]*) return 1 ;;
  esac
  return 0
}
safe_source "$SOURCE" && safe_source "$SCRIPT_DIR" ||
  die "proxy-guard.sh or its folder can be changed by other accounts. Copy the scripts folder into your own admin home folder and run it from there."

if /usr/sbin/sysadminctl -guestAccount status 2>&1 | /usr/bin/grep -qi 'enabled'; then
  echo "Note: the Guest account is on. A guest login is not restricted; turn it off with"
  echo "      sudo /usr/sbin/sysadminctl -guestAccount off"
  echo
fi

if [ "$ENFORCE" -eq 1 ]; then DRY_RUN=false; else DRY_RUN=true; fi
NOW="$(/bin/date -u +%Y-%m-%dT%H:%M:%SZ)"

echo "Leaders Key restricted mode setup"
echo "  Restricted macOS account: $USER_NAME"
echo "  Agent port:               $PORT"
if [ "$ENFORCE" -eq 1 ]; then
  echo "  Mode on this Mac:         BLOCKING when the owner sets Access rules to On"
else
  echo "  Mode on this Mac:         LOG ONLY (nothing is blocked; add --enforce later)"
fi
[ "$PRINT" -eq 0 ] || echo "  (--print: nothing is changed)"
echo

# --- 1. The setup marker -----------------------------------------------------------------------

echo "Step 1: write $MARKER"
echo "  The agent reads it to know this Mac and this account are restricted. Owned by root."
if confirm "Write the setup file?"; then
  run /bin/mkdir -p "$DIR"
  run /usr/sbin/chown root:wheel "$DIR"
  run /bin/chmod 755 "$DIR"
  write_root_file "$MARKER" 644 \
    "{\"version\":1,\"user\":\"$USER_NAME\",\"port\":$PORT,\"dryRun\":$DRY_RUN,\"setupAt\":\"$NOW\"}"
else
  die "nothing was changed."
fi

# --- 2. The proxy helper ----------------------------------------------------------------------

echo "Step 2: install the proxy helper as $GUARD"
echo "  A small script, owned by root, that sets the web proxy (see the top of proxy-guard.sh)."
if confirm "Install the helper?"; then
  if [ "$PRINT" -eq 1 ]; then
    echo "  would copy $SOURCE to $GUARD (root:wheel, 755)"
  else
    # A new file renamed into place: never writes through an existing file or link.
    TMP_GUARD="$(/usr/bin/mktemp "$GUARD.XXXXXX")"
    /bin/cp "$SOURCE" "$TMP_GUARD"
    /usr/sbin/chown root:wheel "$TMP_GUARD"
    /bin/chmod 755 "$TMP_GUARD"
    /bin/mv -f "$TMP_GUARD" "$GUARD"
  fi
else
  die "stopped after step 1. Run sudo /bin/bash scripts/mac-unblock.sh to undo it."
fi

# --- 3. The LaunchDaemon ----------------------------------------------------------------------

echo "Step 3: install $PLIST"
echo "  macOS runs the helper as root every 15 seconds and when network settings change."
if confirm "Install the LaunchDaemon?"; then
  write_root_file "$PLIST" 644 "<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">
<plist version=\"1.0\">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$GUARD</string>
    <string>--port</string>
    <string>$PORT</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>StartInterval</key>
  <integer>15</integer>
  <key>WatchPaths</key>
  <array>
    <string>/Library/Preferences/SystemConfiguration</string>
  </array>
</dict>
</plist>"
  run /usr/bin/plutil -lint "$PLIST"
else
  die "stopped after step 2. Run sudo /bin/bash scripts/mac-unblock.sh to undo it."
fi

# --- 4. Start it ------------------------------------------------------------------------------

echo "Step 4: start the helper"
if confirm "Start it now?"; then
  # Replaces an older copy when the setup is run again (e.g. with --enforce).
  run /bin/launchctl bootout "system/$LABEL" 2>/dev/null || true
  run /bin/launchctl bootstrap system "$PLIST"
  run /bin/launchctl enable "system/$LABEL"
else
  die "stopped after step 3. Run sudo /bin/bash scripts/mac-unblock.sh to undo it."
fi

echo
echo "Done. Check it (docs/RESTRICTED_MODE.md, 'Verify'):"
echo "  1. Log in as $USER_NAME, open the Leaders Key agent and sign in."
echo "  2. In Terminal (as $USER_NAME): /usr/sbin/scutil --proxy"
echo "     shows HTTPEnable 1, HTTPProxy 127.0.0.1, HTTPPort $PORT (same for HTTPS)."
echo "  3. As $USER_NAME: /usr/bin/curl -I -x http://127.0.0.1:$PORT https://github.com"
echo "  4. Your admin account browses normally (the helper turns the proxy off for you)."
echo "Emergency: sudo /bin/bash scripts/mac-unblock.sh"
