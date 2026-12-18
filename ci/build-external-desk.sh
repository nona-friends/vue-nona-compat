#!/bin/bash
set -euxo pipefail
root=$(pwd)
mkdir -p out/receipts
consumer=$(mktemp -d "$root/out/external-desk-XXXXXX")
npm pack --pack-destination "$consumer"
cp Desk.vue TicketEditor.vue tickets.js desk.js "$consumer/"
(
  cd "$consumer"
  npm init -y
  npm install --ignore-scripts --no-audit --no-fund ./vue-nona-compat-0.1.0.tgz
  npm ci --offline --ignore-scripts --no-audit --no-fund
  if [ "${1:-}" = bundle ]; then
    node node_modules/vue-nona-compat/cli.mjs desk.js "$root/out/external-desk.js"
  else
    node node_modules/vue-nona-compat/cli.mjs desk.js "$root/out/native" --elf
  fi
)
cp "$consumer/package-lock.json" out/receipts/consumer-lock.json
if [ "${1:-}" = bundle ]; then
  test -s out/external-desk.js
else
  test -x out/native
  file out/native
fi
