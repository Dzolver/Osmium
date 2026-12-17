# Osmium

A local-first desktop Markdown knowledge, world-building, and real-time collaboration application modeled after Obsidian, operating directly on local folders ("Vaults") with zero third-party cloud lock-in.

## What's New in v0.2.1
- **Cross-Platform Linux & macOS Readiness:** Native Linux packaging targets (`AppImage`, `.deb`, zipped runnable bundle), native Linux window frame handling, ARM64/x64 Cloudflare Quick Tunnel support, pure-JS `AdmZip` in-place live patching (zero external `powershell.exe` / `unzip` dependencies), and cross-OS case-collision protection during Sync Sessions.
- **Real-Time Master-Hosted Syncing (`SSS`):** Vault creators can click **Start Sync Session (`SSS`)** on the left overlay to host a live E2EE (`AES-256-GCM`) Yjs CRDT collaboration server with zero local latency for the Master, shareable `osmium://sync?...` invite links (LAN/VPN or 1-click Cloudflare Internet Tunnel), Collaborator Profiles, right-click **Selection Locking**, per-note **Version History & Diff Restore**, fine-grained sync exclusions, and safe **Override vs. Separate Copy** divergence handling.

## Documentation & Platform Setup Tutorials

- **Cross-Platform Collaboration (Windows ↔ Linux ↔ macOS):** [docs/CROSS-PLATFORM-SYNC.md](docs/CROSS-PLATFORM-SYNC.md)
- **Windows Setup & Commands:** [docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md)
- **Linux Setup & Commands:** [docs/SETUP-LINUX.md](docs/SETUP-LINUX.md)
- **macOS Setup & Commands:** [docs/SETUP-MACOS.md](docs/SETUP-MACOS.md)

## Core Features

- **Local-First Vaults & File CRUD:** Hierarchical file tree, drag-and-drop moves, rename with automatic `[[wikilink]]` and `.canvas` link rewriting, safe Trash deletion, and `chokidar` live filesystem watching.
- **CodeMirror 6 Authoring:** **Live Preview**, **Source**, **Reading**, and **Dual Page Book Reading** modes; zoom (`Ctrl++`/`Ctrl+-`/`Ctrl+0`); tables with row/column drag operations; page breaks (`---pagebreak---`); vertical columns (`:::columns 2/3`); colored text; and right-click context menu (`Fix Grammar`, `Summarize`, `Lock Selection`).
- **Offline Neural Voice Dictation:** Bundled local `onnx-community/moonshine-tiny-ONNX` speech recognition running completely offline.
- **Fluid 60 FPS Node Graph:** Chronological creation-order animation, Global & Local Neighborhood views, hover note previews, `folder:`/`path:`/`tag:`/`prop:` filtering with live suggestions, color groups, and buoyant drag physics.
- **Infinite Moodboard Canvas (`.canvas`):** Pan/zoom 2D workspace with sticky cards, image cards, linked vault note cards, and directional/labeled edges.
- **Zero-Reinstall Live Updater & Rubik's Cube Splash:** Checks for in-place `live-patch.zip` updates automatically and restores your previous local vault session, tabs, and split columns.

## Quick Commands

```bash
npm install               # Install dependencies (includes bundled cross-platform binaries)
npm run typecheck         # TypeScript static verification
npm test                  # Run full Vitest suite (protocol, CRDT sync, indexer, CRUD, dictation)
npm run dev               # Start Vite + Electron dev mode
npm start                 # Build and launch production bundle
npm run package:win       # Windows NSIS Setup, Portable .exe, win-unpacked & live-patch
npm run package:linux     # Linux AppImage, .deb, runnable linux-unpacked & live-patch (run on Linux or via cross-target)
npm run package:linux:dir # Zippable unpacked Linux runnable bundle & live-patch
npm run package:mac       # macOS .dmg, .zip & live-patch (run on macOS)
```
