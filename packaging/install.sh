#!/bin/sh
# Installs the newest Cahier, or updates to it, on Debian, Ubuntu and the distributions built on them:
#
#   wget -qO- https://github.com/claeslander/debian-notes/releases/latest/download/install.sh | sh
#
# It downloads the .deb of the latest GitHub release and installs it with apt, which brings the
# dependencies along. Run it again to update. It asks for your password through sudo.
# To remove Cahier: sudo apt remove cahier
set -eu

RELEASES=https://api.github.com/repos/claeslander/debian-notes/releases/latest

command -v apt-get >/dev/null || { echo "This installer is for Debian, Ubuntu and their relatives (it needs apt)." >&2; exit 1; }
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else
  command -v sudo >/dev/null || { echo "Run this as root, or install sudo first." >&2; exit 1; }
  SUDO=sudo
fi

fetch() {
  if command -v wget >/dev/null; then wget -qO "$2" "$1"
  elif command -v curl >/dev/null; then curl -fsSLo "$2" "$1"
  else echo "Needs wget or curl: sudo apt install wget" >&2; exit 1; fi
}

DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
chmod 755 "$DIR"  # apt reads the file as its own unprivileged user

# CAHIER_DEB_URL: another package address, only for testing this script.
URL=${CAHIER_DEB_URL:-}
if [ -z "$URL" ]; then
  echo "Looking up the newest Cahier..."
  fetch "$RELEASES" "$DIR/release.json"
  URL=$(sed -n 's/.*"browser_download_url": *"\([^"]*_all\.deb\)".*/\1/p' "$DIR/release.json" | head -n 1)
  [ -n "$URL" ] || { echo "The latest release has no .deb: see https://github.com/claeslander/debian-notes/releases" >&2; exit 1; }
fi

echo "Downloading ${URL##*/}..."
fetch "$URL" "$DIR/cahier.deb"
chmod 644 "$DIR/cahier.deb"

echo "Installing..."
$SUDO apt-get update >/dev/null
$SUDO apt-get install -y "$DIR/cahier.deb"
echo "Done. Open Cahier from your app grid, or run: cahier"
