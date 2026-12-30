# Code signing (removing "Unknown publisher" on Windows)

## Why Windows warns

Windows decides who published a program **only from its Authenticode signature** — a code-signing certificate issued to the publisher. Nebulore's installer is not signed yet, so Windows shows *"Unknown publisher"* and SmartScreen shows *"Windows protected your PC"*, no matter what name the installer contains.

Since 0.8.1 the installer and app already carry **Soul Render Studios** as the company in their file details, "Apps & features" and the Linux packages. Signing is the remaining step.

## What signing does (and doesn't) do

- ✅ The **Publisher** line in Windows prompts shows *Soul Render Studios* (verified).
- ✅ Users can tell the file is genuine and unmodified.
- ⚠️ SmartScreen can **still** show a warning for a while: it also builds *reputation* per file and per publisher from real downloads. EV certificates no longer skip this (changed in 2024); OV and EV certificates behave the same. Keep signing every release with the same certificate so reputation accumulates.

## Options for Soul Render Studios

1. **Microsoft Artifact Signing** (formerly Trusted Signing) — Microsoft-managed signing billed monthly. At the time of writing, public-trust identity validation is only open to organisations in the USA, Canada, the EU and the UK, so it's only an option if the company is registered there.
2. **An OV code-signing certificate from a certificate authority** (e.g. SSL.com, Certum, Sectigo, DigiCert, GlobalSign), issued to the registered company *Soul Render Studios*. Since 2023 the private key must live on a hardware token or in the CA's **cloud signing service**; choose a cloud service (e.g. SSL.com eSigner, Certum SimplySign) so GitHub Actions can sign automatically.

## Turning signing on (no code changes needed)

The Windows build already calls `scripts/sign-windows.cjs`, which signs every executable **only if** a signing command is configured:

1. Install/obtain your CA's command-line signing tool and test it locally on one `.exe`.
2. Add a repository secret **`WINDOWS_SIGN_COMMAND`** containing that command, with `{file}` where the file path goes. Store any passwords/TOTP secrets as part of that secret (or as additional secrets your command reads) — never in the repository.
   - SSL.com eSigner example: `CodeSignTool sign -username=… -password=… -totp_secret=… -input_file_path={file} -override`
   - signtool example: `signtool sign /tr http://timestamp.digicert.com /td sha256 /fd sha256 /a {file}`
   (If the tool needs installing on the runner, add an install step to the *Build Windows* job in `.github/workflows/release.yml`.)
3. Release as usual. The build log shows `signing … (Soul Render Studios)` for each file.
4. After the **first signed release** is out, set `"publisherName": ["Soul Render Studios"]` under `build.win` in `package.json`. From then on the auto-updater refuses Windows installers that aren't signed by the company. (Don't set it before releases are signed — it would block updates.)

macOS has an equivalent (Apple Developer ID + notarization); see electron-builder's documentation when you're ready.
