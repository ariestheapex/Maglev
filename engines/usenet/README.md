# Kitsura local NZBGet source checkpoint

The application uses the official NZBGet Android executable as a child process from Android's installed nativeLibraryDir, never from writable app storage. Android 8+ is required for the prototype. The existing Expo native module registration is extended; the existing legacy native library extraction setting must be retained. No executable is included in this source patch. The UI explicitly reports its absence.

## Packaging gate (before an APK build)

Obtain an upstream Android executable for the target ABI from https://github.com/nzbgetcom/nzbget/releases or build it from the corresponding source. Verify its checksum from a trusted independent upstream record. Stage using `bash scripts/stage-kitsura-nzbget.sh arm64-v8a /path/to/nzbget SHA256`. Repeat for other supported ABIs. This script checks SHA256, ELF machine, PIE type and Android interpreter; it does not establish source provenance, all shared library dependencies, or 16 KB ELF alignment. Inspect dependencies and alignment, package matching dependencies as needed, preserve the upstream license and complete corresponding source/build instructions for redistribution. Do not ship before satisfying these checks. No executable is fetched or run by the source patch installer.

## Scope

Single TLS NNTP provider; system trust store exported to private PEM; random loopback control port and authentication; private no-backup configuration and queue; stop uses shutdown RPC with process termination fallback. Provider credentials are temporarily written in plaintext to the private configuration required by NZBGet; the config is removed after successful startup and on clean stop. Abrupt termination during startup can leave it behind. Reload/config editing is not supported. Do not claim encrypted provider credential storage. No foreground service or automatic restart, no network policy integration, no multi-provider configuration, no public export or unified transfer integration yet. Queue persistence/resume and PAR2 behavior depend on the embedded engine and are untested. Unpack is disabled until archive helper packaging and extraction safety are verified. Search results support only same-origin HTTPS NZB links with no redirects; local import accepts bounded UTF-8 NZB files without DTD/entity declarations. Some legitimate NZBs with DOCTYPE are rejected for now.

## Validation gate

On real Android: confirm executable location, SELinux permissions, dependency loading, 16 KB compatibility, TLS verification including bad cert rejection, no public control socket, authenticated RPC version, local NZB import, same-origin search enqueue, pause/resume/delete, shutdown, process lifecycle and queue restart. Use content you are authorized to download. Check app backgrounding, low storage, network policy, and abrupt termination before release. No Android runtime validation is implied by this source patch.

API: https://nzbget.com/documentation/api/append/ ; https://nzbget.com/documentation/api/editqueue/ ; https://nzbget.com/documentation/api/listgroups/ ; https://nzbget.com/documentation/api/status/ . Target maintained NZBGet 26.x append signature; verify against selected pinned release.
