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
# Capture complete readelf output before testing; grep -q in a pipefail pipeline
# can falsely fail when readelf receives SIGPIPE.
header=$(LC_ALL=C readelf -W -h "$src")
program=$(LC_ALL=C readelf -W -l "$src")
printf '%s\n' "$header" | grep -E 'Class:|Machine:|Type:' >&2
printf '%s\n' "$program" | grep -E 'INTERP|Requesting program interpreter|LOAD ' >&2 || true
fail() { printf 'ELF rejection (%s): %s\n' "$src" "$1" >&2; exit 1; }
[[ "$header" =~ Machine:[[:space:]]+$machine[[:space:]] ]] || fail 'Wrong machine'
# A static ET_EXEC is launched by the kernel, not the Android dynamic linker.
# Accept it for structural validation only when no interpreter or dynamic segment exists.
if [[ "$header" =~ Type:[[:space:]]+EXEC ]]; then
    if grep -Eq '^[[:space:]]*(INTERP|DYNAMIC)[[:space:]]' <<< "$program"; then
        fail 'ET_EXEC must be fully static (no INTERP or DYNAMIC segment)'
    fi
    echo 'ELF mode: static ET_EXEC; Android execution and fixed-address mapping unverified' >&2
elif [[ "$header" =~ Type:[[:space:]]+DYN ]]; then
    [[ "$program" == *"Requesting program interpreter: /system/bin/$interp]"* ]] || fail 'Missing or unexpected Android dynamic interpreter'
else
    fail 'Unsupported ELF executable type'
fi
# Reject incompatible LOAD alignment on 64-bit Android and non-system dependencies.
python3 - "$src" "$abi" <<'CHECK_ELF'
import re, subprocess, sys
p, abi = sys.argv[1:]
headers = subprocess.check_output(['readelf','-W','-l',p],text=True)
loads = [line.split() for line in headers.splitlines() if line.strip().startswith('LOAD ')]
if not loads: raise SystemExit('No ELF LOAD segments')
header = subprocess.check_output(['readelf','-W','-h',p],text=True)
entry = int(re.search(r'Entry point address:\s*(0x[0-9a-fA-F]+)',header).group(1),16)
if not any('E' in ''.join(row[6:-1]) and int(row[2],16)<=entry<int(row[2],16)+int(row[4],16) for row in loads):
    raise SystemExit('Entry point is not in an executable file-backed LOAD segment')
if abi in ('arm64-v8a','x86_64'):
    for row in loads:
        if int(row[-1],16)<16384 or (int(row[1],16)-int(row[2],16))%16384: raise SystemExit('Not 16 KiB page compatible')
dynamic = subprocess.check_output(['readelf','-W','-d',p],text=True)
allowed={'libc.so','libm.so','libdl.so','liblog.so','libandroid.so'}
needed=set(re.findall(r'\(NEEDED\).*?\[([^]]+)\]',dynamic))
print('ELF dependencies: '+(', '.join(sorted(needed)) or '(none)'), file=sys.stderr)
if re.search(r'Type:\s+EXEC',header) and needed: raise SystemExit('Static executable has dynamic dependencies')
if needed-allowed: raise SystemExit('Unpackaged dependencies: '+', '.join(sorted(needed-allowed)))
if '(RPATH)' in dynamic or '(RUNPATH)' in dynamic: raise SystemExit('Unexpected library search path')
CHECK_ELF
if [[ ${4:-} == --check-only ]]; then echo "ELF validation passed: $abi $src"; exit 0; fi
# Only stage the executable; a build must separately verify dependencies, 16KB page alignment and license obligations.
dest="modules/maglev-engine/android/src/main/jniLibs/$abi/libkitsura_nzbget.so"
install -D -m 755 "$src" "$dest"
printf 'Staged %s (%s). Do not distribute until dependency, license and device checks pass.\n' "$dest" "$actual"
