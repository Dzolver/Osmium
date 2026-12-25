// Captures the welcome tour's screenshots from the sample vault into src/renderer/tour/shots/*.webp.
//   npm run build && node scripts/tour-shots/capture.mjs
// Needs playwright-core (PLAYWRIGHT=<path to playwright-core/index.mjs> or a local install), ffmpeg on
// PATH, and a display (xvfb-run on Linux). OSM_EXE=<packaged binary> captures a packaged build.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const pw = process.env.PLAYWRIGHT ? await import(pathToFileURL(process.env.PLAYWRIGHT).href) : await import('playwright-core');
const out = path.join(repo, 'src/renderer/tour/shots');
await fs.mkdir(out, { recursive: true });

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'osm-tour-'));
const vault = path.join(home, 'Lantern Coast');
execFileSync('node', [path.join(here, 'sample-vault.mjs'), vault]);
const ud = path.join(home, '.config', 'osmium');
await fs.mkdir(ud, { recursive: true });
const version = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf-8')).version;
await fs.writeFile(
  path.join(ud, 'osmium-app.json'),
  JSON.stringify({ recentVaults: [{ path: vault, name: 'Lantern Coast', lastOpenedAt: Date.now() }], lastVaultPath: vault, lastSeenVersion: version, tourSeen: true })
);

const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config') };
const electronBin = process.env.ELECTRON ?? path.join(repo, 'node_modules/electron/dist/electron');
const app = await pw._electron.launch(
  process.env.OSM_EXE ? { executablePath: process.env.OSM_EXE, args: ['--no-sandbox'], env } : { executablePath: electronBin, args: ['--no-sandbox', repo], env }
);
const win = await app.firstWindow();
const errors = [];
win.on('pageerror', (e) => errors.push(e.message));
await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  w.setContentSize(1440, 810);
});
await win.waitForSelector('.tree-row', { timeout: 120000 });
await win.waitForTimeout(800);
const cont = await win.$('button:has-text("Continue to Vault")');
if (cont) await cont.click();
await win.click('.tree-row');

const tmp = path.join(home, 'png');
await fs.mkdir(tmp);
const shot = async (name) => {
  await win.waitForTimeout(700);
  const png = path.join(tmp, `${name}.png`);
  // Not page.screenshot(): it crops the window when the interface is scaled.
  const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await fs.writeFile(png, Buffer.from(b64, 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1280:-2', '-c:v', 'libwebp', '-quality', '82', path.join(out, `${name}.webp`)]);
  console.log('shot', name);
};
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const openNote = async (name) => {
  await win.keyboard.press(`${mod}+o`);
  await win.waitForSelector('.modal-card input', { timeout: 10000 });
  await win.keyboard.type(name);
  await win.waitForTimeout(900);
  await win.keyboard.press('Enter');
  await win.waitForSelector('.cm-content', { timeout: 10000 });
  await win.waitForTimeout(400);
};
const esc = () => win.keyboard.press('Escape');

await openNote('Welcome');
await shot('welcome');

await win.keyboard.press(`${mod}+g`);
await win.waitForSelector('canvas', { timeout: 10000 });
await win.waitForTimeout(3500);
await shot('graph');

await openNote('Saltmere');
await win.click('.cm-line:has-text("The oldest lantern town")', { position: { x: 4, y: 6 } });
await shot('milestones');

await openNote('Tobin Ash');
await win.click('.nd-link:has-text("Move")');
await win.click('input[aria-label="Add a place"]');
await win.waitForSelector('.nd-list');
await shot('tags');
await esc();

await win.keyboard.press(`${mod}+n`);
await win.waitForSelector('.new-note');
await win.keyboard.type('Kestrel Vane');
await win.click('.template-card:has-text("Profile")');
await shot('templates');
await esc();

await win.keyboard.press(`${mod}+n`);
await win.waitForSelector('.new-note');
await win.keyboard.type('Festival plan');
await win.keyboard.press('Enter');
await win.waitForTimeout(900);
await win.click('.cm-content');
await win.keyboard.press(`${mod}+End`);
await win.keyboard.type('1. Light the harbor\nFeed everyone\n');
await win.keyboard.press('Tab');
await win.keyboard.type('Bread from Saltmere\nFish from Brindlehook\n');
await win.keyboard.press('Enter');
await win.keyboard.type('Dance until the lamps go out\n');
await win.keyboard.press('Enter');
await win.keyboard.type('\n[] Hang the lanterns\nTune the fiddles\nWarn the gulls');
await win.click('.cm-list-box');
await win.click('.nd-toggle');
await shot('writing');
await win.click('.nd-toggle');

await win.keyboard.press('Control+`');
await win.waitForSelector('.terminal-panel .xterm');
await win.waitForTimeout(800);
// A plain prompt: no user or computer name in the picture.
await win.keyboard.type("PS1='$ '; clear\n");
await win.waitForTimeout(400);
await win.keyboard.type('ls\n');
await shot('workspace');
await win.click('button[title^="Close terminal panel"]');

await openNote('Ilse Corran');
await win.click('.nd-link:has-text("Move")');
await win.waitForTimeout(500);
await shot('lifespan');

await win.keyboard.press(`${mod}+p`);
await win.waitForSelector('.command-palette', { timeout: 5000 });
await win.keyboard.type('open');
await shot('palette');
await esc();

await win.keyboard.press(`${mod}+Shift+y`);
await win.waitForSelector('.chronology-view', { timeout: 10000 });
await win.click('.chronology-mode button:has-text("List")').catch(() => undefined);
await shot('chronology');
const setup = await win.$('button:has-text("Timeline setup")');
if (setup) {
  await setup.click();
  await shot('timeline');
  await win.click('button:has-text("Hide setup")');
} else {
  await fs.copyFile(path.join(out, 'chronology.webp'), path.join(out, 'timeline.webp'));
}

await win.click('.chronology-mode button:has-text("Strata")');
await win.waitForFunction(() => /buildings/.test(document.querySelector('.strata-stats')?.textContent ?? ''), null, { timeout: 60000 });
await win.waitForFunction(() => !document.querySelector('.strata-busy'), null, { timeout: 60000 });
const panelOpen = async () => Boolean(await win.$('.strata-controls'));
if (await panelOpen()) await win.click('button[aria-label="Strata controls"]');
await win.waitForTimeout(1500);
await shot('strata');
await win.click('button[aria-label="Strata controls"]');
await win.waitForSelector('.strata-controls');
await shot('strata-controls');

const sss = await win.$('button.sss-ribbon-btn');
if (sss) {
  await sss.click();
  await win.waitForTimeout(800);
  // A fresh install asks for a profile first.
  const nameBox = await win.$('input[placeholder^="e.g. Erica"]');
  if (nameBox) {
    await nameBox.fill('Ada Lantern');
    await win.click('button:has-text("Save Profile")');
    await win.waitForTimeout(800);
    if (!(await win.$('.modal-card'))) await sss.click();
    await win.waitForTimeout(1200);
  }
  const claim = await win.$('button:has-text("Claim Vault Ownership")');
  if (claim) {
    await claim.click();
    await win.waitForTimeout(1500);
  }
  await shot('sss');
  await esc();
} else console.log('no live-session button found');

await app.close();
if (errors.length) console.log('page errors:', errors);
await fs.rm(home, { recursive: true, force: true });
