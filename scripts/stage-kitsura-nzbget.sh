#!/usr/bin/env bash
# Run on build host only with a verified upstream Android executable and SHA-256.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ $# = 3 ]] || { echo 'Usage: bash scripts/stage-kitsura-nzbget.sh ABI /path/to/nzbget SHA256' >&2; exit 2; }
abi=$1; src=$2; digest=$3
case "$abi" in arm64-v8a) machine='AArch64'; interp='linker64';; armeabi-v7a) machine='ARM'; interp='linker';; x86_64) machine='Advanced Micro Devices X86-64'; interp='linker64';; *) echo 'Unsupported ABI' >&2; exit 2;; esac
[[ -f "$src" && "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || exit 2
actual=$(sha256sum "$src" | cut -d' ' -f1)
[[ "${actual,,}" == "${digest,,}" ]] || { echo 'SHA256 mismatch' >&2; exit 1; }
LC_ALL=C readelf -h "$src" | grep -Eq "Machine:[[:space:]]+$machine$"
LC_ALL=C readelf -h "$src" | grep -Eq 'Type:[[:space:]]+DYN'
LC_ALL=C readelf -l "$src" | grep -Fq "Requesting program interpreter: /system/bin/$interp]"
# Only stage the executable; a build must separately verify dependencies, 16KB page alignment and license obligations.
dest="modules/maglev-engine/android/src/main/jniLibs/$abi/libkitsura_nzbget.so"
install -D -m 755 "$src" "$dest"
printf 'Staged %s (%s). Do not distribute until dependency, license and device checks pass.\n' "$dest" "$actual"
