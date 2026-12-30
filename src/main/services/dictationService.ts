import { app, utilityProcess, type UtilityProcess } from 'electron';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DictationEvent } from '../../shared/types';
import { findSpeechModel, isSpeechModelId, SPEECH_MODELS, VAD_FILE, type SpeechModelId, type SpeechModelState } from '../../shared/speechModels';
import { cleanupOf, type DictationCleanup } from '../../shared/speechCleanup';
import { modelInstalled } from '../speech/modelStore';
import type { FromSpeech, ToSpeech } from '../speech/protocol';

const LOAD_TIMEOUT = 60_000;
const FINISH_TIMEOUT = 20_000;
/** The model stays in memory this long after dictation, so starting again is instant. */
const KEEP_WARM = 3 * 60_000;
/** A few minutes of audio may wait while the model loads; more than that means something is stuck. */
const MAX_WAITING = 16_000 * 180;

function speechRoot(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'speech') : path.join(app.getAppPath(), 'build', 'speech');
}
function engineDir(): string {
  if (app.isPackaged) return path.join(speechRoot(), 'engine');
  const platform = process.platform === 'win32' ? 'win' : process.platform;
  return path.join(app.getAppPath(), 'node_modules', `sherpa-onnx-${platform}-${process.arch}`);
}

/** Dictation (0.15): starts the speech process, passes it audio and passes back what it heard. */
export class DictationService {
  private child: UtilityProcess | null = null;
  private childModel: SpeechModelId | null = null;
  private ready: Promise<void> | null = null;
  private active = false;
  private loaded = false;
  private waiting: Float32Array[] = [];
  private waitingSamples = 0;
  private onFinished: (() => void) | null = null;
  private cleanup: DictationCleanup = cleanupOf(null);
  private idle: NodeJS.Timeout | null = null;
  private downloads = new Map<SpeechModelId, { child: UtilityProcess; progress: number }>();
  private errors = new Map<SpeechModelId, string>();

  constructor(private readonly onEvent: (ev: DictationEvent) => void, private readonly settings: () => Promise<{ model: unknown; cleanup: unknown }>) {}

  private modelDir(id: SpeechModelId): string {
    return findSpeechModel(id).bundled ? path.join(speechRoot(), 'models', id) : path.join(app.getPath('userData'), 'speech-models', id);
  }

  private fork(name: string): UtilityProcess {
    return utilityProcess.fork(path.join(__dirname, 'speech-process.js'), [], {
      serviceName: name,
      stdio: 'ignore',
      env: { ...process.env, OSMIUM_SPEECH_ENGINE: engineDir() },
    });
  }

  // ----- models --------------------------------------------------------------------------------

  async models(): Promise<SpeechModelState[]> {
    return Promise.all(
      SPEECH_MODELS.map(async ({ id }) => ({
        id,
        installed: await modelInstalled(this.modelDir(id), findSpeechModel(id)),
        progress: this.downloads.get(id)?.progress,
        error: this.errors.get(id),
      }))
    );
  }

  private modelsChanged(): void {
    void this.models().then((models) => this.onEvent({ type: 'models', models }));
  }

  download(id: unknown): void {
    if (!isSpeechModelId(id) || findSpeechModel(id).bundled || this.downloads.has(id)) return;
    const child = this.fork('Nebulore speech model download');
    this.downloads.set(id, { child, progress: 0 });
    this.errors.delete(id);
    const done = (error?: string) => {
      if (this.downloads.get(id)?.child !== child) return;
      this.downloads.delete(id);
      if (error) this.errors.set(id, error);
      child.kill();
      this.modelsChanged();
    };
    child.on('message', (m: FromSpeech) => {
      if (m.type === 'progress') {
        const d = this.downloads.get(id);
        if (d) d.progress = m.share;
        this.modelsChanged();
      } else if (m.type === 'downloaded') done();
      else if (m.type === 'error') done(m.message);
    });
    child.on('exit', () => done('The download stopped unexpectedly. Try again.'));
    child.postMessage({ type: 'download', model: id, dir: this.modelDir(id) } satisfies ToSpeech);
    this.modelsChanged();
  }

  async cancelDownload(id: unknown): Promise<void> {
    if (!isSpeechModelId(id)) return;
    const d = this.downloads.get(id);
    if (!d) return;
    this.downloads.delete(id);
    const gone = new Promise<void>((r) => d.child.once('exit', () => r()));
    d.child.kill();
    await gone;
    await fsp.rm(`${this.modelDir(id)}.part`, { recursive: true, force: true }).catch(() => undefined);
    this.modelsChanged();
  }

  async removeModel(id: unknown): Promise<void> {
    if (!isSpeechModelId(id) || findSpeechModel(id).bundled) return;
    if (this.childModel === id) await this.unload();
    await fsp.rm(this.modelDir(id), { recursive: true, force: true });
    this.modelsChanged();
  }

