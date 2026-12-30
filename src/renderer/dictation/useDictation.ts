import { useCallback, useEffect, useRef, useState } from 'react';
import workletUrl from './pcm-worklet.js?url&no-inline';

export type DictationState = 'idle' | 'starting' | 'recording' | 'finishing';

interface Options {
  onInterim: (text: string) => void;
  onFinal: (text: string, pause: number | null) => void;
  /** The last words are in. */
  onStopped: () => void;
}

interface Mic {
  stop: () => Promise<void>;
}

async function openMic(onBlock: (block: Float32Array) => void, onLost: () => void): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());
  try {
    // The browser resamples to what the speech model expects.
    const ctx = new AudioContext({ sampleRate: 16000 });
    const source = ctx.createMediaStreamSource(stream);
    const quiet = ctx.createGain();
    quiet.gain.value = 0;
    quiet.connect(ctx.destination);
    let tap: AudioNode;
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'osmium-pcm-tap');
      node.port.onmessage = (e) => onBlock(e.data as Float32Array);
      tap = node;
    } catch {
      const node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => onBlock(new Float32Array(e.inputBuffer.getChannelData(0)));
      tap = node;
    }
    source.connect(tap);
    tap.connect(quiet);
    stream.getAudioTracks()[0]?.addEventListener('ended', onLost);
    if (ctx.state === 'suspended') await ctx.resume();
    return {
      stop: async () => {
        source.disconnect();
        tap.disconnect();
        stopTracks();
        await ctx.close().catch(() => undefined);
      },
    };
  } catch (err) {
    stopTracks();
    throw err;
  }
}

function micError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'Nebulore may not use the microphone. Allow it in your system’s privacy settings, then try again.';
  if (name === 'NotFoundError') return 'No microphone was found. Connect one, then try again.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it, then try again.';
  return err instanceof Error ? err.message : 'The microphone could not be opened.';
}

/** Recording for dictation (0.15). Nothing is recorded until `start` is called. */
export function useDictation(options: Options) {
  const [state, setStateValue] = useState<DictationState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const opts = useRef(options);
  opts.current = options;
  const mic = useRef<Mic | null>(null);
  const run = useRef(0);
  const stateRef = useRef<DictationState>('idle');
  const setState = (s: DictationState) => {
    stateRef.current = s;
    setStateValue(s);
  };

  const closeMic = async () => {
    const m = mic.current;
    mic.current = null;
    setLevel(0);
    await m?.stop();
  };

  const stop = useCallback(async () => {
    if (stateRef.current !== 'recording' && stateRef.current !== 'starting') return;
    const mine = ++run.current;
    setState('finishing');
    await closeMic();
    await window.osmium.stopDictation().catch(() => undefined);
    // Events and this reply travel separately; let the last phrase arrive first.
    await new Promise((r) => setTimeout(r, 30));
    if (mine !== run.current) return;
    opts.current.onStopped();
    setState('idle');
  }, []);

  const start = useCallback(async () => {
    if (stateRef.current !== 'idle') return;
    const mine = ++run.current;
    setError(null);
    setSeconds(0);
    setState('starting');
    let blocks = 0;
    try {
      const m = await openMic(
        (block) => {
          if (mine !== run.current) return;
          let sum = 0;
          for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
          setLevel(Math.min(1, Math.sqrt(sum / block.length) * 7));
          if (++blocks % 10 === 0) setSeconds(Math.round((blocks * block.length) / 16000));
          void window.osmium.dictationAudio(block);
        },
        () => void stop()
      );
      if (mine !== run.current) return void m.stop();
      mic.current = m;
    } catch (err) {
      if (mine !== run.current) return;
      setError(micError(err));
      setState('idle');
      return;
    }
    // Recording has begun: what is said while the model loads is kept and recognized after it.
    setState('recording');
    const res = await window.osmium.startDictation().catch((e: unknown) => ({ ok: false, message: String(e) }));
    if (mine !== run.current || res.ok) return;
    await closeMic();
    if (res.message) setError(res.message);
    setState('idle');
  }, [stop]);

  useEffect(
    () =>
      window.osmium.onDictationEvent((ev) => {
        if (stateRef.current === 'idle') return;
        if (ev.type === 'interim') opts.current.onInterim(ev.text ?? '');
        else if (ev.type === 'final') opts.current.onFinal(ev.text ?? '', ev.pause ?? null);
        else if (ev.type === 'error') {
          run.current++;
          void closeMic();
          opts.current.onInterim('');
          setError(ev.message ?? 'Dictation stopped.');
          setState('idle');
        }
      }),
    []
  );

  // Leaving the note stops the microphone.
  const cancel = useCallback(() => {
    if (stateRef.current === 'idle') return;
    run.current++;
    setState('idle');
    void closeMic();
    void window.osmium.stopDictation().catch(() => undefined);
  }, []);
  useEffect(() => cancel, [cancel]);

  return { state, error, level, seconds, start, stop, cancel, clearError: () => setError(null) };
}
