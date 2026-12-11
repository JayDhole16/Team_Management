#!/bin/bash
# Leaders Key Agent installer for macOS. Served by the Leaders Key server, which fills in its
# address below. Run it in Terminal:
#
#   curl -fsSL __LK_SERVER_URL__/install-mac.sh | bash
#
# What it does (ARCHITECTURE section 11, no paid Apple account):
#   1. downloads the agent for this Mac (Apple silicon or Intel) with curl and checks its SHA-256;
#   2. copies it to /Applications (asks for your Mac password only if that folder needs it);
#   3. removes the download-quarantine flag and signs the app on this Mac ("ad-hoc"), so macOS
#      opens it without the "cannot be opened" warning;
#   4. opens the agent.
# Install when you are not working (after End day): a running agent is closed first.
set -euo pipefail

SERVER="__LK_SERVER_URL__"
APP_NAME="Leaders Key Agent"
APP_DIR="/Applications/${APP_NAME}.app"

fail() {
  echo "Install failed: $1" >&2
  exit 1
}

[ "$(uname -s)" = "Darwin" ] || fail "this script is for macOS. Windows users: see ${SERVER}/downloads"

case "$(uname -m)" in
  arm64) ARCH="arm64" ;;
  x86_64) ARCH="x64" ;;
  *) fail "unknown processor $(uname -m)" ;;
esac

echo "Looking for the Leaders Key Agent for this Mac (${ARCH})..."
LIST="$(curl -fsSL "${SERVER}/api/v1/downloads")" || fail "could not reach ${SERVER}"
FILE="$(printf '%s' "$LIST" | grep -oE "Leaders-Key-Agent-[0-9]+\.[0-9]+\.[0-9]+-mac-${ARCH}\.zip" | head -n 1 || true)"
[ -n "$FILE" ] || fail "no Mac (${ARCH}) download is published yet. Ask the owner."

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading ${FILE}..."
curl -fSL --progress-bar "${SERVER}/downloads/files/${FILE}" -o "${TMP}/${FILE}" || fail "download failed"
EXPECTED="$(curl -fsSL "${SERVER}/downloads/files/${FILE}.sha256" | awk '{print $1}')"
ACTUAL="$(shasum -a 256 "${TMP}/${FILE}" | awk '{print $1}')"
[ -n "$EXPECTED" ] && [ "$EXPECTED" = "$ACTUAL" ] || fail "the download is damaged (checksum differs). Try again."

/usr/bin/ditto -x -k "${TMP}/${FILE}" "${TMP}/app"
[ -d "${TMP}/app/${APP_NAME}.app" ] || fail "the download does not contain ${APP_NAME}.app"

if pgrep -xq "$APP_NAME"; then
  echo "Closing the running agent..."
  osascript -e "quit app \"${APP_NAME}\"" >/dev/null 2>&1 || true
  sleep 3
  pkill -x "$APP_NAME" >/dev/null 2>&1 || true
  sleep 1
fi

SUDO=""
if [ ! -w /Applications ] || { [ -e "$APP_DIR" ] && [ ! -w "$APP_DIR" ]; }; then
  echo "Your Mac password is needed to install into /Applications."
  SUDO="sudo"
fi

echo "Installing to ${APP_DIR}..."
$SUDO rm -rf "$APP_DIR"
$SUDO /usr/bin/ditto "${TMP}/app/${APP_NAME}.app" "$APP_DIR"
$SUDO /usr/bin/xattr -dr com.apple.quarantine "$APP_DIR" 2>/dev/null || true
$SUDO /usr/bin/codesign --force --deep --sign - "$APP_DIR" >/dev/null 2>&1 || fail "could not sign the app on this Mac"

if /usr/bin/xattr -l "$APP_DIR" 2>/dev/null | grep -q com.apple.quarantine; then
  echo "Note: macOS still marks the app as downloaded. If it does not open, run:"
  echo "  xattr -cr \"${APP_DIR}\""
fi

echo "Done. Opening ${APP_NAME}..."
open "$APP_DIR" || true
echo "Allow the camera when macOS asks (System Settings > Privacy & Security > Camera)."
