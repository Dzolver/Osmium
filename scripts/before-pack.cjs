// electron-builder "beforePack": npm installs the speech engine only for the computer that builds,
// but a Mac build makes both Apple and Intel apps. This gets the engine for the target when it's
// missing, and checks it against the hash in package-lock.json.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ARCH = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64' };

exports.default = async function beforePack(context) {
  const root = context.packager.projectDir;
  const platform = context.electronPlatformName === 'win32' ? 'win' : context.electronPlatformName;
  const name = `sherpa-onnx-${platform}-${ARCH[context.arch] ?? context.arch}`;
  const dir = path.join(root, 'node_modules', name);
  if (!fs.existsSync(path.join(root, 'build', 'speech', 'models', 'english', 'model.int8.onnx')))
    throw new Error('The speech model is missing. Run: node scripts/fetch-speech.mjs');
  if (fs.existsSync(path.join(dir, 'sherpa-onnx.node'))) return;

  const locked = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages[`node_modules/${name}`];
  if (!locked?.integrity) throw new Error(`${name} is not in package-lock.json`);
  const res = await fetch(locked.resolved);
  if (!res.ok) throw new Error(`Could not download ${name} (${res.status})`);
  const data = Buffer.from(await res.arrayBuffer());
  const [algorithm, want] = locked.integrity.split('-', 2);
  if (crypto.createHash(algorithm).update(data).digest('base64') !== want) throw new Error(`${name} does not match package-lock.json`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'osmium-engine-'));
  fs.writeFileSync(path.join(tmp, 'engine.tgz'), data);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', 'engine.tgz', '-C', dir, '--strip-components=1'], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`  • added the speech engine for ${name}`);
};
