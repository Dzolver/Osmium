// Captures the welcome tour's screenshots from the sample vault into src/renderer/tour/shots/*.webp.
//   npm run build && node scripts/tour-shots/capture.mjs
// Needs playwright-core (PLAYWRIGHT=<path to playwright-core/index.mjs> or a local install), ffmpeg on
// PATH, and a display (xvfb-run on Linux). OSM_EXE=<packaged binary> captures a packaged build;
// OSM_ARGS=<more switches> helps on computers without a graphics card (maps need WebGL 2).
// `node capture.mjs maps` makes only the pictures of sheets and maps, `export` only the one of the export window,
// `paper` those of paper and quill, `looks` those of map styles, stamps and lists, `family` those of family trees, `years` those of maps over time, and `brand` those of the logo, `pages` those of the page of a book, `borders` those of borders and map pictures, and `news` those of the update window (into src/renderer/whatsnew/shots).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const pw = process.env.PLAYWRIGHT ? await import(pathToFileURL(process.env.PLAYWRIGHT).href) : await import('playwright-core');
const out = path.join(repo, 'src/renderer/tour/shots');
const news = path.join(repo, 'src/renderer/whatsnew/shots');
await fs.mkdir(out, { recursive: true });
await fs.mkdir(news, { recursive: true });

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
// Sharp enough for a large tour window.
const args = ['--no-sandbox', '--force-device-scale-factor=1.34', ...(process.env.OSM_ARGS ?? '').split(' ').filter(Boolean)];
const errors = [];
const launch = async () => {
  const a = await pw._electron.launch(process.env.OSM_EXE ? { executablePath: process.env.OSM_EXE, args, env } : { executablePath: electronBin, args: [...args, repo], env });
  const w = await a.firstWindow();
  w.on('pageerror', (e) => errors.push(e.message));
  return [a, w];
};
const tmp = path.join(home, 'png');
await fs.mkdir(tmp);
const picture = async (from, name, dir = out) => {
  await from.firstWindow().then((w) => w.waitForTimeout(700));
  const png = path.join(tmp, `${name}.png`);
  // Not page.screenshot(): it crops the window when the interface is scaled.
  const b64 = await from.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  await fs.writeFile(png, Buffer.from(b64, 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1920:-2', '-c:v', 'libwebp', '-quality', '80', path.join(dir, `${name}.webp`)]);
  console.log('shot', name);
};
async function books() {
  const chapter = (text) => `---\ntags: [chapter]\n---\n${text}\n`;
  const lamp = `The first lamp on the quay went out a little after midnight, and nobody in Saltmere saw it but Maren Vos.

She counted them again from the window, the way the Tidewardens had taught her. Nineteen. There had been twenty since before she was born.

“You should sleep,” said Ilse Corran from the stairs.

“So should whoever is down there with a bucket.”

---

By the time they reached Brindlehook the fog had come in, and the road was only the sound of their own boots.`;
  for (const [title, shelf, goal, list] of [
    ['The Twentieth Lamp', 'Lantern Coast', 60000, [['The Quay', lamp, 1], ['A Bucket of Salt', lamp, 60], ['Fog on the Road', lamp, 45], ['Untitled chapter', lamp, 22]]],
    ['Salt and Oath', 'Lantern Coast', 90000, [['One', lamp, 700]]], ['The Glassmakers', 'Lantern Coast', 70000, [['One', lamp, 90]]], ['Winter Harbor', 'Short stories', 8000, [['One', lamp, 48]]],
  ]) {
    const dir = path.join(vault, 'Books', title);
    await fs.mkdir(dir, { recursive: true });
    for (const [name, text, times] of list) await fs.writeFile(path.join(dir, `${name}.md`), chapter(Array(times).fill(text).join('\n\n')));
    await fs.writeFile(path.join(dir, `${title}.md`), `---\ntags: [book]\nbook: true\nauthor: "Mara Quill"\nshelf: "${shelf}"\ngoal: ${goal}\n---\n# ${title}\n\n## Chapters\n\n${list.map(([n], i) => `${i + 1}. [[Books/${title}/${n}|${n}]]`).join('\n')}\n`);
  }
  const [app, win] = await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.waitForSelector('.tree-row', { timeout: 120000 });
  await win.waitForTimeout(1500);
  await win.click('[aria-label="Books"]');
  await win.waitForSelector('.shelf .book');
  await win.waitForTimeout(4000);
  await picture(app, 'books');
  await win.click('.book[aria-label^="The Twentieth Lamp"]');
  await win.waitForSelector('.editor-host.chapter .cm-content');
  await win.waitForTimeout(1200);
  await win.click('.note-name-mark:has-text("Tidewardens")');
  await win.waitForTimeout(4500);
  await picture(app, 'book-write');
  await app.close();
}
async function exportWindow() {
  const [app, win] = await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.waitForSelector('.tree-row', { timeout: 120000 });
  await win.waitForTimeout(800);
  await win.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+p`);
  await win.waitForSelector('.command-palette', { timeout: 5000 });
  await win.keyboard.type('Export the whole vault');
  await win.waitForTimeout(400);
  await win.keyboard.press('Enter');
  await win.waitForSelector('.export-list li');
  await win.click('.export-looks button:has-text("Novel")');
  await win.waitForFunction(() => document.querySelector('.preview-frame canvas')?.dataset.page && !document.querySelector('.preview-busy') && !document.querySelector('.preview-pages.stale'), null, { timeout: 60000 });
  await win.fill('[aria-label="Page number"]', '19');
  await win.press('[aria-label="Page number"]', 'Enter');
  await win.waitForTimeout(3000);
  await picture(app, 'export');
  await app.close();
}
const part = process.argv[2];
if (part === 'export') await exportWindow();
else if (part === 'books') await books();
else if (part === 'window') await updateWindow();
else if (part === 'family') await family();
else if (part === 'looks') await looks();
else if (part === 'paper') await paper();
else if (part === 'licenses') await licenses();
else if (part === 'brand') await brand();
else if (part === 'pages') await pages();
else if (part === 'split') await split();
else if (part === 'borders') await borders();
else if (part === 'years' || part === 'news') await years(part === 'years');
else {
  if (part !== 'maps') {
    await rest();
    await exportWindow();
    await books();
  }
  await sheetsAndMaps();
  if (part !== 'maps') await years(true);
  if (part !== 'maps') await family();
  if (part !== 'maps') await looks();
  if (part !== 'maps') await paper();
}
if (errors.length) console.log('page errors:', errors);
await fs.rm(home, { recursive: true, force: true });

async function rest() {
const [app, win] = await launch();
await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  w.setContentSize(1440, 810);
});
await win.waitForSelector('.tree-row', { timeout: 120000 });
await win.waitForTimeout(800);
const cont = await win.$('button:has-text("Continue to Vault")');
if (cont) await cont.click();
await win.click('.tree-row');

const shot = (name) => picture(app, name);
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

const sss = await win.$('button.share-btn');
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
  const claim = await win.$('button:has-text("This is my vault")');
  if (claim) {
    await claim.click();
    await win.waitForTimeout(1500);
  }
  await shot('sss');
  await esc();
} else console.log('no live-session button found');

await app.close();
}

/** The sample world of the app itself, with a sheet added. */
/** The world vault, opened, and what one does in it. */
async function openWorld(more = '') {
  const world = path.join(home, 'Aethelgard');
  const bundle = path.join(home, 'make.mjs');
  await fs.writeFile(path.join(home, 'make.ts'), `
    import fs from 'node:fs';
    import { createSampleWorldbuildingVault } from '${repo}/src/main/services/sampleVault';
    import { cellKey, emptyBook } from '${repo}/src/shared/sheet/model';
    import { createXlsx } from '${repo}/src/shared/sheet/xlsxWrite';
    const dir = process.argv[2];
    await createSampleWorldbuildingVault(dir);
    const book = emptyBook('Harvest');
    const tab = book.tabs[0];
    book.looks.push({ bold: true, fill: '#2F5A78', color: '#FFFFFF' }, { bold: true, fill: '#E9DCC0', color: '#30201A' }, { format: '#,##0' }, { bold: true, format: '#,##0' }, { fill: '#DCE8D2', color: '#26361C', format: '#,##0' });
    const [head, name, num, sum, best] = [1, 2, 3, 4, 5].map((i) => book.looks.length - 6 + i);
    ['Town', 'Grain', 'Fish', 'Wool', 'Salt', 'Total'].forEach((v, c) => tab.cells.set(cellKey(0, c), { v, s: head }));
    const rows = [['Fenmoor', 420, 35, 180, 12], ['Ulhaven', 310, 220, 40, 95], ['Perstead', 505, 60, 210, 0], ['Varden', 95, 340, 25, 160], ['Calbury', 260, 145, 130, 44], ['Elford', 480, 20, 265, 0], ['Lingard', 150, 280, 60, 210], ['Holria', 205, 90, 175, 18]];
    rows.forEach((r, i) => {
      r.forEach((v, c) => tab.cells.set(cellKey(i + 1, c), { v, s: c ? (Number(v) >= 300 ? best : num) : name }));
      tab.cells.set(cellKey(i + 1, 5), { v: r.slice(1).reduce((a, b) => a + Number(b), 0), f: \`SUM(B\${i + 2}:E\${i + 2})\`, s: sum });
    });
    tab.cells.set(cellKey(9, 0), { v: 'All towns', s: head });
    for (let c = 1; c < 6; c++) { const L = 'ABCDEF'[c]; tab.cells.set(cellKey(9, c), { v: rows.reduce((a, r) => a + (c < 5 ? Number(r[c]) : r.slice(1).reduce((x, y) => x + Number(y), 0)), 0), f: \`SUM(\${L}2:\${L}9)\`, s: sum }); }
    fs.writeFileSync(dir + '/Harvest.xlsx', createXlsx(book));
    ${more}
    fs.writeFileSync(dir + '/Harvest report.md', '# Harvest report\\n\\nWhat the towns of [[Northern Reach]] and the south brought in this year, in carts.\\n\\n[[Harvest.xlsx]]\\n\\nVarden lives from the sea, Perstead from its fields. The [[Iron Lantern Guild]] buys the salt.\\n');
  `);
  execFileSync('npx', ['esbuild', path.join(home, 'make.ts'), '--bundle', '--platform=node', '--format=esm', "--banner:js=import{createRequire as cR}from'module';const require=cR(import.meta.url);", `--outfile=${bundle}`, '--log-level=error'], { cwd: repo });
  await fs.rm(world, { recursive: true, force: true });
  await fs.mkdir(world);
  execFileSync('node', [bundle, world]);
  await fs.writeFile(path.join(ud, 'osmium-app.json'), JSON.stringify({ recentVaults: [{ path: world, name: 'Aethelgard', lastOpenedAt: Date.now() }], lastVaultPath: world, lastSeenVersion: version, tourSeen: true }));
  const [app, win] = await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.waitForSelector('.tree-row', { timeout: 120000 });
  const wait = (t) => win.waitForTimeout(t);
  const shot = (name) => picture(app, name);
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const open = async (name) => {
    await win.keyboard.press(`${mod}+o`);
    await win.waitForSelector('.modal-card input', { timeout: 10000 });
    await win.keyboard.type(name);
    await wait(900);
    await win.keyboard.press('Enter');
    await wait(1500);
  };
  const command = async (name) => {
    await win.keyboard.press(`${mod}+p`);
    await win.waitForSelector('.command-palette', { timeout: 5000 });
    await win.keyboard.type(name);
    await wait(400);
    await win.keyboard.press('Enter');
    await wait(600);
  };
  await wait(1500);
  return { app, win, wait, shot, mod, open, command, world };
}
async function sheetsAndMaps() {
  const { app, win, wait, shot, mod, open, command } = await openWorld();
  await command('Show or hide the right');
  await open('Harvest.xlsx');
  await wait(4000);
  await shot('sheet');
  await open('Harvest report');
  await win.waitForSelector('.sheet-panel canvas', { timeout: 20000 });
  await wait(1200);
  await win.click('h1, .cm-line', { position: { x: 5, y: 5 } }).catch(() => undefined);
  await win.hover('.sheet-panel canvas');
  await shot('sheet-note');

  await command('New map');
  await win.waitForSelector('.map-new-picture[data-ready="true"]', { timeout: 60000 });
  await wait(11000);
  await shot('map-new');
  await win.keyboard.press('Escape');
  await win.click('.map-new button:has-text("Cancel")').catch(() => undefined);

  const map = async () => {
    await win.waitForSelector('.map-dock', { timeout: 60000 });
    await wait(3500);
  };
  const tool = async (name) => {
    await win.click(`.map-dock button:text-is("${name}")`);
    await wait(700);
  };
  await command('Show or hide the left');
  await open('Aethelgard.osmap');
  await map();
  const stage = await win.locator('.map-stage').boundingBox();
  const at = (x, y) => [stage.x + stage.width * x, stage.y + stage.height * y];
  const near = async (x, y, n) => {
    await win.mouse.move(...at(x, y));
    for (let i = 0; i < n; i++) { await win.mouse.wheel(0, -160); await wait(150); }
    await wait(2500);
  };
  await near(0.5, 0.62, 3);
  await tool('Terrain');
  await win.click('.map-panel button:has-text("Mountains")');
  for (let i = 0; i < 3; i++) {
    await win.mouse.move(...at(0.42, 0.5));
    await win.mouse.down();
    await win.mouse.move(...at(0.55, 0.62), { steps: 8 });
    await win.mouse.up();
    await wait(1200);
  }
  await wait(5800);
  await shot('map-terrain');
  await win.keyboard.press(`${mod}+z`);
  await win.keyboard.press('v');
  await win.keyboard.press('0');
  await wait(2500);
  await tool('Text');
  const write = async (x, y, style, words) => {
    if (await win.locator('.map-panel textarea').count()) await win.mouse.click(...at(0.02, 0.1));
    await wait(300);
    await win.mouse.click(...at(x, y));
    await wait(400);
    await win.keyboard.type(words);
    await win.click(`.map-styles button:has-text("${style}")`);
    await wait(900);
  };
  await write(0.4, 0.77, 'Sea', 'The Quiet Sea');
  await write(0.4, 0.42, 'Kingdom', 'AETHELGARD');
  const arch = win.locator('.map-range:has-text("Arch") input');
  await arch.focus();
  for (let i = 0; i < 14; i++) await win.keyboard.press('ArrowRight');
  await arch.blur();
  await wait(4000);
  await shot('map-text');
  await win.keyboard.press('Escape');
  await win.click('.map-dock button:text-is("Look")');
  await win.keyboard.press('0');
  await wait(1500);
  await near(0.62, 0.3, 3);
  await tool('Notes');
  await win.fill('.map-panel input[type="search"]', 'quartz');
  await wait(500);
  await win.click('.map-note');
  await win.mouse.click(...at(0.4, 0.52));
  await wait(6500);
  await win.fill('.map-card input', 'Quartz mine').catch(() => undefined);
  await shot('map-notes');
  await win.keyboard.press('Escape');
  await win.keyboard.press('v');
  await win.click('.map-search input');
  await win.keyboard.type('harbor');
  await wait(600);
  await win.keyboard.press('Enter');
  await win.waitForSelector('.map-card', { timeout: 30000 });
  await wait(4000);
  await win.click('.map-search input');
  await win.fill('.map-search input', 'spire');
  await wait(1500);
  await shot('map-travel');
  await win.keyboard.press('Escape');
  await command('Show or hide the left');
  await open('Aethelgard.md');
  await win.waitForSelector('.map-embed .map-buttons', { timeout: 60000 });
  await wait(3500);
  await win.hover('.map-embed');
  await shot('map-note');
  await app.close();
}

/** Maps over time, the tour of a new world, and (with `tour` false: only) the update window. */
async function years(tour) {
  const { app, win, wait, shot, open, command, world } = await openWorld();
  const news1 = (name) => picture(app, name, news);
  const at = async () => {
    const b = await win.locator('.map-stage').boundingBox();
    return (x, y) => [b.x + b.width * x, b.y + b.height * y];
  };
  const year = async (y) => {
    const field = win.locator('.time-year input').first();
    await field.fill(String(y));
    await field.press('Enter');
    await field.evaluate((e) => e.blur());
    await wait(3000);
  };
  await command('Show or hide the right');
  await command('Show or hide the left');
  await open('Aethelgard.osmap');
  await win.waitForSelector('.map-dock', { timeout: 60000 });
  await wait(4000);
  await win.click('[aria-label="Time scale"]');
  await wait(1200);
  for (const [i, y] of [[1, 350], [2, 700], [3, 1200]]) {
    await year(y);
    if (tour) await shot(`map-time-${i}`);
  }
  if (tour) {
    await win.click('.map-dock button:text-is("Stamps")');
    await wait(600);
    await win.click('.map-panel button:has-text("more stamps")');
    await wait(1500);
    await shot('map-packs');
    await win.keyboard.press('Escape');
    await win.click('.map-dock button:text-is("Look")');
    await wait(600);
  }
  // Closer, while the years pass.
  const p = await at();
  await win.mouse.move(...p(0.68, 0.66));
  for (let i = 0; i < 4; i++) { await win.mouse.wheel(0, -160); await wait(150); }
  await wait(2500);
  for (const [i, y] of [[1, 390], [2, 640], [3, 780], [4, 910]]) {
    await year(y);
    await wait(6000);
    await news1(`0.34.0-play-${i}`);
  }
  await win.keyboard.press('0');
  // A place with its years.
  await year(871);
  await win.click('.map-search input');
  await win.keyboard.type('ulhaven');
  await wait(700);
  await win.keyboard.press('Enter');
  await wait(3000);
  await win.click('.map-card button:has-text("Edit place")');
  await wait(1200);
  await news1('0.34.0-years');
  await win.keyboard.press('Escape');
  await win.click('.map-dock button:text-is("Look")');
  // A note leaves the map in 1100.
  await year(1100);
  await win.click('.map-search input');
  await win.fill('.map-search input', 'ashen bastion');
  await wait(700);
  await win.keyboard.press('Enter');
  await wait(3500);
  await win.fill('.map-search input', '');
  await win.evaluate(() => document.activeElement?.blur());
  await wait(500);
  await win.hover('[aria-label="Take Iron Lantern Guild off the map"]');
  await news1('0.34.0-notes-1');
  await win.click('[aria-label="Take Iron Lantern Guild off the map"]');
  await wait(1200);
  await news1('0.34.0-notes-2');
  await command('Open Chronology');
  await wait(3500);
  await news1('0.34.0-shared-1');
  await win.click('.chronology-mode button:has-text("Strata")');
  await wait(6000);
  if (await win.$('.strata-controls')) await win.click('[title="Strata controls"]').catch(() => undefined);
  await win.click('[title="Show the whole city"]');
  await wait(5000);
  await news1('0.34.0-shared-2');
  await app.close();
  await started();
}

/** The dialog for a new vault, then the tour of a new world. */
async function started() {
  const file = path.join(ud, 'osmium-app.json');
  const config = JSON.parse(await fs.readFile(file, 'utf-8'));
  await fs.writeFile(file, JSON.stringify({ ...config, lastVaultPath: undefined }));
  const [app, win] = await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.click('button:has-text("New vault")', { timeout: 60000 });
  await win.waitForTimeout(1200);
  await picture(app, '0.34.0-vault-1', news);
  await app.close();
  await fs.writeFile(file, JSON.stringify(config));
  const [app2, win2] = await launch();
  await app2.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win2.waitForSelector('.tree-row', { timeout: 120000 });
  await win2.waitForTimeout(2000);
  await win2.keyboard.press('Control+p');
  await win2.keyboard.type('world-building tour');
  await win2.waitForTimeout(500);
  await win2.keyboard.press('Enter');
  await win2.waitForTimeout(1500);
  await win2.keyboard.press('ArrowRight');
  await win2.waitForTimeout(6000);
  await picture(app2, '0.34.0-vault-2', news);
  await app2.close();
  await updateWindow();
}

/** The window that shows what is new. Build after its other pictures are made. */
async function updateWindow() {
  const file = path.join(ud, 'osmium-app.json');
  const config = JSON.parse(await fs.readFile(file, 'utf-8'));
  await fs.writeFile(file, JSON.stringify({ ...config, lastSeenVersion: '0.0.1' }));
  const [app, win] = await launch();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.waitForSelector('.whatsnew', { timeout: 120000 });
  await win.waitForTimeout(6000);
  await picture(app, `${version}-news`, news);
  await app.close();
}

/** Family trees: one that grows, the one of the example world, and who is alive. */
async function family() {
  const { app, win, wait, open, command, world } = await openWorld();
  await fs.writeFile(path.join(world, '05 - Moodboards', 'A new house.canvas'), '{"nodes":[],"edges":[]}');
  await command('Show or hide the right');
  await wait(1500);
  const shot1 = (name) => picture(app, name, news);
  await open('A new house.canvas');
  await wait(1200);
  const b = await win.locator('.bd-stage').boundingBox();
  await win.mouse.move(b.x + b.width * 0.42, b.y + b.height * 0.24);
  await win.locator('.bd-stage').focus();
  await win.keyboard.press('p');
  await wait(500);
  const write = async (text) => {
    await win.keyboard.type(text);
    await win.keyboard.press('Escape');
    await wait(700);
  };
  const add = async (as, text) => {
    await win.click(`.bd-tools .tool-text:text-is("${as}")`);
    await wait(700);
    await write(text);
  };
  const choose = async (name) => {
    await win.click(`.bd-card:has-text("${name}")`);
    await wait(500);
  };
  await write('Ada Marrow\n1102 – 1160');
  await shot1('0.35.0-tree-1');
  await add('Partner', 'Joss Marrow\n1099 – 1149');
  await add('Child', 'Cora Marrow\n1125 – 1180');
  await shot1('0.35.0-tree-2');
  await add('Sibling', 'Dell Marrow\n1128 –');
  await add('Partner', 'Una Fairweather\n1130 –');
  await add('Child', 'Finn Marrow\n1151 –');
  await add('Sibling', 'Greta Marrow\n1154 –');
  await win.click('[title="Show everything"]');
  await wait(1200);
  await choose('Dell Marrow');
  await shot1('0.35.0-tree-3');
  // A line, dashed and with a label.
  await win.keyboard.press('Escape');
  const at = await win.$$eval('.bd-edge.kin .grab', (l) => l.map((p) => { const q = p.getPointAtLength(p.getTotalLength() * 0.5); const m = p.getScreenCTM(); return [q.x * m.a + m.e, q.y * m.d + m.f, p.getBBox().height]; }));
  const flat = at.filter((x) => x[2] < 2).pop();
  await win.mouse.click(flat[0], flat[1]);
  await wait(500);
  await win.fill('.bd-label-input', 'married 1149');
  await wait(600);
  await shot1('0.35.0-line');
  await win.keyboard.press('Escape');
  await wait(300);
  await open('House Vance.canvas');
  await wait(1500);
  await win.click('[title="Show everything"]');
  await wait(1500);
  await win.keyboard.press('Escape');
  await picture(app, 'family');
  await win.click('.view-bar button:has-text("Year")');
  await wait(900);
  for (const [i, y] of [[1, 1080], [2, 1130], [3, 1160]]) {
    await win.fill('.time-year input', String(y));
    await win.keyboard.press('Enter');
    await win.evaluate(() => document.activeElement?.blur());
    await wait(1200);
    await shot1(`0.35.0-year-${i}`);
  }
  await win.click('.view-bar button:has-text("Year")');
  await wait(500);
  // Choosing whose family to build.
  await win.click('.bd-card:has-text("Lyra Vance")');
  await wait(400);
  await win.click('.bd-tools [title="More"]');
  await wait(600);
  await shot1('0.35.0-notes');
  await app.close();
}

/** The list of licenses and the theme Midnight (0.37.1). */
async function scaleOne() {
  const cfg = path.join(ud, 'osmium-app.json');
  await fs.writeFile(cfg, JSON.stringify({ ...JSON.parse(await fs.readFile(cfg, 'utf-8')), uiScale: 1 }));
}
/** The page chapters are written on, and its settings. */
async function pages() {
  const dir = path.join(vault, 'Books', 'The Twentieth Lamp');
  await fs.mkdir(dir, { recursive: true });
  const text = `The first lamp on the quay went out a little after midnight, and nobody in Saltmere saw it but Maren Vos.\n\nShe counted them again from the window, the way the Tidewardens had taught her. Nineteen. There had been twenty since before she was born, and in all that time not one of them had failed while the wind was from the south.\n\n“You should sleep,” said Ilse Corran from the stairs.\n\n“So should whoever is down there with a bucket.”\n\n---\n\nBy the time they reached Brindlehook the fog had come in, and the road was only the sound of their own boots.`;
  const more = `The road bent away from the sea, and with it went the smell of salt. Ilse walked ahead with the lantern held low. She did not look back, and Maren did not ask her to.\n\n“How many people know how to put one out?” she asked instead.\n\n“Three. You, me, and the man who taught us both.”`;
  for (const n of ['The Quay', 'A Bucket of Salt', 'Fog on the Road']) await fs.writeFile(path.join(dir, `${n}.md`), `---\ntags: [chapter]\n---\n${text}\n\n${more}\n\n---\n\n${more}\n\n${text}\n`);
  await fs.writeFile(path.join(dir, 'The Twentieth Lamp.md'), `---\ntags: [book]\nbook: true\nauthor: "Mara Quill"\n---\n# The Twentieth Lamp\n\n## Chapters\n\n1. [[Books/The Twentieth Lamp/The Quay|The Quay]]\n2. [[Books/The Twentieth Lamp/A Bucket of Salt|A Bucket of Salt]]\n3. [[Books/The Twentieth Lamp/Fog on the Road|Fog on the Road]]\n`);
  await scaleOne();
  const [app, win] = await launch();
  const wait = (t) => win.waitForTimeout(t);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 810));
  await win.waitForSelector('.tree-row', { timeout: 120000 });
  await wait(1200);
  await win.keyboard.press('Control+o');
  await wait(500);
  await win.keyboard.type('The Quay');
  await wait(600);
  await win.keyboard.press('Enter');
  await win.waitForSelector('.editor-host.chapter .cm-content');
  await win.click('[aria-label="Show or hide links, graph and outline"]');
  await wait(1500);
  const scroll = (to) => win.evaluate((y) => (document.querySelector('.editor-host.chapter .cm-scroller').scrollTop = y), to);
  await scroll(820);
  await wait(900);
  await picture(app, '0.40.0-pages', news);
  await scroll(0);
  await win.click('[data-page-settings]');
  await wait(500);
  await picture(app, '0.40.0-paper-1', news);
  await win.selectOption('.page-settings select', 'A3');
  await wait(1200);
  await picture(app, '0.40.0-paper-2', news);
  await win.selectOption('.page-settings select', 'A5');
  await wait(1200);
  await win.keyboard.press('Escape');
  await win.click('[aria-label="Show or hide the files"]');
  await win.locator('.note-tools button').last().click();
  await wait(1500);
  await win.mouse.move(5, 400);
  await picture(app, '0.40.0-spread', news);
  await win.click('[aria-label="Books"]');
  await wait(900);
  await win.click('button:has-text("New book")');
  await wait(300);
  await win.keyboard.type('The Glassmakers');
  await win.selectOption('.paper-pick select', 'Trade');
  await wait(600);
  await picture(app, '0.40.0-paper-new', news);
  await app.close();
}
/** Split view, search in a sheet, sheets and lists on a board (0.41). */
async function split() {
  const { app, win, wait, mod, open, command } = await openWorld();
  await command('Show or hide the right');
  const world = path.join(home, 'Aethelgard');
  const card = (id, x, y, text, more = {}) => ({ id, type: 'text', x, y, width: 216, height: 60, text, ...more });
  await fs.writeFile(path.join(world, 'Winter stores.canvas'), JSON.stringify({ nodes: [
    { id: 's', type: 'file', file: 'Harvest.xlsx', x: 0, y: 0, width: 620, height: 300 },
    card('a', 700, 0, 'Who feeds the mountain towns?', { color: 'amber', width: 240, height: 72 }),
    card('b', 700, 132, 'Varden trades fish for grain', { width: 240, height: 72 }), card('c', 700, 264, 'Ships leave before the frost', { width: 240, height: 72 }),
  ], edges: [{ id: 'e', fromNode: 's', fromSide: 'right', toNode: 'a', toSide: 'left' }, { id: 'f', fromNode: 'a', fromSide: 'bottom', toNode: 'b', toSide: 'top' }, { id: 'g', fromNode: 'b', fromSide: 'bottom', toNode: 'c', toSide: 'top' }] }));
  await wait(2500);
  await open('Winter stores');
  await wait(2500);
  await win.click('.bd-dock [aria-label="Show everything"]');
  await wait(900);
  await picture(app, '0.41.0-board-sheet', news);
  await win.click('[data-node="b"]');
  await win.click('.bd-dock [aria-label="Cards from a list"]');
  await win.fill('.bd-list textarea', '- Salt\n- Dried fish\n- Barley\n- Lamp oil\n- Wool blankets\n- Firewood\n- Cheese\n- Honey');
  await wait(400);
  await picture(app, '0.41.0-list-1', news);
  await win.click('.bd-list .primary');
  await wait(500);
  await win.click('.bd-dock [aria-label="Show everything"]');
  await wait(900);
  await picture(app, '0.41.0-list-2', news);
  await open('Harvest.xlsx');
  await wait(4500);
  await win.click('.sheet-search input');
  await win.keyboard.type('val');
  await wait(300);
  await win.fill('.sheet-search input', '20');
  await wait(1800);
  await picture(app, '0.41.0-search', news);
  await win.keyboard.press('Escape');
  await win.keyboard.press(`${mod}+Backslash`);
  await wait(3500);
  await win.locator('.pane-column').first().locator('.bd-dock [aria-label="Show everything"]').click();
  await wait(1200);
  await win.mouse.move(5, 400);
  await picture(app, '0.41.0-split-1', news);
  await open('Harvest report');
  await wait(1500);
  const tab = await win.locator('.tab-item:has-text("Harvest report")').first().boundingBox();
  const to = await win.locator('.pane-sheet').first().boundingBox();
  await win.mouse.move(tab.x + 20, tab.y + 12);
  await win.mouse.down();
  await win.mouse.move(tab.x + 40, tab.y + 16, { steps: 4 });
  await win.mouse.move(to.x + to.width / 2, to.y + to.height - 90, { steps: 14 });
  await wait(300);
  await picture(app, '0.41.0-split-2', news);
  await win.mouse.up();
  await wait(2000);
  await win.mouse.move(5, 400);
  await picture(app, '0.41.0-split-3', news);
  await picture(app, 'split');
  await app.close();
}
/** Borders drawn by hand on the sample map, and the map saved as a picture. */
async function borders() {
  const { app, win, wait, open, command } = await openWorld();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
  await command('Show or hide the right');
  await command('Show or hide the left');
  await open('Aethelgard.osmap');
  await win.waitForSelector('.map-dock', { timeout: 60000 });
  await wait(3500);
  await win.click('.map-dock button:text-is("Borders")');
  await wait(600);
  await win.click('[title*="hole map"]');
  await wait(2500);
  const stage = await win.locator('canvas.map-pointer').boundingBox();
  // Where the whole map lies in the stage at this size, from left and top, and its width.
  const at = ([x, y]) => [stage.x + 8 + x * 1050, stage.y + 33.7 + y * 590.6];
  const draw = async (name, color, points, live) => {
    await win.click(`.map-panel button[aria-label="${color}"]`);
    await win.mouse.move(...at(points[0]));
    await win.mouse.down();
    for (const p of points.slice(1)) await win.mouse.move(...at(p), { steps: 12 });
    if (live) await picture(app, live, news);
    await win.mouse.up();
    await win.waitForSelector('.map-card input', { timeout: 20000 });
    await win.locator('.map-card input').first().fill(name);
    await win.click('.map-card button:has-text("Done")');
    await wait(900);
    await win.keyboard.press('Escape');
    await wait(500);
  };
  const west = [[0.1, 0.104], [0.229, 0.027], [0.245, 0.137], [0.375, 0.258], [0.372, 0.47], [0.318, 0.53], [0.299, 0.614], [0.235, 0.827], [0.093, 0.778], [0.028, 0.566], [0.064, 0.277], [0.1, 0.104]];
  const south = [[0.31, 0.663], [0.526, 0.518], [0.77, 0.446], [0.905, 0.47], [0.885, 0.855], [0.662, 0.976], [0.594, 0.663], [0.486, 0.783], [0.31, 1], [0.256, 0.759], [0.31, 0.663]];
  await win.click('.map-panel button:has-text("Fit all borders")');
  await wait(1500);
  await draw('Westermark', 'Red', west);
  await draw('Sunfield', 'Green', south);
  // With Alt, the border under the pointer is changed: the left button adds, the right one takes away.
  const change = async (from, points, button, name) => {
    await win.mouse.move(...at(from));
    await win.keyboard.down('Alt');
    await wait(300);
    await win.mouse.move(...at(points[0]));
    await win.mouse.down({ button });
    for (const p of points.slice(1)) await win.mouse.move(...at(p), { steps: 12 });
    await picture(app, name, news);
    await win.mouse.up({ button });
    await win.keyboard.up('Alt');
    await wait(6000);
  };
  await change([0.27, 0.5], [[0.29, 0.6], [0.42, 0.52], [0.5, 0.6], [0.47, 0.85], [0.3, 0.86], [0.24, 0.7]], 'left', '0.40.0-border-add-1');
  await win.mouse.move(5, 500);
  await picture(app, '0.40.0-border-add-2', news);
  await change([0.27, 0.5], [[0.33, 0.6], [0.42, 0.5], [0.55, 0.6], [0.5, 0.9], [0.36, 0.88], [0.33, 0.62]], 'right', '0.40.0-border-cut-1');
  await win.mouse.move(5, 500);
  await picture(app, '0.40.0-border-cut-2', news);
  await win.click('.map-panel .map-list button:has-text("Sunfield")');
  await wait(400);
  await win.locator('.map-panel input[type=color]').fill('#b0248f');
  await wait(600);
  await picture(app, '0.40.0-border-color', news);
  await win.click('.map-panel button:has-text("Back to all borders")');
  await wait(300);
  await win.locator('.map-panel label:has-text("Shade the inside") input').click();
  await win.click('text=Remove the shading from all');
  await wait(6000);
  await picture(app, '0.40.0-border-plain', news);
  await app.close();
}
/** The logo in the title bar, About menu and loading screen, and the menu of a tab. */
async function brand() {
  const snap = (name) => picture(app, `0.38.0-${name}`, news);
  const wait = (t) => win.waitForTimeout(t);
  const cfg = path.join(ud, 'osmium-app.json');
  const look = async (theme) => {
    await fs.writeFile(cfg, JSON.stringify({ ...JSON.parse(await fs.readFile(cfg, 'utf-8')), uiScale: 1, theme: { customColors: {}, ...theme } }));
    const [a, w] = await launch();
    app = a;
    win = w;
    await a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800));
    await wait(5000);
  };
  const open = async (name) => {
    await win.keyboard.press('Control+o');
    await wait(500);
    await win.keyboard.type(name);
    await wait(500);
    await win.keyboard.press('Enter');
    await wait(1200);
  };
  const loading = async (name) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('osmium:openVault');
      ipcMain.handle('osmium:openVault', () => new Promise(() => undefined));
    });
    await win.reload();
    await wait(3000);
    await snap(name);
    await app.close();
  };
  let app, win;
  await look({ presetId: 'osmium-black' });
  for (const n of ['Maren Vos', 'Saltmere', 'The Great Fire']) await open(n);
  await snap('header');
  await win.click('.about-trigger');
  await wait(600);
  await snap('about');
  await win.keyboard.press('Escape');
  await win.mouse.click(700, 700);
  await win.locator('.tab-item').nth(1).click({ button: 'right' });
  await wait(600);
  await snap('tabs');
  await win.locator('.context-menu button').first().click();
  await win.click('.titlebar-vault');
  await wait(3500);
  await snap('start');
  await loading('loading');
  await look({ presetId: 'osmium-white' });
  await loading('loading-light');
  await look({ presetId: 'osmium-black' });
  for (const n of ['Maren Vos', 'Saltmere']) await open(n);
  await win.keyboard.press('Control+,');
  await wait(900);
  await win.locator('.settings-tabs button:has-text("Appearance")').click().catch(() => undefined);
  const box = win.locator('.setting-line:has-text("Logo in color")');
  await box.scrollIntoViewIfNeeded();
  await box.locator('input').click();
  await wait(700);
  await snap('setting');
  await win.click('button[aria-label="Close settings"]');
  await wait(700);
  await snap('color');
  await app.close();
}
async function licenses() {
  const { app, win, wait, open } = await openWorld();
  await open('Lyra Vance');
  await wait(1200);
  await win.click('.about-trigger');
  await wait(400);
  await win.click('.about-item:has-text("Licenses")');
  await wait(1800);
  await win.click('.licenses summary >> nth=1');
  await wait(700);
  await picture(app, '0.37.1-licenses', news);
  await win.keyboard.press('Escape');
  await wait(400);
  await win.keyboard.press('Control+,');
  await wait(1200);
  await win.locator('text=Midnight (Dark)').first().scrollIntoViewIfNeeded();
  await win.locator('text=Midnight (Dark)').first().click();
  await wait(1200);
  await picture(app, '0.37.1-theme', news);
  await app.close();
}

