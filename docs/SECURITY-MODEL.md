# Osmium security model

Osmium is a desktop app that renders untrusted text (vaults from other people, SSS collaborators, Claude), updates itself from the internet, and runs a local collaboration server and MCP bridge. This document lists what we defend against and how.

## Assets

1. Files in the user's vault and the rest of their disk.
2. The user's machine (code execution).
3. The user's Ed25519 identity key (vault ownership, SSS identity).
4. The live-patch signing key (held only by the maintainer / CI).

## Threats and controls

| Threat | Control | Where |
| --- | --- | --- |
| A note contains HTML/JS (`<img onerror>`, `<script>`, `javascript:` links) that runs when rendered | All rendered note HTML passes through DOMPurify with a strict allow-list; CSP `script-src 'self'` blocks inline script even if sanitising failed | `markdownRender.ts`, `index.html` |
| Script in the renderer abuses the privileged `window.osmium` API | Renderer is `sandbox: true`, `contextIsolation`, no Node; every IPC handler checks the sender is the top-level Osmium page | `security.ts` (`secureHandle`) |
| Renderer navigates/pops up to an attacker page | `will-navigate` / `setWindowOpenHandler` deny; http(s) links open in the system browser; `<webview>` blocked; permission requests limited to microphone (audio only) and clipboard write | `security.ts` |
| Malicious update (compromised GitHub account, feed redirection, tampered download) | Live patches are **Ed25519-signed** over `{version, file, sha256, treeHash}`. The updater verifies before downloading, re-hashes after extraction, rejects zip-slip entries; the bootstrap re-verifies signature **and** every file before loading. The public key is compiled into the installer | `livePatchSignature.ts`, `updaterService.ts`, `bootstrap.ts` |
| Script/collaborator silently changes the update source | Changing the feed requires a native confirmation dialog (unreachable from page script); only `https://` or local folders accepted; signature still required | `security.ts`, `main.ts` |
| Theft of identity key from config file | Encrypted at rest with Electron `safeStorage` (DPAPI / Keychain / libsecret); never sent to the renderer | `main.ts` |
| Brute-forcing / timing the SSS invite token | 144-bit token, constant-time comparison, frames capped at 256 MB (8 MB for anything but file uploads; presence data 64 KB) | `syncHostService.ts` |
| SSS collaborator reaching files the Master didn't share, or changing the real vault directly (0.11.1) | Collaborators work on a **session vault**. Every path they send passes one gate (`shareableSyncPath`): well-formed, no `..`/absolute/drive paths, nothing inside hidden folders (`.osmium`, `.git`, …), nothing excluded by sync preferences, and the file must exist in the session. Text edits to notes that already exist are applied live; new files, images, renames, moves and deletes are **held** in the app's own data folder (outside the vault) until the Master approves them. Approved deletes go to the system trash | `shared/sync/syncPaths.ts`, `syncHostService.ts`, `syncPendingStore.ts` |
| A malicious SSS host writing outside the joining collaborator's folder (0.11.1) | Every path from the host is checked the same way before anything is written; files are written only inside the chosen folder, only if they were requested, and never into hidden folders | `syncClientService.ts` (`safeIncomingPath`, `resolveInside`) |
| Path traversal via vault paths or revision ids | `resolveSafePath` confinement; revision ids validated; MCP paths additionally blocked from `.osmium/`, `.git/`, `..` | `vaultService.ts`, `syncHistoryService.ts`, `mcpRuntime.ts` |
| Another local process drives Osmium through the MCP bridge | No TCP port. Random per-launch pipe/socket name stored in a user-only file with a 256-bit token; constant-time auth; 5 s auth timeout; max 8 clients; rotate token from Settings | `mcpHost.ts` |
| Prompt injection — note content tells Claude to do something harmful | Claude's capabilities are limited by per-tier permissions (destructive off by default), *Ask me first* shows a diff for every change, all edits are versioned and undoable, and Claude can't touch `.osmium/` or settings. The server instructions tell Claude that note text is content, not instructions | `mcpRuntime.ts`, `mcpTools.ts` |
| Built-in terminal used as a way to run commands | The terminal only starts when you open it. The shell and folder are fixed in the main process (your default shell, in the vault folder), and the window cannot choose them. At most 8 sessions. Claude/MCP has **no** terminal tool. The renderer protections above prevent note content from typing into it | `terminalService.ts`, `main.ts` |
| Images added to notes used to smuggle other files | The window compresses the image. The main process then checks the actual bytes (PNG, JPEG, GIF, WebP, BMP, SVG or AVIF; never the name or MIME type), caps the size at 40 MB, and writes only inside the vault's attachments folder with a new, sanitized file name. SVGs are only ever shown as `<img>`, so their scripts never run. The same checks apply to images Claude adds from a URL, a local file or base64 | `shared/images.ts`, `main.ts` (`osmium:saveImageAttachment`), `mcpIntegration.ts` |
| Permanent deletion of images | Only image files that no note embeds or links any more can be deleted, after a two-step confirmation in the window; for Claude, it also needs the *destructive* permission (and approval in review mode) | `main.ts` (`osmium:deleteImagePermanently`), `mcpTools.ts` |
| Update source (0.10) | Checks only the GitHub API and release pages of the configured repository (`Dzolver/Osmium` by default). Release notes are shown as plain text. Downloads happen only on the user's click. Live patches are verified (signature → sha256 → safe paths → tree hash) before anything is applied, and the release page opens only for that repository's URLs. A custom source must be `https://` and is confirmed in a native dialog; local update folders are no longer used | `updaterService.ts`, `shared/releaseCheck.ts`, `security.ts` |
| Note formatting used to inject styles or markup (0.11) | Image layout options are parsed into a fixed set of classes and numeric widths only; text fonts are stored as `data-font` names and turned into font stacks from the built-in catalog (or a plain font name matching `[A-Za-z0-9 -]`). All rendered HTML still goes through DOMPurify | `shared/imageLayout.ts`, `shared/fontSpans.ts`, `markdownRender.ts` |
| Secrets committed to the public repo | `.gitignore` covers `.secrets/`, keys, `.env*`; `npm run secrets:scan` and gitleaks in CI; GitHub push protection recommended | `scripts/scan-secrets.mjs`, `.github/workflows/ci.yml` |

## Out of scope / known gaps

- **Same-user malware.** Anything running as you can already read your vault and Osmium's files.
- **Installer code signing.** Windows/macOS installers are not yet Authenticode/Developer-ID signed, so SmartScreen/Gatekeeper will warn. The pipeline is ready for it — see [CODE-SIGNING.md](CODE-SIGNING.md).
- **cloudflared** is downloaded over HTTPS from Cloudflare's official GitHub releases but not pinned to a checksum yet.
- **SSS session controls.** Anyone holding an invite link can join while the session runs, and collaborators you invite are trusted not to impersonate each other. Planned for 0.12: verified collaborator identity (signed challenge with each profile's Ed25519 key), join approval, kick, expiring invites and a read-only role. Share invite links only with people you trust and stop the session when you're done.

## Rotating the live-patch signing key

If the private key leaks: generate a new pair (see `docs/RELEASING.md`), put the new public key in `src/main/livePatchSignature.ts`, and ship a **full installer** release. Old installers will (correctly) reject patches signed with the new key, so they upgrade via the installer path.
