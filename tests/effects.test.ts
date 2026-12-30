import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));

it('no effect returns what a scroll call returns: a promise, which React would call when the effect ends', () => {
  const bad = files(path.resolve(__dirname, '../src/renderer')).flatMap((f) =>
    fs.readFileSync(f, 'utf-8').split('\n').flatMap((l, i) => (/use(Layout)?Effect\(\(\) => [^{].*\.scroll(IntoView|To|By)?\(/.test(l) ? [`${path.basename(f)}:${i + 1}`] : []))
  );
  expect(bad).toEqual([]);
});
