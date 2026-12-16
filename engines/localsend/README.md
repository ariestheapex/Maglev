# Kitsura direct LAN sender (experimental)

Implements outgoing LocalSend v2 HTTPS prepare-upload, upload and best-effort cancel, with a persistent Android Keystore client identity, explicit private IPv4 receiver, certificate SHA-256 pin and optional receiver PIN. Specification: https://github.com/localsend/protocol/blob/main/README.md . No external LocalSend binary or code is bundled. This is not a full LocalSend client. Receiver interoperability has not been tested. No discovery, inbound listener, background service, IPv6 or retry/resume. Files are copied into app-private cache, SHA-256 hashed, and limited to 100 files and 2 GiB total. Interrupted app processes can leave cached staging files. Do not use sensitive files until on-device tests pass.

Obtain the receiver certificate SHA-256 fingerprint from a trusted device/receiver configuration; for example on a trusted receiver-side computer with OpenSSL: `openssl s_client -connect 192.168.1.10:53317 </dev/null 2>/dev/null | openssl x509 -noout -fingerprint -sha256`. Substitute actual receiver IP/port. A fingerprint obtained over an untrusted network alone does not authenticate the receiver. Some mutually authenticated receivers require a client certificate to complete the handshake; use their local certificate or logs instead. The sender refuses invalid, expired or mismatched certificates and does not follow redirects or downgrade to HTTP.

## Test cases
- Verify wrong pin fails with no file sent, and public IP is rejected.
- Test small non-sensitive files, correct fingerprint, receiver approval and optional PIN.
- Test rejection, partial acceptance, canceled receiver and changed receiver certificate.
- Compare source and received SHA-256. Source stays unchanged. Check private cache cleanup.
- Verify Android share chooser works with installed LocalSend as a fallback.

## Synchronization status
Syncthing and rclone native engines are not included. Syncthing-managed folders accessible through the Android picker can be used as copy/export destinations, and an installed rclone-backed Android document provider such as RSAF can expose remote files. Access and reliability depend on the provider. No automatic sync, deletion, remote authentication or provider installation is performed by Kitsura. NFile integration remains a separate assessment.
