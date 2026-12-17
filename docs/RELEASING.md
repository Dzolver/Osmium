# Releasing Osmium

Releases are built by GitHub Actions when a version tag is pushed. Clients update from this repository's **GitHub Releases**.

## One-time setup

1. **Patch-signing key** — the maintainer's machine holds `.secrets/osmium-patch-signing.key` (git-ignored). Add its full contents as a repository secret:
   *GitHub → Settings → Secrets and variables → Actions → New repository secret* → name `OSMIUM_PATCH_SIGNING_KEY`.
   Also keep an offline backup (e.g. a password manager). **Never commit it.**
2. **Repository security settings** — enable *Secret scanning* and *Push protection* (Settings → Code security).
3. **Branch protection** for `main` (recommended): require the CI check to pass.

If the key is ever lost or leaked, generate a new pair:

```bash
node -e "const c=require('crypto'),f=require('fs');const {publicKey,privateKey}=c.generateKeyPairSync('ed25519');f.mkdirSync('.secrets',{recursive:true});f.writeFileSync('.secrets/osmium-patch-signing.key',privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});console.log(publicKey.export({type:'spki',format:'pem'}))"
```

Paste the printed public key into `LIVE_PATCH_PUBLIC_KEY_PEM` in `src/main/livePatchSignature.ts`, update the GitHub secret, and ship a full installer release.

## Cutting a release

1. Bump `version` in `package.json` and add an entry at the top of `src/shared/changelog.ts` (shown in-app as "What's New"); mirror it in `CHANGELOG.md`.
2. `npm run typecheck && npm test && npm run secrets:scan`
3. Commit, then tag and push:
   ```bash
   git push origin main
   git tag v0.8.1
   git push origin v0.8.1
   ```
   Push `main` **before** creating the tag. A tag made on an older local commit starts a release of the wrong code; the workflow refuses it when the version doesn't match `package.json`.
4. The **Release** workflow writes friendly release notes (download guide + the changelog entry, via `scripts/release-notes.mjs` — preview with `node scripts/release-notes.mjs <version>`), builds Windows, macOS and Linux installers into a draft release, then signs and attaches the live patch (`live-patch.json` + zip) and `Osmium-<version>.mcpb`, and publishes the release.

### When a release adds or changes a native module

A live patch only replaces Osmium's JavaScript (`dist/`, `dist-electron/`). If a release adds or upgrades a **native module** (for example `node-pty` in 0.9.0) or changes the Electron version, a live patch would run the new code on an old install that lacks those binaries. It would also report the install as up to date, so the full installer would never be offered.

For such a release, publish **without** a live patch: in a manual run (below) untick *Attach a signed live patch*. Existing installs then fall back to the full installer.

Installs older than the native change will still accept *later* live patches, because old versions don't check for this. Before attaching a live patch again (e.g. 0.9.1 after 0.9.0 added `node-pty`), make sure new features degrade gracefully when the native module is missing. The terminal already shows an error instead of crashing.

### Manual runs (finish or repair a release)

**Actions → Release → Run workflow**, from `main`:

- **tag**: an existing tag, e.g. `v0.9.0`. The code is always built from the tag.
- **platforms**: `windows,macos,linux`, a subset, or `none` (only sign/attach and publish what the draft already has).
- **live patch**: see above.

Example: when GitHub has no macOS runners free, cancel the tag run, then run `platforms: none` to publish Windows + Linux. Later, run it again with `platforms: macos` and the live patch unticked. Builds for an already-published release are uploaded to it directly.

## What clients do

- **Live patch** (small, no reinstall): fetched from `releases/latest/download/live-patch.json`, verified against the embedded public key, applied on restart.
- **Full installer** (electron-updater, `latest*.yml`): used when no valid live patch applies, and always for installs older than 0.8.0 (they lack the signature-verifying bootstrap).

## Windows code signing

See [CODE-SIGNING.md](CODE-SIGNING.md) — adding the `WINDOWS_SIGN_COMMAND` secret is all that's needed once a certificate is available.

## Local builds

`npm run package:win|linux|mac` builds installers into `release/` and signs the live patch with `.secrets/osmium-patch-signing.key` if present (unsigned patches are rejected by clients). Uploading is up to you — CI is the normal path.