/** Paper and quill for notes and boards (0.37). */
async function paper() {
  const letter = (look, title) => `---\\n${look}\\n---\\n# ${title}\\n\\nTo the keepers of the northern lights, in the year **1152**.\\n\\nThe harbour has been dark for nine nights. Three ships wait beyond the reef, and [[Lyra Vance]] is aboard the last of them. Send oil, send rope, and send someone who does not sleep.\\n\\n## What we still have\\n\\n- Two lanterns, one of them cracked\\n- [x] The old charts of [[Northern Reach]]\\n- [ ] A bell that carries to the reef\\n\\n> Keep the flame, and the flame keeps you.\\n\\nIf the bell is late, light the hill. We will steer by whatever burns.\\n\\n*Mira, keeper of the ninth light*\\n`;
  const { app, win, wait, open, command } = await openWorld(`
    const note = (n, t) => fs.writeFileSync(dir + '/04 - Lore & Magic/' + n + '.md', t);
    note('Letter from the Ninth Light', '${letter('paper: old\\nquill: letter', 'Letter from the Ninth Light')}');
    note('The Harbour Oath', '${letter('paper: parchment\\nink: red\\nquill: book', 'The Harbour Oath')}');
    note('Notes on the Reef', '${letter('paper: kraft\\nink: blue', 'Notes on the Reef')}');
    note('Night Watch', '${letter('paper: night\\nink: brown\\nquill: book', 'Night Watch')}');
    const N = (id, x, y, m) => ({ id, type: 'text', x, y, width: 228, height: 96, text: id, ...m });
    const nodes = [
      N('How the light came home', -10, -110, { shape: 'plain', width: 620, height: 60, style: { size: 38 } }),
      N('The harbour goes dark', 0, 20, { color: 'rose' }), N('Is the reef bell heard?', 340, 0, { shape: 'decision', width: 260, height: 136 }), N('Three ships turn back', 740, 24, { color: 'blue' }),
      N('Mira climbs the hill', 356, 250, { shape: 'ellipse', width: 228, height: 104, color: 'amber' }), N('She burns her own boat', 740, 254, { color: 'rose' }), N('The fleet comes home', 1090, 140, { shape: 'pill', height: 64, color: 'teal' }), N('Who cracked the lantern?', 20, 240, { shape: 'sticky', color: 'amber', width: 176, height: 140 }),
    ];
    const E = (a, b, m) => ({ id: a + b, fromNode: a, toNode: b, fromSide: 'right', toSide: 'left', toEnd: 'arrow', ...m });
    const edges = [E('The harbour goes dark', 'Is the reef bell heard?'), E('Is the reef bell heard?', 'Three ships turn back', { label: 'yes' }), E('Is the reef bell heard?', 'Mira climbs the hill', { fromSide: 'bottom', toSide: 'top', label: 'no', dash: true }), E('Mira climbs the hill', 'She burns her own boat'), E('She burns her own boat', 'The fleet comes home', { path: 'curve' }), E('Three ships turn back', 'The fleet comes home', { path: 'curve' })];
    fs.writeFileSync(dir + '/05 - Moodboards/The Ninth Light.canvas', JSON.stringify({ nodes, edges }));
  `);
  const news1 = (name) => picture(app, name, news);
  await command('Show or hide the right');
  await wait(800);
  const look = async (name) => {
    await open(name);
    await wait(1600);
    await win.mouse.move(5, 300);
  };
  await look('Letter from the Ninth Light');
  await win.click('button[title^="Paper and quill"]');
  await wait(900);
  await news1('0.37.0-paper-1');
  await win.keyboard.press('Escape');
  await win.click('button[aria-label^="Reading View"]');
  await wait(1500);
  await news1('0.37.0-quill-1');
  await picture(app, 'paper');
  await win.click('button[aria-label^="Dual Page"]');
  await wait(1500);
  await news1('0.37.0-paper-4');
  await win.click('button[aria-label="Live Preview"]');
  await look('Notes on the Reef');
  await news1('0.37.0-paper-2');
  await look('Night Watch');
  await news1('0.37.0-paper-3');
  await look('The Harbour Oath');
  await news1('0.37.0-quill-2');
  await look('The Ninth Light.canvas');
  await win.click('[title="Show everything"]');
  await wait(1200);
  await news1('0.37.0-board-1');
  const choose = async (...names) => {
    await win.click('button[title="Paper and quill for this board"]');
    await wait(500);
    for (const n of names) {
      await win.locator('.paper-menu button', { hasText: n }).first().click();
      await wait(900);
    }
  };
  await choose('Old paper', 'Letter hand');
  await news1('0.37.0-board-2');
  await win.keyboard.press('Escape');
  await win.mouse.move(5, 300);
  await wait(900);
  await news1('0.37.0-board-3');
  // A small lighthouse, waves and a circle, by hand.
  await win.locator('.bd-stage').focus();
  await win.keyboard.press('q');
  await wait(500);
  const at = await win.evaluate(() => {
    const m = document.querySelector('.bd-world').getBoundingClientRect();
    return { x: m.x, y: m.y, z: new DOMMatrix(getComputedStyle(document.querySelector('.bd-world')).transform).a };
  });
  const draw = async (points) => {
    const p = points.map(([x, y]) => [at.x + x * at.z, at.y + y * at.z]);
    await win.mouse.move(...p[0]);
    await win.mouse.down();
    for (let i = 1; i < p.length; i++) {
      const k = Math.max(2, Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 5));
      await win.mouse.move(...p[i], { steps: k });
    }
    await win.mouse.up();
  };
  const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  await draw([[1160, 480], [1176, 330], [1218, 330], [1236, 480]]);
  await draw([[1166, 330], [1230, 328]]);
  await draw([[1178, 328], [1180, 296], [1216, 296], [1217, 328]]);
  await draw([[1172, 297], [1197, 268], [1224, 297]]);
  await draw([[1170, 380], [1224, 376]]);
  await draw([[1166, 426], [1230, 422]]);
  await draw(curve(60, (k) => [1050 + 300 * k, 492 + 9 * Math.sin(k * 26)]));
  await draw(curve(40, (k) => [1090 + 220 * k, 518 + 8 * Math.sin(k * 20)]));
  await win.locator('.bd-nibs .kb-dots button').nth(3).click();
  await draw([[1236, 306], [1310, 290]]);
  await draw([[1236, 316], [1318, 320]]);
  await draw([[1160, 306], [1092, 288]]);
  await draw([[1160, 316], [1084, 322]]);
  await wait(900);
  await news1('0.37.0-draw-1');
  await picture(app, 'paper-board');
  await win.keyboard.press('Escape');
  await wait(300);
  await win.mouse.click(at.x + 1168 * at.z, at.y + 405 * at.z);
  await wait(800);
  await news1('0.37.0-draw-2');
  await app.close();
}

