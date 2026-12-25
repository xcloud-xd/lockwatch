#!/usr/bin/env bash
set -euo pipefail

REPO="xcloud-xd/lockwatch"
REPO_URL="https://github.com/${REPO}.git"
TARBALL_URL="https://github.com/${REPO}/archive/refs/heads/main.tar.gz"

say() { printf '%s\n' "$*"; }
err() { printf 'lockwatch install: %s\n' "$*" >&2; }

if ! command -v npm >/dev/null 2>&1; then
  err "npm not found. Install Node.js (includes npm) first, then rerun."
  err "Manual install: git clone ${REPO_URL} && cd lockwatch && npm install -g ."
  exit 1
fi

tmp="$(mktemp -d 2>/dev/null || mktemp -d -t lockwatch-install)"
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT

if command -v git >/dev/null 2>&1; then
  say "Cloning ${REPO_URL}..."
  git clone --depth 1 "$REPO_URL" "$tmp/lockwatch"
  src="$tmp/lockwatch"
else
  if ! command -v curl >/dev/null 2>&1; then
    err "need git or curl to download source."
    exit 1
  fi
  if ! command -v tar >/dev/null 2>&1; then
    err "need tar to extract downloaded source."
    exit 1
  fi
  say "Downloading ${TARBALL_URL}..."
  mkdir -p "$tmp/src"
  curl -fsSL "$TARBALL_URL" -o "$tmp/lockwatch.tar.gz"
  tar -xzf "$tmp/lockwatch.tar.gz" -C "$tmp/src"
  src="$(find "$tmp/src" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
fi

if [ -z "${src:-}" ] || [ ! -d "$src" ]; then
  err "could not locate downloaded source."
  exit 1
fi

say "Installing lockwatch globally with npm..."
npm install -g "$src"
say "Done. Run: lockwatch --help"