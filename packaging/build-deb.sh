#!/bin/sh
# Build dist/cahier_<version>_all.deb from the source tree, through Meson.
# A stopgap until the release phase adds a real Debian source package (debian/).
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(sed -n 's/^__version__ = "\(.*\)"/\1/p' "$ROOT/src/cahier/__init__.py")
PKG=cahier
command -v meson >/dev/null || { echo "Meson is needed: sudo apt install meson" >&2; exit 1; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
STAGE="$WORK/stage"

meson setup "$WORK/build" "$ROOT" --prefix=/usr >/dev/null
DESTDIR="$STAGE" meson install -C "$WORK/build" --quiet
find "$STAGE" -name '__pycache__' -prune -exec rm -rf {} +

install -d "$STAGE/DEBIAN" "$STAGE/usr/share/doc/$PKG"
{
  echo "Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/"
  echo "Upstream-Name: $PKG"
  echo ""
  echo "Files: *"
  echo "Copyright: 2026 Lander Claes"
  echo "License: MIT"
  sed 's/^/ /; s/^ $/ ./' "$ROOT/LICENSE"
  echo ""
  echo "Files: usr/share/cahier/cahier/web/vendor/katex/*"
  echo "Copyright: Khan Academy and other contributors"
  echo "License: MIT"
  sed 's/^/ /; s/^ $/ ./' "$ROOT/src/cahier/web/vendor/katex/LICENSE"
} > "$STAGE/usr/share/doc/$PKG/copyright"
printf '%s (%s) unstable; urgency=low\n\n  * Release %s.\n\n -- Lander Claes <183724844+claeslander@users.noreply.github.com>  %s\n' \
  "$PKG" "$VERSION" "$VERSION" "$(date -R)" | gzip -9n > "$STAGE/usr/share/doc/$PKG/changelog.Debian.gz"

SIZE=$(du -sk "$STAGE/usr" | cut -f1)
cat > "$STAGE/DEBIAN/control" <<CONTROL
Package: $PKG
Version: $VERSION
Section: editors
Priority: optional
Architecture: all
Depends: python3 (>= 3.10), python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, librsvg2-common
Recommends: hunspell-en-us | hunspell-dictionary, fonts-inter, gstreamer1.0-plugins-good
Installed-Size: $SIZE
Maintainer: Lander Claes <183724844+claeslander@users.noreply.github.com>
Homepage: https://github.com/claeslander/debian-notes
Description: fast, private notes app with plugins
 Cahier keeps your notes on your computer, in a calm three-pane layout:
 folders, a list of notes and a rich editor with titles, headings, lists,
 checklists, tables, photos, attachments and sketches. It has pinned notes,
 hashtags, search, password-locked notes, version history, Recently Deleted,
 dark mode and export to PDF, HTML and Markdown. Plugins add more.
CONTROL

find "$STAGE" -type d -exec chmod 755 {} +
find "$STAGE/usr/share" -type f -exec chmod 644 {} +

mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/${PKG}_${VERSION}_all.deb"
dpkg-deb --root-owner-group --build "$STAGE" "$OUT"
echo "Built $OUT"
