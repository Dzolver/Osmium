// Gets what dictation needs into build/speech before packaging: the built-in speech model and the
// voice detector. Files that are already there and complete are kept. Everything is checked against
// the SHA-256 hashes in src/shared/speechModels.ts.
import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The app's own download code, bundled for Node. */
export async function loadSpeechCode() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-speech-'));
  const outfile = path.join(dir, 'store.mjs');
  await esbuild.build({
    stdin: { contents: "export * from './src/main/speech/modelStore'; export * from './src/shared/speechModels';", resolveDir: root, loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  try {
    return await import(pathToFileURL(outfile).href);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function fetchSpeech() {
  const s = await loadSpeechCode();
  const out = path.join(root, 'build', 'speech');
  await s.downloadVad(out, fetch);
  for (const model of s.SPEECH_MODELS.filter((m) => m.bundled)) {
    const dir = path.join(out, 'models', model.id);
    if (await s.modelInstalled(dir, model)) continue;
    console.log(`Getting the ${model.name} speech model (${Math.round(model.downloadBytes / 1e6)} MB)…`);
    await s.downloadModel(model, dir, { fetch });
  }
  await fs.copyFile(path.join(root, 'docs', 'SPEECH-NOTICES.md'), path.join(out, 'NOTICES.md'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fetchSpeech().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
