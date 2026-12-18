# Cross-Platform Real-Time Syncing (`SSS`) Tutorial

This tutorial explains how **Windows**, **Linux**, and **macOS** machines running **Osmium (`>= 0.2.0` / recommended `0.2.1`)** collaborate in real time on the same vault.

---

## Architecture Summary

1. **Master-Hosted Zero Latency:**
   - Only the **Vault Master** (creator whose local Ed25519 profile owns `.osmium/config.json -> ownership`) can click **Start Sync Session (`SSS`)** in the left ribbon/sidebar overlay.
   - All edits by the Master hit the Master's local `Y.Doc` and disk immediately (**0 ms local latency**), while Osmium's embedded `SyncHostService` broadcasts AES-256-GCM encrypted CRDT deltas and file operations to all connected peers.
2. **Minimum Version Enforcement:**
   - During handshake, peers running older versions (`< 0.12.0`, protocol v1) receive an automatic **Upgrade Required** prompt before touching vault data.
3. **Handshake (protocol v2, 0.12+):**
   - The invite key never crosses the network. The host and the collaborator each prove they hold it with a challenge on fresh random values, and the collaborator also signs with their own profile key, so nobody can pose as another collaborator or as the Vault Master.
   - Every connection gets its own encryption key, and every message is numbered: a recorded message can't be replayed into the session.
3. **Cross-OS Compatibility Rules (`v0.2.1+`):**
   - Path separators are normalized to POSIX `/`.
   - Line diffs normalize CRLF/LF cleanly.
   - `SyncHostService` blocks **case-insensitive filename collisions** (for example, rejecting `story/intro.md` from a Linux peer if `Story/Intro.md` already exists) so Windows NTFS and Linux ext4 vaults stay 100% consistent.

---

## Step 1: Set Up Profiles on Every Machine

Every collaborator must configure a local profile so Osmium can identify who made each edit, live cursor, revision history entry, and selection lock:

1. Click the **User Profile** icon near the bottom of the left ribbon (or follow the prompt when clicking **SSS** / opening an invite link).
2. Enter:
   - **Display Name** (e.g., `Erica Xu`)
   - **Handle / Email** (e.g., `erica@example.com`)
   - **Presence & Lock Color**
3. Click **Save Profile**. Osmium generates and stores your cryptographic Ed25519 identity in local user data (`osmium-app.json`).

*Legacy Pre-v0.2.0 Vaults:* If you open a vault created before Syncing existed, open **SSS** and click **Claim Vault Ownership** once on the true creator's machine.

---

## How collaborator changes reach the Master's vault (0.11.1+)

Collaborators never change the Vault Master's files directly. Everyone, the Master included, works on a **session vault**: the shared notes plus any changes made during the session.

- **Live:** typing in a note that already exists in the Master's vault is saved there right away, and the Master sees it as it happens (the Master's own edits still have zero latency).
- **Held for approval:** new notes, folders, canvases and boards, images and other files, renames, moves and deletes. Other collaborators see them immediately, but the Master's vault doesn't change until the Master approves them in **SSS → Changes to review** (the title bar shows "N to review").
- **Approve** saves the change to the Master's vault (deletes go to the system trash). **Reject** discards it and undoes it for everyone in the session; anything that depends on it (for example a note created inside a rejected new folder) is rejected with it.
- Held changes survive stopping the session, closing Osmium or a crash. They are stored in Osmium's own app data, not in the vault, and can be reviewed later.
- Hidden folders (`.osmium`, `.git`, …) and notes excluded under **Fine-grained control** are never visible or writable for collaborators.

## Step 2: Host Starts Sync Session (SSS)

1. Open your original vault on the Master machine (Windows, Linux, or macOS).
2. Click **SSS** in the left ribbon (or **Start Sync Session (SSS)** at the bottom of the left sidebar).
3. Choose how collaborators will reach you:
   - **Same Wi-Fi / LAN / Tailscale / ZeroTier:** Copy the **Local Network / VPN Invite Link** (`osmium://sync?...`).
   - **Different Networks / Internet (Zero Router Config):** Click **Create 1-Click Internet Link**. Osmium launches a Cloudflare Quick Tunnel (`wss://...trycloudflare.com`) and produces an Internet `osmium://sync?...` link.
