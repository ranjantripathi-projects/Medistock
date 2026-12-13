#!/usr/bin/env bash
# MediStock one-step setup for Mac and Linux:  bash setup.sh you@example.com
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org, then run: bash setup.sh"
  exit 1
fi
ADMIN="$1"
if [ -z "$ADMIN" ]; then read -r -p "Your email (for the Admin menu): " ADMIN; fi
exec node scripts/setup.js --admin "$ADMIN" --demo --start
