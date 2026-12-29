/**
 * Turns a stream of 16 kHz audio into phrases (0.15). A voice detector finds where speech starts and
 * stops; while someone is speaking, the phrase so far is recognized again and again for the live
 * preview, and once more in full when they pause.
 */
// @ts-expect-error The package has no type declarations for its parts.
import { OfflineRecognizer } from 'sherpa-onnx-node/non-streaming-asr.js';
// @ts-expect-error (as above)
import { Vad } from 'sherpa-onnx-node/vad.js';
import path from 'node:path';
import { cleanDictation, DEFAULT_CLEANUP, looksEnglish, type DictationCleanup } from '../../shared/speechCleanup';
import type { SpeechModel } from '../../shared/speechModels';

const RATE = 16000;
const FRAME = 512;
/** Longest stretch without a pause; the detector looks for a shorter one as this gets near. */
const MAX_SPEECH = 18;
/**
 * Short pauses don't end a phrase: models make fewer mistakes when they hear whole sentences. The
 * preview shows the words meanwhile, so waiting this long isn't noticeable.
 */
const PHRASE_PAUSE = 1.25;
/** …but once it is this long, its finished sentences are written, */
const LONG_PHRASE = 10;
/** and when no sentence ends in it, everything is, at the next short pause. */
const LONGEST_PHRASE = 24;
/** "Dr.", "p.m." and the like don't end a sentence. */
const ABBREVIATION = /(?:^|\s)(?:(?:\p{L}\.)+|Mr\.|Mrs\.|Ms\.|Dr\.|St\.|vs\.|etc\.|Prof\.)$/iu;

interface Heard {
  text: string;
  tokens: string[];
  /** Seconds at which each token starts. */
  times: number[];
}

export interface SessionEvents {
  interim: (text: string) => void;
  /** `pause` is the silence before the phrase in seconds, or null for the first one. */
  final: (text: string, pause: number | null) => void;
}

function modelConfig(model: SpeechModel, dir: string): Record<string, unknown> {
  const at = (name: string) => path.join(dir, name);
  const tokens = at('tokens.txt');
  if (model.kind === 'nemo_ctc') return { nemoCtc: { model: at('model.int8.onnx') }, tokens };
  if (model.kind === 'sense_voice') return { senseVoice: { model: at('model.int8.onnx'), language: '', useInverseTextNormalization: 1 }, tokens };
  if (model.kind === 'zipformer')
    return {
      transducer: { encoder: at('encoder-epoch-99-avg-1.int8.onnx'), decoder: at('decoder-epoch-99-avg-1.onnx'), joiner: at('joiner-epoch-99-avg-1.int8.onnx') },
      tokens,
    };
  return {
    transducer: { encoder: at('encoder.int8.onnx'), decoder: at('decoder.int8.onnx'), joiner: at('joiner.int8.onnx') },
    tokens,
    modelType: 'nemo_transducer',
  };
}

export class SpeechSession {
  private readonly recognizer;
  private readonly vad;
  /** Recent audio, and the position of its first sample since the start. */
  private audio = new Float32Array(RATE * (MAX_SPEECH + LONGEST_PHRASE + 18));
  private used = 0;
  private origin = 0;
  private rest = new Float32Array(0);
  /** The phrase being spoken: where it starts, and where its last finished stretch ends. */
  private from = -1;
  private to = -1;
  private lastEnd: number | null = null;
  private lastInterimAt = 0;
  private interimCost = 0;
  private interimText = '';
  cleanup: DictationCleanup = DEFAULT_CLEANUP;
  /** Whether the last phrase was English; short ones can't tell by themselves. */
  private english = true;

  constructor(private readonly model: SpeechModel, dir: string, vadFile: string, threads: number, private readonly on: SessionEvents) {
    this.recognizer = new OfflineRecognizer({
      featConfig: { sampleRate: RATE, featureDim: 80 },
      modelConfig: { ...modelConfig(model, dir), numThreads: threads, provider: 'cpu', debug: 0 },
    });
    this.vad = new Vad(
      {
        sileroVad: { model: vadFile, threshold: 0.45, minSilenceDuration: 0.45, minSpeechDuration: 0.2, windowSize: FRAME, maxSpeechDuration: MAX_SPEECH },
        sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: 0,
      },
      60
    );
    this.recognize(new Float32Array(RATE)); // the first run is slow; get it out of the way
  }

  private recognize(samples: Float32Array): Heard {
    const stream = this.recognizer.createStream();
    stream.acceptWaveform({ sampleRate: RATE, samples });
    this.recognizer.decode(stream);
    const r = this.recognizer.getResult(stream) as { text?: string; tokens?: string[]; timestamps?: ArrayLike<number> };
    return { text: String(r.text ?? '').trim(), tokens: r.tokens ?? [], times: Array.from(r.timestamps ?? []) };
  }

  private clean(text: string): string {
    if (this.model.id === 'english') this.english = true;
    else if (this.model.id === 'best') this.english = looksEnglish(text, this.english);
    else this.english = looksEnglish(text, false);
    return cleanDictation(text, this.cleanup, this.english);
  }

  private get position(): number {
    return this.origin + this.used;
  }

