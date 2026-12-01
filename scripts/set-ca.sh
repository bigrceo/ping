#!/bin/bash
# Put the $PING CA in the footer, deploy, commit:  scripts/set-ca.sh 0x<token>
set -e; cd "$(dirname "$0")/.."
CA="$1"; [[ "$CA" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "bad CA: $CA"; exit 1; }
sed -i '' "s/ca:'[^']*'/ca:'$CA'/" public/brand.js
npm run deploy 2>&1 | grep -E "https|ERROR"
git add public/brand.js && git commit -qm "Set \$PING CA $CA" && (git push -q 2>/dev/null || true) && echo done
