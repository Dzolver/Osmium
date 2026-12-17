# Changelog

All notable changes to Osmium. The in-app "What's New" dialog is generated from `src/shared/changelog.ts`.

## 0.8.1 — Soul Render Studios Publisher Details & Smaller Downloads (2026-12-17)

- **Publisher Details:** Osmium now identifies Soul Render Studios as its publisher — in the installer, in Windows “Apps & features”, in the app’s file properties, and in Linux package information.
- **Much Smaller Installers:** Each installer now carries only what its own operating system needs, instead of the offline speech engine for every platform and libraries already built into the app. Downloads and installs are faster and use less disk space.
- **About Osmium:** Settings → General now shows your Osmium version and links to Soul Render Studios and the source code.

## 0.8.0 — Claude Plugin (MCP), Plugins Tab & Security Hardening (2026-12-17)

- **Claude (MCP) Plugin:** Connect Claude Desktop or Claude Code to your vault from Settings → Plugins. Claude can search and read notes, follow links and the graph, create and edit notes, properties, tables, canvases and kanban boards, and open things in the Osmium window — locally, over a private connection.
- **You Stay in Control:** Choose “Ask me first” to preview every change as a diff and approve or deny it, or let changes apply automatically. Grant read, write, rename/delete and window control separately. Every change is saved to note history as “Claude (MCP)” and can be undone from the activity log.
- **Security Hardening:** Notes can no longer run scripts when rendered, the app window is sandboxed with a strict content policy, updates must be signed by the Osmium release key, and your identity key is encrypted with your operating system’s keychain.
- **Now on GitHub:** Osmium is open source under AGPL-3.0 at github.com/Dzolver/Osmium, and updates are delivered from its GitHub Releases.

## 0.3.0 — Scalable Kanban Project Management & GitHub Auto-Updates (Dzolver/Osmium) (2026-12-11)

- **Native Multi-Board Kanban System (.kanban):** Create multiple Kanban boards as local vault files & tabs—featuring customizable/reorderable columns, animated drag-and-drop card moves, Simple/Detailed card modes, color tags, and cross-board links.
- **Inline Card Note Creation, Comments & Archive Tab:** Highlight text in a card’s detailed description to spawn and immediately name a new linked note without leaving the board, discuss tasks in per-card comment threads, and archive completed cards into a fast timestamped table.
- **GitHub-Backed Auto-Updater:** Clients now automatically check https://github.com/Dzolver/Osmium for both GitHub Releases and in-place live-patch updates.

## 0.2.2 — Google-Docs Virtualized Live Sync, Lifecycle Alerts & Session Audit Log (2026-12-01)

- **Live Multi-User Sync & Virtualized MasterDocStore:** Fixed immediate peer disconnect after joining and moved active collaboration onto Master’s virtual in-memory document authority—streaming live edits across open editors, Reading View, Book Mode, and background tabs with zero lost keystrokes.
- **Sync Start, Stop & Drop Notifications:** Added explicit toast alerts, a clickable live status pill in the titlebar, and offline/connecting/error states on the left overlay SSS controls when a Sync Session starts, stops, or drops.
- **Persistent Sync & Edit Audit Log:** Every session now writes detailed connection, sync, lock, and attributed edit logs to .osmium/sync-logs/last-session.log, viewable and copyable directly inside the Sync Session modal.

## 0.2.1 — Cross-Platform Linux/macOS Support, Pure-JS Live Patching & SSS Case-Collision Guard (2026-12-01)

- **Linux & macOS Cross-Platform Packaging:** Added Linux (AppImage, .deb, runnable linux-unpacked bundle) and macOS packaging targets, native Linux window frame handling, ARM64/x64 Cloudflare Quick Tunnel support, and multi-platform setup documentation.
- **Cross-Platform Pure-JS Live Updates:** Replaced platform-specific powershell.exe and unzip CLI calls with built-in AdmZip extraction so in-place live patches apply seamlessly on Linux, macOS, and Windows.
- **Cross-OS SSS Path Safety:** SyncHostService now blocks case-insensitive path collisions between Linux/macOS peers and Windows NTFS vaults during live Sync Sessions (SSS).

