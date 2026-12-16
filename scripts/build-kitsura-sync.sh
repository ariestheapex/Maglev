#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
ndk=${ANDROID_NDK_HOME:-${ANDROID_HOME:?}/ndk/27.1.12297006}
llvm="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin"
export CC="$llvm/aarch64-linux-android24-clang" CXX="$llvm/aarch64-linux-android24-clang++"
export GOOS=android GOARCH=arm64 CGO_ENABLED=1 GOTOOLCHAIN=auto
out="$root/modules/maglev-engine/android/src/main/jniLibs/arm64-v8a"
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
build() (
  name=$1 repo=$2 tag=$3 pkg=$4
  git clone --depth 1 --branch "$tag" "https://github.com/$repo.git" "$work/$name" || exit 1
  cd "$work/$name" || exit 1
  if [[ "$name" == syncthing ]]; then
    env -u CC -u CXX GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go run build.go assets || exit 1
  fi

  git rev-parse HEAD
  go build -mod=readonly -trimpath -buildmode=pie -ldflags='-s -w -linkmode=external -extldflags=-Wl,-z,max-page-size=16384' -o "$work/$name.bin" "$pkg" || exit 1
  "$llvm/llvm-readelf" -h "$work/$name.bin" | grep -E 'Machine:.*AArch64' || exit 1
  "$llvm/llvm-readelf" -lW "$work/$name.bin" > "$work/$name.elf" || exit 1
  grep -F '/system/bin/linker64' "$work/$name.elf" || exit 1
  awk '$1=="LOAD" {n++; if ($NF!="0x4000") bad=1} END {exit !(n&&!bad)}' "$work/$name.elf" || exit 1
  install -m 755 "$work/$name.bin" "$out/libkitsura_$name.so"
)
failed=0
build syncthing syncthing/syncthing v2.2.0 ./cmd/syncthing || failed=1
build rclone rclone/rclone v1.76.1 . || failed=1
exit "$failed"
