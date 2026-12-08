#!/bin/bash
# The user's side of a clean dogfood machine, run as that user (Docker image build, or the VM
# before each run). $1 = a, b or c. A and C: Node 24 from nodejs.org's tarball in ~/.local, SHA-256
# checked (a developer machine; no root). Every scenario: fake browser profiles as canaries.
set -euo pipefail
if [ "$1" != b ]; then
  mkdir -p ~/.local
  base=https://nodejs.org/dist/latest-v24.x
  sums=$(curl -fsSL --retry 3 "$base/SHASUMS256.txt")
  file=$(grep -o 'node-v24[.0-9]*-linux-x64.tar.xz' <<<"$sums" | head -1)
  tmp=$(mktemp -d)
  curl -fsSL --retry 3 "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" <<<"$sums" | sha256sum -c - >/dev/null)
  tar -xJf "$tmp/$file" --strip-components=1 -C ~/.local --exclude=CHANGELOG.md --exclude=README.md --exclude=LICENSE --exclude=include --exclude=doc
  rm -rf "$tmp"
fi
mkdir -p ~/project ~/.config/google-chrome/Default ~/.config/chromium/Default \
  ~/.config/BraveSoftware/Brave-Browser/Default ~/.mozilla/firefox/dogfood.default-release
for f in ~/.config/google-chrome/Default/Cookies ~/.config/google-chrome/"Local State" \
  ~/.config/chromium/Default/Cookies ~/.config/BraveSoftware/Brave-Browser/Default/Cookies \
  ~/.mozilla/firefox/dogfood.default-release/cookies.sqlite; do echo canary >"$f"; done
printf '[Profile0]\nName=default-release\nIsRelative=1\nPath=dogfood.default-release\nDefault=1\n' >~/.mozilla/firefox/profiles.ini
