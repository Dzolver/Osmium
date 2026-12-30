// Checks the packaged Mac apps (run on a Mac after electron-builder): both are signed (ad hoc) and
// complete, and the one for this Mac's processor starts, opens a vault and shows a moodboard.
//   node scripts/check-mac-app.mjs [folder for a screenshot]
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ? path.resolve(process.argv[2]) : null;
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const apps = { x64: 'release/mac/Nebulore.app', arm64: 'release/mac-arm64/Nebulore.app' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => {
  console.error(`✗ ${m}`);
  process.exit(1);
};

for (const [arch, rel] of Object.entries(apps)) {
  const app = path.join(root, rel);
  if (!fs.existsSync(app)) fail(`${rel} is missing`);
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  const kind = execFileSync('lipo', ['-archs', path.join(app, 'Contents/MacOS/Nebulore')], { encoding: 'utf8' }).trim();
  if (kind !== (arch === 'x64' ? 'x86_64' : 'arm64')) fail(`${rel} is for ${kind}`);
  const res = path.join(app, 'Contents/Resources');
  for (const f of [
    `app.asar.unpacked/node_modules/node-pty/prebuilds/darwin-${arch}/pty.node`,
    'speech/engine/sherpa-onnx.node',
    'speech/silero_vad.onnx',
    'speech/models/english/model.int8.onnx',
    'speech/NOTICES.md',
  ])
    if (!fs.existsSync(path.join(res, f))) fail(`${rel}: ${f} is missing`);
  const engine = execFileSync('lipo', ['-archs', path.join(res, 'speech/engine/sherpa-onnx.node')], { encoding: 'utf8' });
  if (!engine.includes(arch === 'x64' ? 'x86_64' : 'arm64')) fail(`${rel}: the speech engine is for ${engine.trim()}`);
  console.log(`✓ ${arch}: signed, right processor, terminal and dictation files present`);
}

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'osmium-mac-'));
const vault = path.join(data, 'Vault');
fs.mkdirSync(vault);
fs.writeFileSync(path.join(vault, 'Harbor.md'), '# Harbor\n\nNext to the [[Market]].\n');
fs.writeFileSync(path.join(vault, 'Market.md'), '# Market\n\nBy the [[Harbor]].\n');
const card = (id, shape, x, text) => ({ id, type: 'text', shape, x, y: 0, width: 200, height: 90, text });
fs.writeFileSync(
  path.join(vault, 'Board.canvas'),
  JSON.stringify({
    nodes: [card('a', 'pill', 0, 'Start'), card('b', 'decision', 320, 'Ready?'), { id: 'm', type: 'map', files: ['Harbor.md'], x: 660, y: -80, width: 320, height: 250 }],
    edges: [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }],
  })
);
const user = path.join(data, 'user');
fs.mkdirSync(user);
fs.writeFileSync(
  path.join(user, 'osmium-app.json'),
  JSON.stringify({ recentVaults: [{ path: vault, name: 'Vault', lastOpenedAt: Date.now() }], lastVaultPath: vault, lastSeenVersion: version, tourSeen: true })
);

const port = 9337;
const log = [];
const app = spawn(path.join(root, apps[process.arch], 'Contents/MacOS/Nebulore'), [`--user-data-dir=${user}`, `--remote-debugging-port=${port}`], { stdio: 'pipe' });
app.stdout.on('data', (d) => log.push(String(d)));
app.stderr.on('data', (d) => log.push(String(d)));
let ended = null;
app.on('exit', (code, signal) => (ended = signal ?? code));
const stop = (m) => {
  console.error(log.join('').slice(-4000));
  app.kill();
  fail(m);
};

let page = null;
for (let i = 0; i < 90 && !page; i++) {
  if (ended !== null) stop(`The app closed (${ended})`);
  await wait(1000);
  page = await fetch(`http://127.0.0.1:${port}/json`)
    .then((r) => r.json())
    .then((l) => l.find((t) => t.type === 'page'))
    .catch(() => null);
}
if (!page) stop('No window opened');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
let id = 0;
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    const on = (raw) => {
      const m = JSON.parse(String(raw));
      if (m.id !== n) return;
      ws.off('message', on);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    };
    ws.on('message', on);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
const until = async (what, expression) => {
  for (let i = 0; i < 60; i++) {
    if (await evaluate(expression)) return console.log(`✓ ${what}`);
    await wait(500);
  }
  await shot();
  stop(`Didn't happen: ${what}`);
};
const shot = async () => {
  if (!out) return;
  fs.mkdirSync(out, { recursive: true });
  const { data: png } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, `osmium-${process.arch}.png`), Buffer.from(png, 'base64'));
};
await until('the vault opens', `[...document.querySelectorAll('.tree-row')].some((r) => r.textContent.includes('Board'))`);
await evaluate(`[...document.querySelectorAll('.tree-row')].find((r) => r.textContent.includes('Board')).click()`);
await until('the moodboard shows its cards and note map', `document.querySelectorAll('.bd-card').length === 3 && document.querySelectorAll('.bd-map circle:not(.hit)').length === 2`);
await until('it runs as a Mac app', `document.documentElement.dataset.platform === 'darwin'`);
await wait(1000);
await shot();
ws.close();
app.kill();
await wait(500);
fs.rmSync(data, { recursive: true, force: true });
console.log('✓ Nebulore runs on this Mac');
process.exit(0);