## 0.2.0 — Real-Time Master-Hosted Vault Syncing, Selection Locks & Version History (2026-11-30)

- **Master-Hosted Real-Time Collaboration (SSS):** Vault creators can start a live encrypted local sync server with one click on Start Sync Session (SSS) in the left overlay—keeping zero local latency for the Master while broadcasting Yjs CRDT edits, live cursors, and file changes over LAN, VPN, or 1-click Cloudflare Internet links.
- **User Profiles, Edit History & Diff Restore:** Added collaborator profiles (initials, colors, cryptographic identity) plus per-note Version History with author attribution, line diffs, and one-click revision restoration.
- **Right-Click Selection Locking:** Highlight any text in a note and right-click → Lock Selection to prevent other collaborators from editing those words during the session (with dynamic anchor tracking and Master force-unlock).
- **Safe Local Copy Choice & Fine-Grained Controls:** Collaborators reconnecting with local edits can choose to either override their local folder with Master’s synced version or branch into a separate folder copy to keep working independently.

## 0.1.5 — Chronological Node Graph Creation Animation (2026-11-28)

- **Creation-Order Graph Timeline Animation:** When opening or replaying the Node Graph, notes and their connecting links now appear sequentially in chronological order of their creation time, with smooth pop-in halos and growing edges.

## 0.1.4 — Fast Local Neural Dictation (Moonshine AI) & Zero-Reinstall Live Updates (2026-11-28)

- **Fast, High-Accuracy Offline Neural Dictation:** Upgraded from legacy Windows SAPI to a bundled offline Moonshine-tiny ONNX neural speech model with live Voice Activity Detection (VAD), delivering ~400ms latency and high-accuracy punctuation.
- **Zero-Reinstall In-Place Live Updates:** Osmium now supports lightweight live-patch updates (live-patch.json + zip) that update the app in place and restart in ~1 second without running an installer wizard again.

## 0.1.3 — Offline Voice Dictation Fix, Page Breaks & Dual Page Book Mode (2026-11-28)

- **100% Offline Local Voice Dictation:** Replaced the broken web fallback with a compiled local Windows Speech Recognition host so voice dictation runs completely offline with zero network dependency.
- **Page Breaks in Notes:** Insert ---pagebreak--- markers from the editor toolbar or right-click menu, rendered cleanly in Live Preview, Reading View, print exports, and Book Mode.
- **Dual Page Book Reading Mode:** New two-page open-book reading layout with page spreads, spine divider, page numbers, and Previous/Next spread or keyboard arrow navigation.

## 0.1.2 — Voice Dictation, Smart Context Menu, Draggable Tables & Colored Text (2026-11-28)

- **Voice Dictation Mode:** Dictate notes hands-free using the microphone button in the note toolbar (or Ctrl+Shift+D) with real-time insertion directly at your cursor.
- **Smart Selection Context Menu:** Select any text and right-click to Fix Grammar, Summarize, apply Bold / Italic / Underline / Colored Text, toggle lists, wrap into 2–3 vertical columns, or create a [[WikiLink]].
- **Interactive Tables with Drag Operations:** Insert Markdown tables from the toolbar, drag column headers left/right to reorder columns, drag rows up/down to reorder rows, resize columns, and edit cells inline.
- **Colored Text in Notes:** Color selected phrases using curated low-glare swatches or a custom color picker, rendered cleanly in Live Preview and Reading View.
- **Post-Update Release Window:** Automatically presents this What's New summary whenever Osmium launches after an update.

## 0.1.1 — Editor Zoom, Graph Hover Previews & Buoyant Settle (2026-11-28)

- **Physical Editor Zoom:** Ctrl+Scroll, Ctrl+=/Ctrl+-, and header zoom controls now scale text smoothly across Live Preview, Source, and Reading modes.
- **Graph Hover Note Preview & 2s Buoyancy:** Optional floating note preview cards on graph node hover, plus buoyant post-drag node motion that settles cleanly after 2 seconds.
- **Folder Filters & Theme Presets:** Filter and color graph nodes by folder name with live autocomplete recommendations, plus 7 dark/light theme presets and custom color overrides.

