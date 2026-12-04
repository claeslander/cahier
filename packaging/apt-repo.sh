#!/bin/sh
# Build Cahier's APT repository from .deb files, signed, ready to be served as static files (GitHub Pages).
#
#   packaging/apt-repo.sh <folder with .deb files> <output folder> <signing key id>
#
# The key must be in the GnuPG keyring (GNUPGHOME). The output holds:
#   pool/main/c/cahier/*.deb
#   dists/stable/{InRelease,Release,Release.gpg} and main/binary-<arch>/Packages(.gz)
#   cahier-archive-keyring.gpg   the public key, which apt checks the repository with
#   install.sh                   the one-line installer (packaging/install.sh)
# Every version given stays installable, so people can go back to an earlier one.
set -eu

[ $# -eq 3 ] || { echo "usage: $0 <debs folder> <output folder> <signing key id>" >&2; exit 2; }
DEBS=$1
OUT=$2
KEY=$3
HERE=$(cd "$(dirname "$0")" && pwd)
command -v apt-ftparchive >/dev/null || { echo "apt-ftparchive is needed: sudo apt install apt-utils" >&2; exit 1; }
command -v dpkg-scanpackages >/dev/null || { echo "dpkg-scanpackages is needed: sudo apt install dpkg-dev" >&2; exit 1; }
ls "$DEBS"/*.deb >/dev/null 2>&1 || { echo "no .deb files in $DEBS" >&2; exit 1; }

# Two files with the same package and version would make apt's choice between them arbitrary.
DUP=$(for f in "$DEBS"/*.deb; do dpkg-deb -f "$f" Package Version | tr '\n' ' '; echo; done | sort | uniq -d)
[ -z "$DUP" ] || { echo "more than one .deb for: $DUP" >&2; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT/pool/main/c/cahier"
cp "$DEBS"/*.deb "$OUT/pool/main/c/cahier/"

cd "$OUT"
# Cahier is "Architecture: all"; apt looks for the index of the computer's own architecture, so every
# common one gets the same list.
ARCHS="amd64 arm64 armhf i386 ppc64el riscv64 s390x"
for arch in all $ARCHS; do
  dir="dists/stable/main/binary-$arch"
  mkdir -p "$dir"
  dpkg-scanpackages --multiversion pool /dev/null > "$dir/Packages" 2>/dev/null
  gzip -9nk "$dir/Packages"
done
[ -s dists/stable/main/binary-all/Packages ] || { echo "the package index came out empty" >&2; exit 1; }

apt-ftparchive \
  -o APT::FTPArchive::Release::Origin=Cahier \
  -o APT::FTPArchive::Release::Label=Cahier \
  -o APT::FTPArchive::Release::Suite=stable \
  -o APT::FTPArchive::Release::Codename=stable \
  -o APT::FTPArchive::Release::Components=main \
  -o "APT::FTPArchive::Release::Architectures=all $ARCHS" \
  -o APT::FTPArchive::Release::Description="Cahier, the notes app" \
  release dists/stable > dists/stable/Release
gpg --batch --yes --local-user "$KEY" --clearsign -o dists/stable/InRelease dists/stable/Release
gpg --batch --yes --local-user "$KEY" -abs -o dists/stable/Release.gpg dists/stable/Release
gpg --batch --yes --export "$KEY" > cahier-archive-keyring.gpg
cp "$HERE/install.sh" install.sh
printf '<!DOCTYPE html><meta charset="utf-8"><title>Cahier packages</title><p>Cahier'"'"'s APT repository. To install Cahier: <code>wget -qO- https://%s/install.sh | sh</code>, or see <a href="https://github.com/claeslander/debian-notes#install">the instructions</a>.</p>\n' \
  "claeslander.github.io/debian-notes" > index.html
echo "APT repository in $OUT: $(grep -c '^Package:' dists/stable/main/binary-all/Packages) package version(s)"
