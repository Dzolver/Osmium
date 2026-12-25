// Runs dictation's own code on a short recording, on whatever computer this is: loads the engine,
// feeds the audio in 100 ms blocks and checks the words and the speed. CI runs it on every platform.
//   npm run speech:check                       the built-in model
//   npm run speech:check -- best <folder>      another model, from a folder with its files
import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { speechEnginePlugin } from './build-electron.mjs';
import { fetchSpeech, loadSpeechCode } from './fetch-speech.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.platform === 'win32' ? 'win' : process.platform;
process.env.OSMIUM_SPEECH_ENGINE ??= path.join(root, 'node_modules', `sherpa-onnx-${platform}-${process.arch}`);

await fetchSpeech();
const { findSpeechModel } = await loadSpeechCode();
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'osmium-check-'));
const outfile = path.join(tmp, 'session.cjs');
await esbuild.build({ entryPoints: [path.join(root, 'src/main/speech/session.ts')], bundle: true, platform: 'node', format: 'cjs', outfile, plugins: [speechEnginePlugin], logLevel: 'error' });
const { SpeechSession } = createRequire(import.meta.url)(outfile);

const model = findSpeechModel(process.argv[2] ?? 'english');
const dir = process.argv[3] ?? path.join(root, 'build/speech/models', model.id);
const wav = await fs.readFile(process.env.SPEECH_WAV ?? path.join(root, 'tests/fixtures/speech-en.wav'));
const at = wav.indexOf('data') + 8;
const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + at, wav.byteOffset + at + Math.floor((wav.length - at) / 2) * 2));
const audio = Float32Array.from(pcm, (v) => v / 32768);

const finals = [];
let interims = 0;
let t = performance.now();
const session = new SpeechSession(model, dir, path.join(root, 'build/speech/silero_vad.onnx'), Math.max(1, Math.min(4, os.cpus().length >> 1)), {
  interim: () => interims++,
  final: (text, pause) => finals.push({ text, pause: pause === null ? null : Math.round(pause * 100) / 100 }),
});
const loadMs = Math.round(performance.now() - t);
t = performance.now();
for (let i = 0; i < audio.length; i += 1600) session.feed(audio.slice(i, i + 1600));
session.finish();
const ms = performance.now() - t;
await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);

const seconds = audio.length / 16000;
console.log(`${process.platform}-${process.arch}, ${model.id}: loaded in ${loadMs} ms, ${seconds.toFixed(1)} s of speech in ${(ms / 1000).toFixed(2)} s, ${interims} previews`);
console.log(finals);
if (!process.env.SPEECH_WAV) {
  const heard = finals.map((f) => f.text).join(' ').toLowerCase();
  for (const word of ['fellow', 'americans', 'country', 'can do for you', 'you can do']) if (!heard.includes(word)) throw new Error(`"${word}" was not recognized`);
  if (ms / 1000 > seconds) throw new Error('Recognition is slower than speaking');
}
