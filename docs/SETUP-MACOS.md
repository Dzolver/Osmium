# Nebulore Setup Guide — macOS

This guide covers building, running, and troubleshooting **Nebulore** on **macOS (Apple Silicon `arm64` and Intel `x64`)**.

---

## 1. Building & Running from Source (macOS)

*Note:* Packaging signed `.dmg` / `.app` bundles requires building directly on macOS.

### Prerequisites
- **macOS 13+**
- **Xcode Command Line Tools:**
  ```bash
  xcode-select --install
  ```
- **Node.js 22 LTS+** (`brew install node@22`)
- *(Optional for Internet SSS Tunnels)* **Cloudflare Tunnel CLI:**
  ```bash
  brew install cloudflared
  ```
  *(Nebulore automatically detects `cloudflared` on your `PATH` via `which cloudflared`.)*

### Commands
```bash
# Install dependencies
npm install

# Typecheck & run automated Vitest suite
npm run typecheck
npm test

# Launch development app
npm run dev

# Build production bundle and launch Electron
npm start

# Package macOS .dmg + .zip + live-patch-0.2.1.zip (run on macOS)
npm run package:mac
```

---

## 2. Running Unsigned Local Builds (Gatekeeper)

If sharing a locally built `.app` / `.zip` between Macs without an Apple Developer notarization certificate, macOS Gatekeeper may show *"Nebulore is damaged and can't be opened"* or *"unidentified developer"*. Clear the quarantine attribute on the target Mac:

```bash
xattr -dr com.apple.quarantine "/Applications/Nebulore.app"
```

---

## 3. macOS Permissions & Sync Notes
- **Microphone Access:** The first time you click **Dictate**, allow Microphone permission under **System Settings → Privacy & Security → Microphone**.
- **Local Network / Firewall:** If starting a live session prompts for incoming network connections, click **Allow** (or configure **System Settings → Network → Firewall → Options**).
- **`osmium://` Sync Links:** Clicking `osmium://sync?...` invokes Electron's `open-url` event (already wired in `src/main/main.ts`) once the `.app` bundle is placed in `/Applications` or opened once.
