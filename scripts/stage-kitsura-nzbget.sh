#!/usr/bin/env bash
# Run on build host only with a verified upstream Android executable and SHA-256.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
[[ $# = 3 || ( $# = 4 && $4 = --check-only ) ]] || { echo 'Usage: bash scripts/stage-kitsura-nzbget.sh ABI /path/to/nzbget SHA256 [--check-only]' >&2; exit 2; }
abi=$1; src=$2; digest=$3
case "$abi" in arm64-v8a) machine='AArch64'; interp='linker64';; armeabi-v7a) machine='ARM'; interp='linker';; x86_64) machine='Advanced Micro Devices X86-64'; interp='linker64';; *) echo 'Unsupported ABI' >&2; exit 2;; esac
[[ -f "$src" && "$digest" =~ ^[0-9a-fA-F]{64}$ ]] || exit 2
actual=$(sha256sum "$src" | cut -d' ' -f1)
[[ "${actual,,}" == "${digest,,}" ]] || { echo 'SHA256 mismatch' >&2; exit 1; }
LC_ALL=C readelf -h "$src" | grep -Eq "Machine:[[:space:]]+$machine$"
LC_ALL=C readelf -h "$src" | grep -Eq 'Type:[[:space:]]+DYN'
LC_ALL=C readelf -l "$src" | grep -Fq "Requesting program interpreter: /system/bin/$interp]"
# Reject incompatible LOAD alignment on 64-bit Android and non-system dependencies.
python3 - "$src" "$abi" <<'CHECK_ELF'
import re, subprocess, sys
p, abi = sys.argv[1:]
headers = subprocess.check_output(['readelf','-W','-l',p],text=True)
loads = [line.split() for line in headers.splitlines() if line.strip().startswith('LOAD ')]
if not loads: raise SystemExit('No ELF LOAD segments')
if abi in ('arm64-v8a','x86_64'):
    for row in loads:
        if int(row[-1],16)<16384 or (int(row[1],16)-int(row[2],16))%16384: raise SystemExit('Not 16 KiB page compatible')
dynamic = subprocess.check_output(['readelf','-W','-d',p],text=True)
allowed={'libc.so','libm.so','libdl.so','liblog.so','libandroid.so'}
needed=set(re.findall(r'\(NEEDED\).*?\[([^]]+)\]',dynamic))
if needed-allowed: raise SystemExit('Unpackaged dependencies: '+', '.join(sorted(needed-allowed)))
if '(RPATH)' in dynamic or '(RUNPATH)' in dynamic: raise SystemExit('Unexpected library search path')
CHECK_ELF
if [[ ${4:-} == --check-only ]]; then echo "ELF validation passed: $abi $src"; exit 0; fi
# Only stage the executable; a build must separately verify dependencies, 16KB page alignment and license obligations.
dest="modules/maglev-engine/android/src/main/jniLibs/$abi/libkitsura_nzbget.so"
install -D -m 755 "$src" "$dest"
printf 'Staged %s (%s). Do not distribute until dependency, license and device checks pass.\n' "$dest" "$actual"
