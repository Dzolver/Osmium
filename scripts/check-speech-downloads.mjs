// Downloads the optional speech models with the app's own code and checks them, so that a model that
// was changed at its source is noticed before users run into it. Then recognizes speech with the
// largest one. CI runs this every week and when the models change.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSpeechCode } from './fetch-speech.mjs';

const s = await loadSpeechCode();
// With a space, as in many Windows user names.
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium models '));
const failed = [];
try {
  for (const model of s.SPEECH_MODELS.filter((m) => !m.bundled)) {
    const dir = path.join(root, model.id);
    try {
      await s.downloadModel(model, dir, { fetch });
      if (!(await s.modelInstalled(dir, model))) throw new Error('Not complete after the download');
      if (model.id === 'best') execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-speech.mjs'), model.id, dir], { stdio: 'inherit' });
      console.log(`✓ ${model.name}`);
    } catch (err) {
      console.error(`✗ ${model.name}: ${err.message}`);
      failed.push(model.name);
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
if (failed.length) {
  console.error(`Changed or missing: ${failed.join(', ')}. See "Speech engine and models" in docs/RELEASING.md.`);
  process.exit(1);
}
