# Nebulore Setup Guide — Linux

This guide covers running **Nebulore** on **Linux (x64 / arm64)** using the zipped runnable bundle, AppImage/deb packages, or building from source, plus Linux-specific permissions for Syncing (SSS), deep links, and offline speech dictation.

---

## 1. Running the Zipped Linux Runnable Bundle (`Nebulore-0.2.1-linux-x64.zip`)

1. **Extract the zip archive:**
   ```bash
   mkdir -p ~/Apps/Nebulore
   unzip Nebulore-0.2.1-linux-x64.zip -d ~/Apps/Nebulore
   cd ~/Apps/Nebulore
   ```

2. **Make the binary and Chromium helper executable:**
   (Extracting `.zip` on some filesystems strips POSIX execute bits.)
   ```bash
   chmod +x osmium chrome-sandbox
   ```
   Also check if you use local speech dictation or bundled binaries:
   ```bash
   chmod +x resources/app.asar.unpacked/node_modules/onnxruntime-node/bin/napi-v6/linux/x64/*.so* 2>/dev/null || true
   ```

3. **Launch Nebulore:**
   ```bash
   ./osmium
   ```

### Troubleshooting Ubuntu 24.04+ / Electron `chrome-sandbox` Error
If you see *"The SUID sandbox helper binary was found, but is not configured correctly"*:
- **Recommended (set proper SUID ownership once):**
  ```bash
  sudo chown root:root chrome-sandbox
  sudo chmod 4755 chrome-sandbox
  ./osmium
  ```
- **Or launch without SUID sandbox (user-namespace restricted environments):**
  ```bash
  ./osmium --no-sandbox
  ```

### Running `AppImage` or `.deb` (When Built on Linux)
```bash
# AppImage
chmod +x Nebulore-0.2.1.AppImage
./Nebulore-0.2.1.AppImage

# Debian / Ubuntu .deb (automatically configures sandbox + osmium:// desktop handler)
sudo apt install ./osmium_0.2.1_amd64.deb
osmium
```

---

## 2. Registering `osmium://` Sync Links on Linux Desktops

When installed via `.deb`, `x-scheme-handler/osmium` is registered automatically.  
If running from the **zipped runnable folder** or **AppImage**, register a desktop entry so clicking `osmium://sync?...` in Firefox/Chrome/Discord launches Nebulore:

```bash
cat > ~/.local/share/applications/osmium.desktop <<'EOF'
[Desktop Entry]
Name=Nebulore
Comment=Local-first Markdown Knowledge & Collaboration Workspace
Exec=/home/YOUR_USER/Apps/Nebulore/osmium %u
Icon=/home/YOUR_USER/Apps/Nebulore/resources/app.asar.unpacked/build/icon.png
Terminal=false
Type=Application
Categories=Office;Utility;
MimeType=x-scheme-handler/osmium;
StartupWMClass=Osmium
EOF

sed -i "s/YOUR_USER/$USER/g" ~/.local/share/applications/osmium.desktop
xdg-mime default osmium.desktop x-scheme-handler/osmium
update-desktop-database ~/.local/share/applications/
```

Test it:
```bash
xdg-open "osmium://sync?v=1&min=0.2.0"
```
*(Fallback: you can always paste any invite link directly into Nebulore using **Join a live session** in the command palette (Ctrl+P) or the vault picker.)*

---

## 3. Linux Firewall & Audio Permissions

### Allowing SSS Connections in Linux Firewall
If hosting a live session over LAN without Cloudflare Tunnel:
- **UFW (Ubuntu / Debian):**
  Check the port shown in the notice when the session starts (or allow local subnet traffic):
  ```bash
  # Check active port shown when the session starts, e.g. 51234
  sudo ufw allow from 192.168.0.0/16 to any port 51234 proto tcp
  ```
- **firewalld (Fedora / RHEL / Arch):**
  ```bash
  sudo firewall-cmd --add-port=51234/tcp --zone=home
  ```
- **Over the Internet:** Click **Make an internet link** in the session window. Nebulore downloads `cloudflared-linux-amd64` (or `cloudflared-linux-arm64`) to `~/.config/osmium/bin/cloudflared` and opens a `wss://` tunnel with zero router/firewall ports required.

### Offline Voice Dictation (PipeWire / PulseAudio)
- Ensure your desktop session has PipeWire (`pipewire-pulse`) or PulseAudio running (`pactl info`) so Chromium's microphone capture can feed audio to Nebulore's local speech engine (sherpa-onnx).

### Required Shared Libraries on Minimal Distros
Electron on Linux requires standard GTK3/NSS/ALSA runtime libraries:
- **Debian / Ubuntu:**
  ```bash
  sudo apt update && sudo apt install -y libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 xdg-utils libatspi2.0-0 libuuid1 libsecret-1-0 libasound2t64
  ```
- **Fedora:**
  ```bash
  sudo dnf install -y gtk3 libnotify nss libXScrnSaver libXtst xdg-utils at-spi2-core alsa-lib
  ```
- **Arch Linux:**
  ```bash
  sudo pacman -S --needed gtk3 libnotify nss libxss libxtst xdg-utils at-spi2-core alsa-lib
  ```

---

## 4. Building from Source on Linux

```bash
# Install Node.js 22+ (e.g. via nvm or distro repo)
git clone <your-repo-url> Nebulore && cd Nebulore
npm install

# Run checks & tests
npm run typecheck
npm test

# Launch dev mode
npm run dev

# Build AppImage, .deb, runnable linux-unpacked folder, and cross-platform live-patch
npm run package:linux

# Or build only the unpacked Linux runnable directory + live patch
npm run package:linux:dir
```

Zero-reinstall live updates on Linux (`live-patch-0.2.1.zip`) use bundled **AdmZip** in `UpdaterService`, so no external `unzip` CLI is required to apply updates inside the app.
