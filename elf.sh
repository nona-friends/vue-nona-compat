#!/usr/bin/env bash
set -euxo pipefail
tag=v0.38.0
archive=nona-0.38.0-linux-x64.tar.gz
mkdir -p out/sdk
curl -fsSL --retry 3 "https://github.com/nona-friends/nona/releases/download/$tag/$archive" -o out/sdk.tgz
echo '809bdfa515a4336709f30374910bfe43659636896a3dbec13ae4551160c70da5  out/sdk.tgz' | sha256sum -c
tar xzf out/sdk.tgz -C out/sdk
compiler=$(find out/sdk -type f -name nona -print -quit)
"$compiler" --version
src=${1:-out/probe.js}
timeout 600 "$compiler" build "$src" -o out/native --target linux-x64
file out/native | grep 'ELF 64-bit'
if [[ "${2:-}" == gui ]]; then exit 0; fi
timeout 15 ./out/native | tee out/log
grep -Fx "${2:-PASS 2/4 unmounted=1}" out/log
