/**
 * Speech models for dictation (0.15). They run on this computer with sherpa-onnx
 * (https://github.com/k2-fsa/sherpa-onnx, Apache-2.0); audio never leaves it.
 *
 * `english` ships with Nebulore. The others are downloaded from the sherpa-onnx releases when the user
 * asks for them. Every file is checked against the size and SHA-256 below before it is used, so a
 * changed or broken download is refused.
 */
export type SpeechModelId = 'english' | 'best' | 'korean' | 'japanese-chinese';

export interface SpeechModelFile {
  name: string;
  bytes: number;
  sha256: string;
}

export interface SpeechModel {
  id: SpeechModelId;
  name: string;
  description: string;
  languages: string;
  kind: 'nemo_ctc' | 'nemo_transducer' | 'zipformer' | 'sense_voice';
  bundled: boolean;
  /** Name of the archive in the sherpa-onnx `asr-models` release, and of the folder inside it. */
  archive: string;
  downloadBytes: number;
  files: readonly SpeechModelFile[];
  /** The same model as it was packed before: still accepted, on disk and as a download. */
  earlier?: readonly SpeechModelFile[];
  credit: string;
}

export const SPEECH_MODEL_SOURCE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/';

const PARAKEET_V3_COMMON: readonly SpeechModelFile[] = [
  { name: 'decoder.int8.onnx', bytes: 11845274, sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
  { name: 'joiner.int8.onnx', bytes: 6355277, sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
  { name: 'tokens.txt', bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
];

export const SPEECH_MODELS: readonly SpeechModel[] = [
  {
    id: 'english',
    name: 'English',
    description: 'Fast and light. Good for everyday dictation on any computer.',
    languages: 'English',
    kind: 'nemo_ctc',
    bundled: true,
    archive: 'sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8',
    downloadBytes: 104337827,
    files: [
      { name: 'model.int8.onnx', bytes: 131652171, sha256: '9177a9146cf32ee0cc8152276ef95116f312018d316be37ccf57f7efea81fc1a' },
      { name: 'tokens.txt', bytes: 9953, sha256: '450e56bd2f036fe5b6aa821865838cc5aa9d8b0106134ce9a9ba0664abe6cd10' },
    ],
    credit: 'NVIDIA Parakeet TDT-CTC 110M, CC BY 4.0',
  },
  {
    id: 'best',
    name: 'Highest accuracy',
    description: 'Fewest mistakes, also with background noise. Uses about 1.2 GB of memory while dictating.',
    languages: 'English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian and 15 more European languages',
    kind: 'nemo_transducer',
    bundled: false,
    archive: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    downloadBytes: 488140948,
    // Repacked on 2026-12-25: the encoder's weights moved to a file of their own. They are the same weights.
    files: [
      { name: 'encoder.int8.onnx', bytes: 42455691, sha256: 'd3b34b1c10a55f1346d8d7d9ab20e162ecda65dc128c3eb46cc80580d5e126ec' },
      { name: 'encoder.int8.weights', bytes: 610897920, sha256: '20ae5418d9d0a91e0ebe711d1c308dc01b63995aa7e46da42ab2b4e53106e98f' },
      ...PARAKEET_V3_COMMON,
    ],
    earlier: [
      { name: 'encoder.int8.onnx', bytes: 653312901, sha256: '75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f' },
      ...PARAKEET_V3_COMMON,
    ],
    credit: 'NVIDIA Parakeet TDT 0.6B v3, CC BY 4.0',
  },
  {
    id: 'korean',
    name: 'Korean',
    description: 'Made for Korean, with correct spacing between words.',
    languages: 'Korean',
    kind: 'zipformer',
    bundled: false,
    archive: 'sherpa-onnx-zipformer-korean-2024-06-24',
    downloadBytes: 329740690,
    files: [
      { name: 'encoder-epoch-99-avg-1.int8.onnx', bytes: 70784728, sha256: '8b196d723421a0513c98ec25da2c43420c029e817f5e4a90b29ff80291c0af2b' },
      { name: 'decoder-epoch-99-avg-1.onnx', bytes: 11309084, sha256: 'b486221625f4680659c21eaf0505c50e64a897583af4f9ca6f87dea762a33885' },
      { name: 'joiner-epoch-99-avg-1.int8.onnx', bytes: 2581421, sha256: 'eb654db1ea2cc9d63474855f65958b6059084692a9f2eb4f3812aceb1e416a20' },
      { name: 'tokens.txt', bytes: 60246, sha256: '016bdf0965029263b7ad01b742366ee542ef0bef38261510e8176ff6f2e9e668' },
    ],
    credit: 'KsponSpeech Zipformer by johnBamma, Apache-2.0',
  },
  {
    id: 'japanese-chinese',
    name: 'Japanese and Chinese',
    description: 'Finds the language by itself. Also understands some English.',
    languages: 'Japanese, Mandarin, Cantonese, English',
    kind: 'sense_voice',
    bundled: false,
    archive: 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17',
    downloadBytes: 163002883,
    files: [
      { name: 'model.int8.onnx', bytes: 239233841, sha256: 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51' },
      { name: 'tokens.txt', bytes: 315894, sha256: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc' },
    ],
    credit: 'FunAudioLLM SenseVoiceSmall, FunASR Model License',
  },
];

/** Finds where speech starts and stops (Silero VAD, MIT). Ships with Nebulore. */
export const VAD_FILE: SpeechModelFile & { url: string } = {
  name: 'silero_vad.onnx',
  url: `${SPEECH_MODEL_SOURCE}silero_vad.onnx`,
  bytes: 643854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
};

export const DEFAULT_SPEECH_MODEL: SpeechModelId = 'english';
export const isSpeechModelId = (v: unknown): v is SpeechModelId => SPEECH_MODELS.some((m) => m.id === v);
export const findSpeechModel = (id: unknown): SpeechModel => SPEECH_MODELS.find((m) => m.id === id) ?? SPEECH_MODELS[0];

export interface SpeechModelState {
  id: SpeechModelId;
  installed: boolean;
  /** 0–1 while downloading. */
  progress?: number;
  error?: string;
}