4. Send the link to your collaborators. Watch connected members appear in the **Active Session Members** card (`Owner` / `Can edit` / `View only`).

### Who gets in, and what they can do (0.12+)
- **Ask me before someone joins** is on by default. Each request shows the person's name and a key fingerprint; they can see the same fingerprint in their profile window if you want to check it's really them. Choose **Let in, can edit**, **Let in, view only** or **Deny**. People you let in can reconnect during the same session without asking again.
- **View only** collaborators can read and follow along, but every change they try is refused by the host (their editor is read-only too). You can switch anyone between *Can edit* and *View only* at any time.
- **Remove** disconnects someone (they can ask to join again). **Block** also keeps their profile key out until the session stops.
- **Link works:** until you stop the session, or for 1 hour, 24 hours or 7 days. **New link** replaces the invite: people already in the session stay connected, and the old link stops working for new joins.

### Fine-Grained Control (Master Only)
Inside the **SSS** modal → **Fine-grained control**, Master can configure:
- **Exclude paths / globs** (e.g., `Private/**, *.tmp`) so private folders never leave the Master's disk.
- **Sync media attachments** toggle & max attachment MB limit.
- **Sync graph layout & theme preferences** toggle.

---

## Step 3: Collaborators Join & Choose Local Copy Mode

1. Collaborator clicks the `osmium://sync?...` link (or opens Osmium → **Join Shared Vault via Invite Link** and pastes it).
2. If not set up yet, Osmium prompts for their **Profile**.
3. **First time joining:** Select an empty local folder to store your synchronized copy of the vault.
4. **Rejoining after offline or local edits (`Local Copy Has Unsynced Changes`):**
   Osmium compares SHA-256 file hashes against Master and lets you choose safely:
   - **Override Local Vault with Master's Version:** Stashes your modified local files into `.osmium/sync-backup-<timestamp>/` first, then aligns with Master's live session.
   - **Keep Local Version & Make Separate Session Copy:** Leaves your modified local vault completely intact in its folder and clones Master's live session into a brand-new folder so you can work on both versions independently.

---

## Step 4: Collaborative Features During a Session

### Selection Locking (Prevent Others from Editing Specific Words)
1. Highlight 1 or more characters/paragraphs in **Live Preview** or **Source** mode.
2. Right-click → **Lock Selection**.
3. While locked:
   - Other collaborators see the locked span tinted in your profile color (`Locked by <Name>`) and **cannot edit, delete, or overwrite** inside it (enforced both in CodeMirror and on Master's server).
   - Collaborators **can still type above or below** the lock—anchor positions use `Y.RelativePosition` so the lock shifts safely with surrounding edits.
   - Right-click inside the lock (or open **SSS → Selection Locks**) → **Unlock** to release it. The **Vault Master** can force-unlock any selection at any time.

### Strata, the 3D city (0.13)
- Everyone in a session sees the **host's** city: the host's layout and building shapes are sent when you join and whenever they change (in parts for very large vaults).
- Collaborators never lay out or save their own copy, and can't change the host's. Notes that the host's layout doesn't have yet are placed for now until the next layout arrives.
- Notes, milestones and end dates added from the city go through the session like any other edit (new notes wait for the Master's approval).

### Edit / Version History & Restore
- Click the **History** (clock) icon in the top-right toolbar of any note.
- Inspect every recorded checkpoint with author color badge, timestamp, and `+added / -removed` line diff.
- Click **Restore This Version** to revert the note cleanly across all connected machines.

---

## Platform-Specific Checklist Summary

| Task | Windows | Linux | macOS |
| :--- | :--- | :--- | :--- |
| Host SSS over LAN | Allow `Osmium.exe` in Windows Firewall | Open TCP port in `ufw` / `firewalld` | Allow incoming connection prompt |
| 1-Click Internet Link | Auto-downloads `cloudflared.exe` | Auto-downloads `cloudflared-linux-*` | `brew install cloudflared` |
| Deep Link `osmium://` | Registered by NSIS Setup | Registered by `.deb` or `.desktop` mime entry | Works inside `/Applications/Osmium.app` |
| Apply Live Updates (`live-patch.zip`) | Built-in (`AdmZip`) | Built-in (`AdmZip`, no `unzip` CLI needed) | Built-in (`AdmZip`) |