  private remember(frame: Float32Array): void {
    if (this.used + frame.length > this.audio.length) {
      const keep = Math.floor(this.audio.length * 0.75);
      this.audio.copyWithin(0, this.used - keep, this.used);
      this.origin += this.used - keep;
      this.used = keep;
    }
    this.audio.set(frame, this.used);
    this.used += frame.length;
  }

  private slice(from: number, to: number): Float32Array {
    const a = Math.max(0, from - this.origin);
    return this.audio.slice(a, Math.max(a, Math.min(this.used, to - this.origin)));
  }

  feed(samples: Float32Array): void {
    let data = samples;
    if (this.rest.length) {
      data = new Float32Array(this.rest.length + samples.length);
      data.set(this.rest);
      data.set(samples, this.rest.length);
    }
    let i = 0;
    for (; i + FRAME <= data.length; i += FRAME) {
      const frame = data.slice(i, i + FRAME);
      this.remember(frame);
      this.vad.acceptWaveform(frame);
      this.takePhrases();
    }
    this.rest = data.slice(i);
    if (this.vad.isDetected()) {
      if (this.from < 0) this.from = Math.max(this.lastEnd ?? 0, this.position - Math.round(RATE * 0.6));
      this.preview(this.position);
    } else if (this.to >= 0) {
      if (this.position - this.to >= RATE * PHRASE_PAUSE) this.endPhrase();
      else this.preview(this.to);
    }
  }

  /** Stretches of speech the detector has finished join the current phrase. */
  private takePhrases(): void {
    while (!this.vad.isEmpty()) {
      const seg = this.vad.front(false) as { start: number; samples: Float32Array };
      this.vad.pop();
      if (this.to < 0) this.from = seg.start;
      this.to = seg.start + seg.samples.length;
      if (this.to - this.from >= RATE * LONGEST_PHRASE) this.endPhrase();
      else if (this.to - this.from >= RATE * LONG_PHRASE) this.endSentences();
    }
  }

  /**
   * Someone who speaks without long pauses: write the sentences that are complete, and hear the rest
   * again together with what follows, so no sentence is torn apart.
   */
  private endSentences(): void {
    const start = Math.max(this.origin, this.from - RATE * 0.2);
    const { tokens, times } = this.recognize(this.slice(start, this.to + RATE * 0.2));
    if (times.length !== tokens.length) return;
    const plain = tokens.map((t) => t.replace(/\u2581/g, ' '));
    for (let k = plain.length - 2; k > 0; k--) {
      if (!/[.!?]$/.test(plain[k]) || !/^ /.test(plain[k + 1])) continue;
      const said = plain.slice(0, k + 1).join('').trim();
      if (ABBREVIATION.test(said)) continue;
      const cut = this.quietest(start + times[k] * RATE, start + (times[k + 1] + 0.16) * RATE);
      if (cut - this.from < RATE * 2 || this.to - cut < RATE * 0.3) continue;
      const text = this.clean(said);
      const pause = this.lastEnd === null ? null : Math.max(0, (this.from - this.lastEnd) / RATE);
      if (text) this.on.final(text, pause);
      this.from = cut;
      this.lastEnd = cut;
      this.interimText = '';
      return;
    }
  }

  /** The quietest moment between two positions: the token times aren't exact enough to cut at. */
  private quietest(from: number, to: number): number {
    const step = RATE / 100;
    let best = Math.round((from + to) / 2);
    let least = Infinity;
    for (let at = Math.round(from); at < to; at += step) {
      let sum = 0;
      for (const v of this.slice(at - step * 2, at + step * 2)) sum += v * v;
      if (sum < least) (least = sum), (best = at);
    }
    return best;
  }

  private endPhrase(): void {
    if (this.to < 0) return;
    // A little extra at both ends keeps soft first and last sounds.
    const text = this.clean(this.recognize(this.slice(Math.max(this.from - RATE * 0.2, this.lastEnd ?? 0), this.to + RATE * 0.2)).text);
    const pause = this.lastEnd === null ? null : Math.max(0, (this.from - this.lastEnd) / RATE);
    if (text) {
      this.lastEnd = this.to;
      this.on.final(text, pause);
    } else this.on.interim('');
    this.from = -1;
    this.to = -1;
    this.interimText = '';
  }

  private preview(to: number): void {
    const now = Date.now();
    // On a slow computer the preview updates less often, so it never delays the final text.
    if (now - this.lastInterimAt < Math.max(350, this.interimCost * 3)) return;
    if (to - this.from < RATE * 0.5) return;
    const text = this.clean(this.recognize(this.slice(Math.max(this.from - RATE * 0.2, this.lastEnd ?? 0), to)).text);
    this.lastInterimAt = Date.now();
    this.interimCost = this.lastInterimAt - now;
    if (text !== this.interimText) {
      this.interimText = text;
      this.on.interim(text);
    }
  }

  /** The microphone stopped: recognize what is left. */
  finish(): void {
    if (this.rest.length) {
      const frame = new Float32Array(FRAME);
      frame.set(this.rest);
      this.rest = new Float32Array(0);
      this.remember(frame);
      this.vad.acceptWaveform(frame);
    }
    this.vad.flush();
    this.takePhrases();
    this.endPhrase();
    this.vad.reset();
    this.origin = 0;
    this.used = 0;
    this.from = -1;
    this.to = -1;
    this.lastEnd = null;
    this.interimText = '';
  }
}
