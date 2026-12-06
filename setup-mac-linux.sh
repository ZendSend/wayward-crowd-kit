#!/bin/sh
# Wayward crowd pack kit: easy setup (Mac/Linux). Needs Node.js from https://nodejs.org
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed. Get the LTS version from https://nodejs.org then run this again."; exit 1; }
node scripts/easy-setup.mjs
