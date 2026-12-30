// Writes THIRD-PARTY-NOTICES.txt: every open-source package that is part of the app, with its license.
// Starts from the packages the source code uses and follows what those need. `npm run build` runs it, so the installed app
// always lists what it really contains; commit the file after adding or removing a package (tests/licenses.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'THIRD-PARTY-NOTICES.txt');
const read = (p) => fs.readFileSync(p, 'utf-8');
const pkg = JSON.parse(read(path.join(root, 'package.json')));
const known = { ...pkg.dependencies, ...pkg.devDependencies };

/** Packages named in the source. */
const used = new Set(['electron', ...Object.keys(pkg.dependencies)]);
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|css)$/.test(e.name))
      for (const [, m] of read(p).matchAll(/(?:from|import|require|@import)\s*\(?\s*['"]([^'".][^'"]*)['"]/g)) {
        const name = m.split('/').slice(0, m[0] === '@' ? 2 : 1).join('/');
        if (known[name]) used.add(name);
      }
  }
};
walk(path.join(root, 'src'));

/** The folder of a package as Node would find it from `from`. */
const find = (name, from) => {
  for (let d = from; ; d = path.dirname(d)) {
    const p = path.join(d, 'node_modules', name);
    if (fs.existsSync(path.join(p, 'package.json'))) return p;
    if (d === path.dirname(d)) return null;
  }
};
const found = new Map();
const missing = [];
const add = (name, from, optional) => {
  const dir = find(name, from);
  if (!dir) return void (optional || missing.push(name));
  const p = JSON.parse(read(path.join(dir, 'package.json')));
  const key = `${name}@${p.version}`;
  if (found.has(key)) return;
  found.set(key, { name, dir: fs.realpathSync(dir), p });
  // Types say nothing at runtime, and Electron's own packages only download it.
  if (name === 'electron') return;
  for (const d of Object.keys(p.dependencies ?? {})) if (!d.startsWith('@types/')) add(d, fs.realpathSync(dir));
};
for (const n of used) add(n, root);
if (missing.length) throw new Error(`Not installed, so their licenses can't be read: ${missing.join(', ')}. Run npm install.`);

const who = (p) => (typeof p.author === 'string' ? p.author : p.author?.name) ?? '';
const licenseOf = (p) => (typeof p.license === 'string' ? p.license : p.license?.type ?? p.licenses?.map((l) => l.type).join(' OR ')) ?? '';
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const ISC = `Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
/** The full Apache License, as another package brings it. */
const apache = [...found.values()].filter(({ p }) => licenseOf(p) === 'Apache-2.0').map(({ dir }) => path.join(dir, 'LICENSE')).filter((f) => fs.existsSync(f)).map(read)
  .find((t) => t.includes('TERMS AND CONDITIONS FOR USE') && t.includes('END OF TERMS AND CONDITIONS'));
if (!apache) throw new Error('No package brings the text of the Apache License.');

const texts = new Map();
const bare = [];
for (const { name, dir, p } of found.values()) {
  const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort();
  let text = files.map((f) => read(path.join(dir, f)).replace(/\r\n/g, '\n').trim()).join('\n\n');
  if (!text) {
    const l = licenseOf(p);
    bare.push(`${name} (${l || 'none named'})`);
    const by = who(p) || `the authors of ${name}`;
    text = l === 'MIT' ? `MIT License\n\nCopyright (c) ${by}\n\n${MIT}` : l === 'ISC' ? `ISC License\n\nCopyright (c) ${by}\n\n${ISC}` : l === 'Apache-2.0' ? `Copyright ${by}\n\n${apache.slice(0, apache.indexOf('END OF TERMS AND CONDITIONS')).replace(/^\s*\n/, '').trimEnd()}\n\nEND OF TERMS AND CONDITIONS` : `Licensed under ${l || 'terms its package does not name'} by ${by}.${p.homepage ? ` ${p.homepage}` : ''}`;
  }
  const label = `${name} ${p.version} (${licenseOf(p) || 'see below'})`;
  texts.set(text, [...(texts.get(text) ?? []), label]);
}
const line = '='.repeat(78);
const body = [...texts].map(([text, names]) => ({ names: [...new Set(names)].sort(), text })).sort((a, b) => (a.names[0] < b.names[0] ? -1 : 1));
const speech = read(path.join(root, 'docs/SPEECH-NOTICES.md')).replace(/^# .*\n+/, '').trim();
fs.writeFileSync(
  out,
  `THIRD-PARTY NOTICES

Nebulore contains the open-source software listed here. Thank you to everyone who made it.
Chromium, which is part of Electron, comes with its own list: LICENSES.chromium.html next to the app.

${line}
Speech recognition

${speech}

${body.map((b) => `${line}\n${b.names.join('\n')}\n\n${b.text}\n`).join('\n')}`
);
console.log(`THIRD-PARTY-NOTICES.txt: ${found.size} packages, ${body.length} different texts${bare.length ? `; without a license file: ${bare.join(', ')}` : ''}`);