  // ----- dictation -----------------------------------------------------------------------------

  private async pickModel(): Promise<SpeechModelId> {
    const id = (await this.settings()).model;
    // A model that was removed or didn't finish downloading falls back to the built-in one.
    if (isSpeechModelId(id) && (await modelInstalled(this.modelDir(id), findSpeechModel(id)))) return id;
    return 'english';
  }

  private load(model: SpeechModelId): Promise<void> {
    if (this.child && this.childModel === model && this.ready) return this.ready;
    this.child?.kill();
    const child = this.fork('Nebulore speech');
    this.child = child;
    this.childModel = model;
    this.loaded = false;
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The speech model took too long to load.')), LOAD_TIMEOUT);
      child.on('message', (m: FromSpeech) => {
        if (this.child !== child) return;
        if (m.type === 'ready') {
          clearTimeout(timer);
          this.loaded = true;
          child.postMessage({ type: 'cleanup', how: this.cleanup } satisfies ToSpeech);
          for (const samples of this.waiting) child.postMessage({ type: 'audio', samples } satisfies ToSpeech);
          this.waiting = [];
          this.waitingSamples = 0;
          resolve();
        } else if (m.type === 'interim') this.onEvent({ type: 'interim', text: m.text });
        else if (m.type === 'final') this.onEvent({ type: 'final', text: m.text, pause: m.pause });
        else if (m.type === 'finished') this.onFinished?.();
        else if (m.type === 'error') {
          clearTimeout(timer);
          reject(new Error(m.message));
          this.fail(child, m.message);
        }
      });
      child.on('exit', () => {
        clearTimeout(timer);
        reject(new Error('The speech engine stopped.'));
        this.fail(child, 'The speech engine stopped unexpectedly. Press Record to try again.');
      });
    });
    this.ready.catch(() => undefined);
    const threads = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
    child.postMessage({ type: 'load', model, dir: this.modelDir(model), vad: path.join(speechRoot(), VAD_FILE.name), threads } satisfies ToSpeech);
    return this.ready;
  }

  private fail(child: UtilityProcess, message: string): void {
    if (this.child !== child) return;
    this.child = null;
    this.childModel = null;
    this.ready = null;
    this.loaded = false;
    child.kill();
    this.onFinished?.();
    if (this.active) this.onEvent({ type: 'error', message });
    this.active = false;
  }

  /** Audio may be sent as soon as this is called: it waits until the model has loaded. */
  async start(): Promise<{ ok: boolean; model?: SpeechModelId; message?: string }> {
    if (this.idle) clearTimeout(this.idle);
    this.waiting = [];
    this.waitingSamples = 0;
    this.active = true;
    try {
      const model = await this.pickModel();
      this.cleanup = cleanupOf((await this.settings()).cleanup);
      if (this.loaded && this.childModel === model) this.child?.postMessage({ type: 'cleanup', how: this.cleanup } satisfies ToSpeech);
      if (!this.active) return { ok: false };
      await this.load(model);
      return { ok: true, model };
    } catch (err) {
      const quiet = !this.active;
      this.active = false;
      return { ok: false, message: quiet ? undefined : err instanceof Error ? err.message : 'Dictation could not start.' };
    }
  }

  audio(samples: unknown): void {
    if (!this.active || !(samples instanceof Float32Array) || samples.length > 16_000) return;
    if (this.loaded) this.child?.postMessage({ type: 'audio', samples } satisfies ToSpeech);
    else if (this.waitingSamples < MAX_WAITING) {
      this.waiting.push(samples);
      this.waitingSamples += samples.length;
    }
  }

  /** Resolves when the last words have been recognized. */
  async stop(): Promise<void> {
    if (!this.active) return;
    await this.ready?.catch(() => undefined);
    if (this.child && this.active) {
      const child = this.child;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, FINISH_TIMEOUT);
        this.onFinished = () => {
          clearTimeout(timer);
          resolve();
        };
        child.postMessage({ type: 'finish' } satisfies ToSpeech);
      });
      this.onFinished = null;
    }
    this.active = false;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => void this.unload(), KEEP_WARM);
  }

  private async unload(): Promise<void> {
    const child = this.child;
    if (!child || this.active) return;
    this.child = null;
    this.childModel = null;
    this.ready = null;
    this.loaded = false;
    const gone = new Promise<void>((r) => child.once('exit', () => r()));
    child.kill();
    await gone;
  }

  dispose(): void {
    if (this.idle) clearTimeout(this.idle);
    this.active = false;
    const child = this.child;
    this.child = null;
    child?.kill();
    for (const d of this.downloads.values()) d.child.kill();
    this.downloads.clear();
  }
}
