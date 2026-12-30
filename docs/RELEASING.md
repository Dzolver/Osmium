# Releasing Nebulore

Releases are built by GitHub Actions when a version tag is pushed. Clients update from this repository's **GitHub Releases**.

## Licenses

`npm run build` writes `THIRD-PARTY-NOTICES.txt` from the packages the app uses, and every installer contains it. Run `npm run licenses` and commit the file after adding or removing a package; a test checks this. Check the license of a new package first: MIT, BSD, ISC, Apache-2.0 and OFL are fine, GPL, AGPL and LGPL are not.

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

1. Bump `version` in `package.json` and add an entry at the top of `src/shared/changelog.ts` (shown in-app as "What's New"); mirror it in `CHANGELOG.md`. Write it for users: say directly what is new, changed or fixed and where to find it, without a story. At most 8 entries of about 250 characters. Every entry needs at least one picture (`shots`): the window shows one slide per entry, and the release notes on GitHub show them too. Several pictures of one entry fade into each other. Files are in `src/renderer/whatsnew/shots/<version>-<name>.webp`, or one of the tour's.
2. `npm run typecheck && npm test && npm run secrets:scan`
3. Commit, then tag and push:
   ```bash
   git push origin main
   git tag v0.8.1
   git push origin v0.8.1
   ```
   Push `main` **before** creating the tag. A tag made on an older local commit starts a release of the wrong code; the workflow refuses it when the version doesn't match `package.json`.
4. The **Release** workflow writes friendly release notes (download guide + the changelog entry, via `scripts/release-notes.mjs` — preview with `node scripts/release-notes.mjs <version>`), builds Windows, macOS and Linux installers into a draft release, then signs and attaches the live patch (`live-patch.json` + zip) and `Nebulore-<version>.mcpb`, and publishes the release.

### When a release adds or changes a native module

A live patch only replaces Nebulore's JavaScript (`dist/`, `dist-electron/`). If a release adds or upgrades a **native module** (for example `node-pty` in 0.9.0) or changes the Electron version, a live patch would run the new code on an old install that lacks those binaries. It would also report the install as up to date, so the full installer would never be offered.

For such a release, publish **without** a live patch: set `"osmium": { "livePatch": false }` in `package.json` before tagging, or untick *Attach a signed live patch* in a manual run (below). Existing installs then take the full installer.

`"osmium": { "minInstallerVersion": "x.y.z" }` is written into `live-patch.json`. From 0.10.0 on, installs older than that version skip the patch and are offered the full installer, so later releases can ship live patches again safely.

Installs **older than 0.10.0** don't read `minInstallerVersion`, so they would still accept a later live patch. Before attaching a live patch again (e.g. 0.9.1 after 0.9.0 added `node-pty`), make sure new features degrade gracefully when the native module is missing. The terminal already shows an error instead of crashing.

### Manual runs (finish or repair a release)

**Actions → Release → Run workflow**, from `main`:

- **tag**: an existing tag, e.g. `v0.9.0`. The code is always built from the tag.
- **platforms**: `windows,macos,linux`, a subset, or `none` (only sign/attach and publish what the draft already has).
- **live patch**: see above.

The Mac apps for Apple and Intel chips are both built on GitHub's Intel Macs (`macos-15-intel`). Apple ones (`macos-latest`) often have no machine free, and GitHub cancels such a job after 15 minutes; they are only the second try. Windows and Linux are published without waiting for the Mac build. It is added to the release when it finishes, and the notes are updated. If both tries fail, run the workflow again with `platforms: macos` and the live patch unticked.

The Mac apps are signed ad hoc (`"identity": "-"`), which Apple chips need to run them. Without a paid Apple Developer ID, macOS still asks people to confirm the first start, and the app can't replace itself, so **Update** opens the download page on a Mac. `npm run check:mac` checks both apps and starts one; CI runs it on every push to `main`.

### Stamp packs for maps

Each pack in `stamp-packs/` belongs to one release: the one in its `release` field in `src/shared/map/stampCatalog.json`, or `v0.30.0` without one (0.36 added ten packs with `v0.36.0`). The workflow attaches them to that release, and installed copies download them from there, so don't delete these releases or their `osmium-stamps-*.webp` files. `stampCatalog.json` lists what is in each pack with its size and SHA-256. To change a pack, give it a new file name and the release that brings it. `node scripts/map-packs.mjs check` compares the released files with the list.

## What clients do

From 0.10.0, **Settings → Updates → Check for updates** (and a quiet check at start-up and every 6 hours) asks the GitHub API for the latest release of `Dzolver/Osmium`. It shows the release's *What's new* bullets and a title-bar button, and a message at the bottom right with **Update now** and **Later** (quiet for a day). Nothing downloads until the user clicks **Update**:

- **Live patch** (small, no reinstall): when the release has a signed `live-patch.json` and the install meets its `minInstallerVersion`. Verified against the embedded public key, downloaded with progress, applied on restart.
- **Full installer** (electron-updater, `latest*.yml`): otherwise, on the Windows installer and AppImage. Downloaded inside the app with progress; installed on restart.
- **Download page**: the Mac, the portable `.exe`, `.deb` installs, or a release with no build for that platform yet.

Installs from 0.8.0 to 0.9.x use the older updater: live patch first, otherwise electron-updater in the background. Installs older than 0.8.0 lack the signature-verifying bootstrap, so they always get the full installer.

## Windows code signing

See [CODE-SIGNING.md](CODE-SIGNING.md) — adding the `WINDOWS_SIGN_COMMAND` secret is all that's needed once a certificate is available.

## Local builds

`npm run package:win|linux|mac` builds installers into `release/` and signs the live patch with `.secrets/osmium-patch-signing.key` if present (unsigned patches are rejected by clients). Uploading is up to you — CI is the normal path.

## Tour screenshots

The welcome tour (`src/renderer/tour/`) shows real screenshots of the app, taken from a small invented sample world. When a release changes what those screens look like, refresh them before tagging:

```bash
npm run build
PLAYWRIGHT=<path to playwright-core/index.mjs> xvfb-run -a node scripts/tour-shots/capture.mjs   # drop xvfb-run on Windows/macOS
```

This writes `src/renderer/tour/shots/*.webp` (needs `ffmpeg`). The pictures for the update window go to `src/renderer/whatsnew/shots/`: write a function for them in the same script (`years` for 0.34), run `node scripts/tour-shots/capture.mjs news`, build again, then `… capture.mjs window` for the window itself. Check them by eye, then commit them with the release. The sample world is in `scripts/tour-shots/sample-vault.mjs`; keep it free of real names and personal data.

## Speech engine and models

- `npm run build` runs `scripts/fetch-speech.mjs`, which puts the built-in speech model and the voice detector in `build/speech` (not in git) and checks them against the hashes in `src/shared/speechModels.ts`.
- The engine (`sherpa-onnx-node`, pinned to one version) is copied beside the app for each platform. `scripts/before-pack.cjs` gets it for the other Mac architecture and checks it against `package-lock.json`.
- `npm run speech:check` runs recognition on a short recording. CI does this on Windows, Linux and both kinds of Mac.
- `npm run speech:downloads` downloads the optional models as users do. CI does this every week on Windows and Linux. If it fails because a file was replaced at its source, compare the new files with the old ones, then add their sizes and SHA-256. Keep the old ones as `earlier` if the model is the same, so installed copies stay valid.
- To change a model, update its size and SHA-256 in `src/shared/speechModels.ts` from files you have checked yourself, and update `docs/SPEECH-NOTICES.md`.
