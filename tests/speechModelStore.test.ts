import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modelInstalled, TarPicker } from '../src/main/speech/modelStore';
import type { SpeechModel, SpeechModelFile } from '../src/shared/speechModels';

const file = (name: string, text: string): SpeechModelFile & { text: string } => ({
  name, text, bytes: Buffer.byteLength(text), sha256: crypto.createHash('sha256').update(text).digest('hex'),
});
function tar(entries: Array<[string, string]>): Buffer {
  const parts: Buffer[] = [];
  for (const [name, text] of entries) {
    const h = Buffer.alloc(512);
    h.write(name, 0);
    h.write(Buffer.byteLength(text).toString(8).padStart(11, '0'), 124);
    h.write('0', 156);
    parts.push(h, Buffer.from(text), Buffer.alloc((512 - (Buffer.byteLength(text) % 512)) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

describe('speech model downloads (0.15)', () => {
  const a = file('model.onnx', 'x'.repeat(1500));
  const b = file('tokens.txt', 'hello');
  let dir = '';
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osm-model-'));
  });
  afterEach(() => fs.rm(dir, { recursive: true, force: true }));
  const unpack = (data: Buffer, step = 100) => {
    const t = new TarPicker(dir, 'm', [a, b]);
    try {
      for (let i = 0; i < data.length; i += step) t.push(data.subarray(i, i + step));
      t.end();
    } catch (e) {
      t.abort();
      throw e;
    }
  };

  it.each([1, 100, 511, 5000])('takes only the listed files, however the data is cut (%i)', async (step) => {
    unpack(tar([['./m/README', 'no'], ['./m/model.onnx', a.text], ['m/sub/tokens.txt', 'no'], ['m/tokens.txt', b.text], ['../../evil', 'no']]), step);
    expect((await fs.readdir(dir)).sort()).toEqual(['model.onnx', 'tokens.txt']);
    expect(await fs.readFile(path.join(dir, 'model.onnx'), 'utf8')).toBe(a.text);
    expect(await modelInstalled(dir, { files: [a, b] } as unknown as SpeechModel)).toBe(true);
  });

  it('refuses changed, missing and cut-off files', () => {
    expect(() => unpack(tar([['m/model.onnx', 'y'.repeat(1500)], ['m/tokens.txt', b.text]]))).toThrow(/has changed/);
    expect(() => unpack(tar([['m/model.onnx', 'x'], ['m/tokens.txt', b.text]]))).toThrow(/has changed/);
    expect(() => unpack(tar([['m/model.onnx', a.text]]))).toThrow(/incomplete/);
    expect(() => unpack(tar([['m/model.onnx', a.text]]).subarray(0, 900))).toThrow(/incomplete/);
  });

  it('takes a model that was packed differently before', async () => {
    const whole = file('model.onnx', 'graph and weights');
    const [graph, weights] = [file('model.onnx', 'graph'), file('model.weights', 'weights')];
    const model = { files: [graph, weights, b], earlier: [whole, b] } as unknown as SpeechModel;
    const load = (entries: Array<[string, string]>) => {
      const t = new TarPicker(dir, 'm', model.files, model.earlier);
      t.push(tar(entries));
      t.end();
    };
    expect(() => load([['m/model.onnx', graph.text], ['m/tokens.txt', b.text]])).toThrow(/incomplete/);
    expect(await modelInstalled(dir, model)).toBe(false);
    load([['m/model.onnx', graph.text], ['m/model.weights', weights.text], ['m/tokens.txt', b.text]]);
    expect(await modelInstalled(dir, model)).toBe(true);
    await fs.rm(path.join(dir, 'model.weights'));
    expect(await modelInstalled(dir, model)).toBe(false);
    load([['m/model.onnx', whole.text], ['m/tokens.txt', b.text]]);
    expect(await modelInstalled(dir, model)).toBe(true);
  });

  it('counts a model as missing when a file is short', async () => {
    await fs.writeFile(path.join(dir, 'model.onnx'), 'x');
    expect(await modelInstalled(dir, { files: [a] } as unknown as SpeechModel)).toBe(false);
  });
});
