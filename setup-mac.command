#!/bin/sh
# Wayward crowd pack kit: easy setup (Mac). Double-click in Finder. Needs Node.js from https://nodejs.org
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed. Get the LTS version from https://nodejs.org then run this again."; read -r _; exit 1; }
node scripts/easy-setup.mjs
echo; echo "Press Enter to close."; read -r _
