#!/bin/sh
# Installs Cahier from its APT repository, on Debian, Ubuntu and the distributions built on them:
#
#   wget -qO- https://claeslander.github.io/debian-notes/install.sh | sh
#
# It adds the repository's signing key and the repository itself (so updates come with the system's
# own), then installs the app. It asks for your password through sudo. To remove everything again:
#   sudo apt remove cahier && sudo rm /etc/apt/sources.list.d/cahier.sources /usr/share/keyrings/cahier-archive-keyring.gpg
set -eu

REPO=${CAHIER_REPO:-https://claeslander.github.io/debian-notes}  # another address only for testing
KEYRING=/usr/share/keyrings/cahier-archive-keyring.gpg
SOURCES=/etc/apt/sources.list.d/cahier.sources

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

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
echo "Adding Cahier's signing key..."
fetch "$REPO/cahier-archive-keyring.gpg" "$TMP"
$SUDO install -m 644 "$TMP" "$KEYRING"

echo "Adding Cahier's repository..."
printf 'Types: deb\nURIs: %s\nSuites: stable\nComponents: main\nSigned-By: %s\n' "$REPO" "$KEYRING" | $SUDO tee "$SOURCES" >/dev/null

echo "Installing Cahier..."
$SUDO apt-get update >/dev/null
$SUDO apt-get install -y cahier
echo "Done. Open Cahier from your app grid, or run: cahier"
