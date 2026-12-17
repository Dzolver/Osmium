import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DictationEvent } from '../../shared/types';

type AsrPipelineFn = (audio: Float32Array) => Promise<{ text: string }>;

const MODEL_ID = 'onnx-community/moonshine-tiny-ONNX';

function resolveModelsCacheDir(): string {
  const candidates = [
    process.env.OSMIUM_MODELS_DIR,
    process.resourcesPath ? path.join(process.resourcesPath, 'models') : undefined,
    process.env.OSMIUM_BUNDLED_ROOT
      ? path.join(process.env.OSMIUM_BUNDLED_ROOT, 'build', 'models')
      : undefined,
    path.join(process.cwd(), 'build', 'models'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fsSync.existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0] ?? path.join(process.cwd(), 'build', 'models');
}

function resolveTransformersEntry(): string {
  const candidates = [
    process.env.OSMIUM_BUNDLED_ROOT
      ? path.join(
          process.env.OSMIUM_BUNDLED_ROOT,
          'node_modules',
          '@huggingface',
          'transformers',
          'dist',
          'transformers.node.mjs'
        )
      : undefined,
    path.join(
      process.cwd(),
      'node_modules',
      '@huggingface',
      'transformers',
      'dist',
      'transformers.node.mjs'
    ),
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fsSync.existsSync(p)) {
      return pathToFileURL(p).href;
    }
  }
  return '@huggingface/transformers';
}

export class DictationService {
  private asrPromise: Promise<AsrPipelineFn> | null = null;
  private onEvent: (ev: DictationEvent) => void;
  private active = false;

  constructor(onEvent: (ev: DictationEvent) => void) {
    this.onEvent = onEvent;
  }

  private async getPipeline(): Promise<AsrPipelineFn> {
    if (!this.asrPromise) {
      this.asrPromise = (async () => {
        const entry = resolveTransformersEntry();
        const { pipeline, env } = await import(entry);
        const cacheDir = resolveModelsCacheDir();
        env.cacheDir = cacheDir;
        env.localModelPath = cacheDir;
        env.allowRemoteModels = false;

        const pipe = await pipeline('automatic-speech-recognition', MODEL_ID, {
          dtype: 'q8',
          local_files_only: true,
        });
        return pipe as AsrPipelineFn;
      })();
    }
    return this.asrPromise;
  }

  async warmUp(): Promise<{ ok: boolean; engine: 'native' | 'none'; message?: string }> {
    try {
      this.active = true;
      this.onEvent({
        type: 'status',
        listening: true,
        message: 'Loading local neural speech model...',
      });
      await this.getPipeline();
      this.onEvent({
        type: 'status',
        listening: true,
        message: 'Listening offline (Local Neural AI)...',
      });
      return { ok: true, engine: 'native' };
    } catch (err) {
      this.active = false;
      this.asrPromise = null;
      const msg = err instanceof Error ? err.message : 'Failed to load offline speech model';
      this.onEvent({ type: 'error', listening: false, message: msg });
      return { ok: false, engine: 'none', message: msg };
    }
  }

  async transcribeChunk(pcm16k: Float32Array | number[]): Promise<string> {
    const samples = pcm16k instanceof Float32Array ? pcm16k : new Float32Array(pcm16k);
    if (samples.length < 1600) return '';

    const pipe = await this.getPipeline();
    const res = await pipe(samples);
    const text = (res?.text ?? '').trim();
    if (text && this.active) {
      this.onEvent({ type: 'final', text, listening: true });
    }
    return text;
  }

  async start(): Promise<{ ok: boolean; engine: 'native' | 'none'; message?: string }> {
    return this.warmUp();
  }

  async stop(): Promise<void> {
    this.active = false;
    this.onEvent({ type: 'status', listening: false, message: 'Dictation stopped' });
  }
}
