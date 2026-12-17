<p align="center">
  <a href="https://soulrenderstudios.framer.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/soulrender-logo-light.svg">
      <img src="docs/assets/soulrender-logo-dark.svg" alt="Soul Render Studios" width="260">
    </picture>
  </a>
</p>

<h1 align="center">Osmium</h1>

<p align="center">
  <b>A local-first Markdown knowledge and world-building workspace</b><br>
  Notes, a living relationship graph, moodboard canvases and kanban boards — all stored as plain files in a folder on your own disk.<br>
  Real-time collaboration and a built-in Claude plugin, with no cloud lock-in.
</p>

<p align="center">
  <a href="https://github.com/Dzolver/Osmium/releases/latest"><img src="https://img.shields.io/github/v/release/Dzolver/Osmium?label=download&color=2ea44f" alt="Latest release"></a>
  <a href="https://github.com/Dzolver/Osmium/actions/workflows/ci.yml"><img src="https://github.com/Dzolver/Osmium/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0"></a>
  <a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="https://img.shields.io/badge/donate-PayPal-0070ba?logo=paypal&logoColor=white" alt="Donate with PayPal"></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="docs/assets/donate-button.svg" alt="Support Osmium — donate via PayPal" width="356"></a>
</p>

## Download

Get the latest version from **[Releases](https://github.com/Dzolver/Osmium/releases/latest)** — each release has a short guide to which file to pick:

| Your computer | Download |
| --- | --- |
| Windows 10 / 11 | `Osmium-Setup-<version>.exe` |
| Mac with Apple chip (M1, M2…) | `Osmium-<version>-mac-arm64.dmg` |
| Mac with Intel chip | `Osmium-<version>-mac-x64.dmg` |
| Ubuntu / Debian | `Osmium-<version>-linux-amd64.deb` |
| Other Linux | `Osmium-<version>-linux-x86_64.AppImage` |

Once installed, Osmium updates itself — every update is signed and verified before it runs.

## What's new in 0.9.0

- **A graph that moves with you.** Nodes follow your cursor instantly, dragging to the edge scrolls the view, crowded nodes are easy to grab, and heavily linked notes spread out.
- **Fonts for every note.** 22 open-source fonts, chosen per note from the toolbar (saved as the note's `font` property), with a default in Settings.
- **Frosted Glass and E-ink appearances.** A blurred gradient behind the side panels, or a paper-and-ink look with a segment-display font. The graph and startup screen follow your choice.
- **Built-in terminal.** Ctrl+` opens a terminal that starts in your vault folder.
- **About menu** in the window header with version, documentation and support links.

### Since 0.8.0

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
- **Appearance** — Flat, Frosted Glass (configurable gradient, blur and opacity) or E-ink; colour presets plus custom colours; 22 bundled open-source fonts with per-note choice → [docs/FONTS.md](docs/FONTS.md).
- **Built-in terminal** — multiple tabs, opens in the vault folder, follows the theme.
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

## Support Osmium

Osmium is free and open source, built and maintained by **[Soul Render Studios](https://soulrenderstudios.framer.ai)**. If it helps your writing or world-building, a donation keeps Osmium maintained and funds our future projects:

<a href="https://www.paypal.com/ncp/payment/6Z4L72MDCME4U"><img src="docs/assets/donate-button.svg" alt="Support Osmium — donate via PayPal" width="356"></a>

Other ways to help: ⭐ star the repository, [report bugs](https://github.com/Dzolver/Osmium/issues), or share Osmium with a fellow world-builder.

## Contributing & security

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Osmium is © Soul Render Studios and free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you distribute a modified version — or let people use one over a network — you must make your source code available under the same license.

---

<p align="center">
  <a href="https://soulrenderstudios.framer.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/soulrender-mark-light.svg">
      <img src="docs/assets/soulrender-mark-dark.svg" alt="Soul Render Studios" width="44">
    </picture>
  </a><br>
  <sub>Made by <a href="https://soulrenderstudios.framer.ai">Soul Render Studios</a></sub>
</p>
