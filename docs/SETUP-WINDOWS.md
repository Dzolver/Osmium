# Nebulore Setup Guide — Windows

This guide covers installing, running, updating, hosting live sessions, and building **Nebulore** on **Windows 10 / 11 (x64)**.

---

## 1. Running Prebuilt Releases (End Users)

### Option A: One-Click Installer (`Nebulore Setup 0.2.1.exe`)
Recommended for daily use because it registers the `osmium://` deep-link handler so clicking Sync invite links opens Nebulore automatically.

1. Download or extract `Nebulore-0.2.1-Setup.zip`.
2. Run **`Nebulore Setup 0.2.1.exe`**.
3. If Windows Defender Firewall prompts when starting a live session for the first time, allow **Private networks** (or **Public networks** if sharing on VPN/tunnel) so collaborators can connect to your local sync port.
4. Set up your **Collaborator Profile** (the profile icon at the bottom left) before hosting or joining a Sync Session.

### Option B: Portable Executable (`Nebulore 0.2.1.exe`)
Run **`Nebulore 0.2.1.exe`** directly without installing.  
*Note:* Because portable builds do not write Windows Registry protocol keys unless launched once cleanly, use **Join a live session** in the command palette (Ctrl+P) or the vault picker and paste `osmium://sync?...` directly.

### Option C: Zero-Reinstall Live Updates (`live-patch-0.2.1.zip`)
Existing `0.1.4+` / `0.2.0` installations update automatically without rerunning an `.exe` wizard:
- Place `live-patch.json` + `live-patch-0.2.1.zip` in a shared folder or HTTP server (`npm run serve:update`), configure the Update Feed URL/Folder in **Settings (`Ctrl+,`) → Updates**, and click **Check for Updates**.

---

## 2. Building & Running from Source (Windows)

### Prerequisites
- **Node.js 22 LTS or newer** & **npm**
- **Git**

### PowerShell Note on Windows Execution Policy
If your PowerShell blocks `npm.ps1`, invoke `npm.cmd` directly or chain commands with `cmd /c`:

```powershell
# Install dependencies (includes bundled Moonshine-tiny ONNX weights & cross-platform runtime)
npm.cmd install

# Verify TypeScript + full Vitest suite
cmd /c "npm run typecheck && npm test"

# Development hot-reload mode (Vite + Electron)
npm.cmd run dev

# Build production bundle & start Electron
npm.cmd start
```

### Packaging Windows Installers & Cross-Platform Archives
```powershell
# Build Windows NSIS installer, portable .exe, unpacked dir, and in-place live-patch-0.2.1.zip
cmd /c "npm run package:win"

# Serve local update feed for testing live updates on http://127.0.0.1:4123
node scripts/serve-update.mjs release/patch-0.2.1
```

---

## 3. Windows Networking & Sync Tips
- **Find your LAN IP for direct Wi-Fi collaboration:**
  ```powershell
  ipconfig | findstr /i "IPv4"
  ```
- **Allow temporary inbound port in Windows Firewall (if needed):**
  Nebulore binds an ephemeral TCP port (`0.0.0.0:<port>`) when hosting SSS. Accept the Windows Firewall prompt on first run, or open Windows Security → Firewall → Allow an app (shown as Nebulore; the file is still called `Osmium.exe`).
- **Over the open Internet:** Click **Make an internet link** in the session window to spawn a Cloudflare Quick Tunnel (`wss://...trycloudflare.com`). `cloudflared.exe` downloads automatically to `%APPDATA%\osmium\bin\cloudflared.exe` on first use.
