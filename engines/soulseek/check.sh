#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v kotlinc >/dev/null || { echo 'Kotlin compiler not installed; skipping local compile.'; exit 2; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
kotlinc $(find src/main/kotlin src/test/kotlin -name '*.kt') -include-runtime -d "$tmp/check.jar"
java -jar "$tmp/check.jar"
