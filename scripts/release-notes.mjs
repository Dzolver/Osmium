// Generates user-friendly GitHub release notes for a version.
// Usage: node scripts/release-notes.mjs <version> [--without-mac] > notes.md
//   --without-mac  the macOS build isn't in the release yet (e.g. no GitHub Mac runners were free);
//                  the Mac row points to the previous release instead of missing files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const withoutMac = args.includes('--without-mac');
const version = args.find((a) => !a.startsWith('--')) || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')).version;
const repo = 'Dzolver/Osmium';
const dl = (file) => `https://github.com/${repo}/releases/download/v${version}/${file}`;
const link = (file) => `[${file}](${dl(file)})`;

const tmp = path.join(os.tmpdir(), `osmium-changelog-${process.pid}.cjs`);
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/shared/changelog.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: tmp,
  logLevel: 'silent',
});
const { CHANGELOG_ENTRIES } = createRequire(import.meta.url)(tmp);
fs.rmSync(tmp, { force: true });
const entry = CHANGELOG_ENTRIES.find((e) => e.version === version);

const lines = [];
const asset = (f) => `https://raw.githubusercontent.com/${repo}/main/docs/assets/${f}`;
// GitHub shows the #gh-*-mode-only image that matches the reader's theme.
lines.push(`<img src="${asset('soulrender-mark-dark.svg')}#gh-light-mode-only" alt="" width="34" align="left"><img src="${asset('soulrender-mark-light.svg')}#gh-dark-mode-only" alt="" width="34" align="left">`);
lines.push('');
lines.push(`**Nebulore ${version}**${entry ? ` — ${entry.title}` : ''}<br>`);
lines.push('<sub>by Soul Render Studios</sub>');
lines.push('<br clear="left">');
lines.push('');
lines.push('## ⬇️ Which file should I download?');
lines.push('');
lines.push('| Your computer | Download this |');
lines.push('| --- | --- |');
lines.push(`| 🪟 **Windows** 10 or 11 | ${link(`Nebulore-Setup-${version}.exe`)} — installer *(recommended)* |`);
lines.push(`| 🪟 Windows, without installing | ${link(`Nebulore-${version}-portable.exe`)} — runs straight from a folder or USB stick |`);
if (withoutMac) {
  lines.push(
    `| 🍎 **Mac** | Being built — it is added to this page when it is ready. Until then, keep using your current version or get it from the [previous releases](https://github.com/${repo}/releases) |`
  );
} else {
  lines.push(`| 🍎 **Mac with Apple chip** (M1, M2, M3, M4…) | ${link(`Nebulore-${version}-mac-arm64.dmg`)} |`);
  lines.push(`| 🍎 **Mac with Intel chip** | ${link(`Nebulore-${version}-mac-x64.dmg`)} |`);
}
lines.push(`| 🐧 **Linux** — Ubuntu, Debian, Mint, Pop!_OS | ${link(`Nebulore-${version}-linux-amd64.deb`)} |`);
lines.push(`| 🐧 **Linux** — any other distribution | ${link(`Nebulore-${version}-linux-x86_64.AppImage`)} |`);
lines.push('');
if (!withoutMac) {
  lines.push('**Not sure which Mac you have?** Click the Apple menu → *About This Mac*. If it says **Chip: Apple M…**, choose *Apple chip*; if it says **Processor: Intel**, choose *Intel*.');
  lines.push('');
}
lines.push('**Already using Nebulore, or Osmium as it was called?** On Windows and with the Linux AppImage you don’t need to download anything: choose **Update now** in Nebulore. On a Mac, download the new version and replace the old one in *Applications*.');
lines.push('');
if (entry) {
  lines.push("## ✨ What's new");
  lines.push('');
  // With pictures since 0.34: the first of each point, from the tag, so that they stay with this version.
  const folder = (name) => ['src/renderer/whatsnew/shots', 'src/renderer/tour/shots'].find((d) => fs.existsSync(path.join(root, d, `${name}.webp`)));
  for (const h of entry.highlights) {
    const shot = h.shots?.[h.shots.length > 2 ? 1 : 0];
    // Nebulore reads these bullets for its update message (extractHighlights), so a picture goes below its bullet.
    lines.push(`- **${h.category}** — ${h.description}`);
    if (shot) lines.push('', `  <img src="https://raw.githubusercontent.com/${repo}/v${version}/${folder(shot)}/${shot}.webp" alt="" width="720">`, '');
  }
  lines.push('');
}
lines.push('## 🚀 Opening Nebulore for the first time');
lines.push('');
lines.push('- **Windows:** if you see *“Windows protected your PC”*, click **More info → Run anyway**. This appears for apps that aren’t yet widely downloaded or code-signed.');
if (!withoutMac) lines.push('- **Mac:** open the `.dmg` and drag Nebulore into *Applications*. If macOS says it *can’t be opened* or *is damaged*, open **Terminal** and run `xattr -cr /Applications/Nebulore.app`, then open Nebulore again.');
lines.push('- **Linux (AppImage):** right-click the file → *Properties* → allow it to run as a program (or run `chmod +x` on it), then double-click.');
lines.push('');
lines.push('<details><summary>Other files in this release (you can ignore these)</summary>');
lines.push('');
lines.push(`- \`Nebulore-${version}.mcpb\` — the Claude Desktop extension. The easiest way to install it is inside Nebulore: **Settings → Plugins → Install in Claude Desktop**.`);
lines.push('- `latest.yml`, `latest-mac.yml`, `latest-linux.yml`, `*.blockmap`, `live-patch*` — used by Nebulore’s automatic updater. Every update is signed and verified before it’s applied.');
if (!withoutMac) lines.push(`- \`*-mac-*.zip\` — the same Mac app as the \`.dmg\`, used for automatic updates.`);
lines.push('');
lines.push('</details>');
lines.push('');
lines.push(`Full history: [CHANGELOG.md](https://github.com/${repo}/blob/v${version}/CHANGELOG.md)`);
process.stdout.write(`${lines.join('\n')}\n`);