/** Map styles, stamps and lists that build themselves (0.36). */
async function looks() {
  await fs.mkdir(path.join(ud, 'stamp-packs'), { recursive: true });
  for (const f of await fs.readdir(path.join(repo, 'stamp-packs'))) await fs.copyFile(path.join(repo, 'stamp-packs', f), path.join(ud, 'stamp-packs', f));
  const { app, win, wait, shot, open, command, world } = await openWorld(`
    const { parseMap, serializeMap, worldOf } = await import('${repo}/src/shared/map/mapDoc');
    const map = parseMap(fs.readFileSync(dir + '/06 - Maps/Aethelgard.osmap', 'utf-8'));
    const land = worldOf(map);
    const put = [];
    let r = 7;
    const random = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const free = (x, y) => map.places.every((p) => Math.abs(p.x - x) > 190 || Math.abs(p.y - y) > 120) && put.every((p) => Math.abs(p.x - x) > 250 || Math.abs(p.y - y) > 190);
    const place = (names, wet) => { for (const n of names) for (let i = 0; i < 4000; i++) { const x = 1900 + random() * 2200; const y = 1050 + random() * 1500; const k = 70; if ([[0, 0], [-k, 0], [k, 0], [0, -k], [0, k]].every(([a, b]) => land.isLand(x + a, y + b) !== wet) && free(x, y)) { put.push({ id: 'st' + (100000 + put.length), n, x, y, z: 150, v: put.length % 3 }); break; } } };
    place(['Great castle', 'Black castle', 'Wizard tower', 'World tree', 'Pyramid', 'Elven hall', 'Star fort', 'Jungle temple', 'Haunted house', 'Stone portal', 'Citadel', 'Crystal spire', 'War camp', 'Ziggurat', 'Clockwork tower', 'Dwarven gate', 'Rune circle', 'Fruit trees', 'Baobab', 'Mage academy', 'Covered wagon', 'Knight', 'Windmill', 'Silos', 'Totem', 'Colossus'], false);
    place(['Galleon', 'Whirlpool', 'Atoll', 'Iceberg', 'Pirate ship', 'Sea serpent', 'Dolphins', 'Fire island'], true);
    fs.writeFileSync(dir + '/06 - Maps/Frontier.osmap', serializeMap({ ...map, id: 'frontier', notes: [], borders: [], stamps: [...map.stamps.filter((s) => !put.some((p) => Math.abs(p.x - s.x) < 130 && s.y < p.y + 50 && s.y > p.y - 140)), ...put], settings: { ...map.settings, style: 'painted', about: undefined } }));
    fs.mkdirSync(dir + '/Stamps');
    const svg = (n, body) => fs.writeFileSync(dir + '/Stamps/' + n + '.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="300" height="300" stroke="#2b1c14" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">' + body + '</svg>');
    svg('Sun banner', '<path d="M30 6v90" fill="none"/><path d="M30 10h52l-12 18 12 18H30z" fill="#b8432f"/><circle cx="52" cy="28" r="8" fill="#e9b949"/>');
    svg('Teal tower', '<path d="M32 96V42h36v54z" fill="#e7dcc2"/><path d="M24 42 50 6l26 36z" fill="#3f8f8a"/><path d="M44 96V78q6-9 12 0v18z" fill="#4a3528"/><path d="M46 56h8v10h-8z" fill="#4a3528"/>');
    svg('Hive', '<path d="M50 10c26 8 34 44 28 80H22c-6-36 2-72 28-80z" fill="#d9a441"/><path d="M27 40h46M22 60h56M22 78h56" fill="none"/><circle cx="50" cy="70" r="7" fill="#3a2618"/>');
  `);
  const news1 = (name) => picture(app, name, news);
  await command('Show or hide the right');
  // Lists.
  await open('Iron Lantern Guild');
  await wait(1500);
  const list = async () => {
    await win.locator('.autolist').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await wait(900);
  };
  await list();
  await news1('0.36.0-list-1');
  await win.click('.autolist-edit');
  await wait(900);
  await news1('0.36.0-list-2');
  await picture(app, 'list');
  await win.click('.list-end button:has-text("Cancel")');
  await open('Aethelgard Index');
  await wait(1500);
  await list();
  await news1('0.36.0-list-3');
  // The year of the world.
  await open('Aethelgard.osmap');
  await win.waitForSelector('.map-dock', { timeout: 60000 });
  await wait(4000);
  await win.click('[aria-label="Time scale"]');
  await wait(1200);
  const year = async (y) => {
    const field = win.locator('.time-year input').first();
    await field.fill(String(y));
    await field.press('Enter');
    await field.evaluate((e) => e.blur());
    await wait(2500);
  };
  for (const [i, y] of [[1, 1150], [2, 1178]]) {
    await open('Aethelgard.osmap');
    await wait(1500);
    await year(y);
    await open('Iron Lantern Guild');
    await wait(1200);
    await list();
    await news1(`0.36.0-year-${i}`);
  }
  await open('Aethelgard.osmap');
  await wait(1500);
  await win.click('[aria-label="Close the time scale"]');
  await wait(800);
  // Styles.
  await command('Show or hide the left');
  await open('Frontier.osmap');
  await win.waitForSelector('.map-dock', { timeout: 60000 });
  await wait(5000);
  await win.click('[aria-label="Map settings"]');
  await wait(9000);
  await shot('map-style');
  const styles = { painted: 'Painted world', storybook: 'Storybook', dark: 'Dark realm', arcane: 'Arcane', engraving: 'Engraving', ancient: 'Ancient', atlas: 'Atlas' };
  for (const [id, name] of Object.entries(styles)) {
    await win.click(`.map-papers[aria-label="Style"] button:has-text("${name}")`);
    await wait(7000);
    await news1(`0.36.0-${id}`);
  }
  await win.click('.map-papers[aria-label="Style"] button:has-text("Painted world")');
  await wait(1500);
  await win.click('.map-dock button:text-is("Stamps")');
  await wait(1200);
  const b = await win.locator('.map-stage').boundingBox();
  await win.mouse.move(b.x + b.width * 0.36, b.y + b.height * 0.36);
  for (let i = 0; i < 3; i++) { await win.mouse.wheel(0, -160); await wait(150); }
  await wait(4500);
  await news1('0.36.0-stamps');
  // One stamp, dyed.
  await win.click('.map-seg button:text-is("Change")');
  await wait(400);
  const large = ['Great castle', 'Black castle', 'Wizard tower', 'Citadel', 'Elven hall', 'Mage academy', 'Haunted house', 'Crystal spire', 'Dwarven gate', 'Ziggurat', 'Pyramid'];
  look: for (let y = 0.2; y < 0.8; y += 0.045)
    for (let x = 0.12; x < 0.68; x += 0.035) {
      await win.mouse.click(b.x + b.width * x, b.y + b.height * y);
      await wait(60);
      if (large.includes(await win.locator('.map-panel h3').first().innerText({ timeout: 300 }).catch(() => ''))) break look;
    }
  await win.click('.map-tints button[aria-label="Purple"]').catch(() => undefined);
  await wait(2500);
  await news1('0.36.0-change');
  // Pictures of one's own.
  await win.click('.map-seg button:text-is("One")');
  await wait(400);
  await win.click('.map-stamps[aria-label="My stamps"] button[aria-label="Sun banner"]');
  for (const [name, x, y] of [['Sun banner', 0.3, 0.45], ['Teal tower', 0.4, 0.62], ['Hive', 0.52, 0.5]]) {
    await win.click(`.map-stamps[aria-label="My stamps"] button[aria-label="${name}"]`);
    await win.locator('.map-range:has-text("Size") input').first().fill('90');
    await win.mouse.click(b.x + b.width * x, b.y + b.height * y);
    await wait(700);
  }
  await win.locator('.map-stamps[aria-label="My stamps"]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await wait(2500);
  await news1('0.36.0-own');
  await app.close();
}
