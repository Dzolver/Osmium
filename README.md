# Osmium

**A local-first Markdown knowledge and world-building workspace** — notes, a living relationship graph, moodboard canvases and kanban boards, all stored as plain files in a folder on your own disk. Real-time collaboration and a built-in Claude plugin, with no cloud lock-in.

[![CI](https://github.com/Dzolver/Osmium/actions/workflows/ci.yml/badge.svg)](https://github.com/Dzolver/Osmium/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

## Download

Get the latest installer from **[Releases](https://github.com/Dzolver/Osmium/releases/latest)** (Windows, macOS, Linux). Osmium updates itself from this repository's releases — every update is signed and verified before it runs.

## What's new in 0.8.0

- **Claude plugin (MCP).** Connect Claude Desktop or Claude Code from **Settings → Plugins**. Claude can search and read your vault, follow links and the graph, create and edit notes, properties, tables, canvases and kanban boards, and open things in the Osmium window. You choose what it may do, and can preview and approve every change. → [docs/MCP.md](docs/MCP.md)
- **Security hardening.** Sanitised rendering, sandboxed window with a strict content policy, signed updates, and OS-keychain storage for your identity key. → [docs/SECURITY-MODEL.md](docs/SECURITY-MODEL.md)

Full history: [CHANGELOG.md](CHANGELOG.md)

## Features

- **Local-first vaults** — a vault is just a folder. File tree with drag-and-drop, rename with automatic `[[wikilink]]` / canvas / kanban link rewriting, safe trash deletion, live filesystem watching.
- **CodeMirror 6 editor** — Live Preview, Source, Reading and two-page Book modes; tables with drag-to-reorder rows/columns; page breaks (`---pagebreak---`); columns (`:::columns 2`); colored text; Fix Grammar / Summarize context actions.
- **Relationship graph** — fluid force-directed graph with global and local views, hover previews, `folder:` / `path:` / `tag:` / `prop:` filters and color groups.
- **Moodboard canvas** (`.canvas`) — infinite pan/zoom board with text, image and linked-note cards and labelled edges.
- **Kanban boards** (`.kanban`) — multiple boards, custom columns, simple/detailed cards, comments, linked notes and an archive.
- **Real-time collaboration (SSS)** — host an end-to-end encrypted (AES-256-GCM) Yjs session over LAN/VPN or a Cloudflare tunnel; selection locking, per-note version history with diff & restore, divergence handling.
- **Offline voice dictation** — bundled Moonshine-tiny ONNX model, runs entirely on-device.
- **Claude plugin** — see above.

## Development

Requires Node.js 20+.

```bash
npm install              # dependencies
npm run dev              # Vite + Electron with hot reload
npm run typecheck        # TypeScript
npm test                 # Vitest (sync protocol, CRDT, indexer, MCP end-to-end, security)
npm start                # production build + launch
npm run secrets:scan     # check the working tree for accidentally committed secrets
```

Packaging: `npm run package:win`, `package:linux`, `package:mac` (each also builds the signed live patch and the Claude Desktop `.mcpb`). Releases are normally produced by CI — see [docs/RELEASING.md](docs/RELEASING.md).

Platform notes: [Windows](docs/SETUP-WINDOWS.md) · [Linux](docs/SETUP-LINUX.md) · [macOS](docs/SETUP-MACOS.md) · [Cross-platform sync](docs/CROSS-PLATFORM-SYNC.md)

### Project layout

```
src/main/            Electron main process (vault, sync, updater, security, MCP)
  mcp/               Claude plugin: tools, policy runtime, local transport, .mcpb builder
src/mcp-shim/        Dependency-free stdio bridge launched by MCP clients
src/renderer/        React UI (editor, graph, canvas, kanban, settings/plugins)
src/shared/          Types and pure logic shared by both sides (parser, indexer, sync protocol)
tests/               Vitest suites
scripts/             Build, live-patch signing, .mcpb and secret-scan scripts
```

## Contributing & security

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Osmium is free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you distribute a modified version — or let people use one over a network — you must make your source code available under the same license.
