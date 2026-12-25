import type { SpeechModelId } from '../../shared/speechModels';

/** Messages between the main process and the speech process. */
export type ToSpeech =
  | { type: 'load'; model: SpeechModelId; dir: string; vad: string; threads: number }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'finish' }
  | { type: 'download'; model: SpeechModelId; dir: string };

export type FromSpeech =
  | { type: 'ready' }
  | { type: 'interim'; text: string }
  | { type: 'final'; text: string; pause: number | null }
  | { type: 'finished' }
  | { type: 'progress'; share: number }
  | { type: 'downloaded' }
  | { type: 'error'; message: string };
