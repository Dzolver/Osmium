/** The speech process: recognition and model downloads run here, so the app never waits for them. */
import { net } from 'electron';
import { findSpeechModel } from '../../shared/speechModels';
import { downloadModel, type Fetch } from './modelStore';
import type { FromSpeech, ToSpeech } from './protocol';
import type { SpeechSession } from './session';

const port = process.parentPort;
const send = (m: FromSpeech) => port.postMessage(m);
let session: SpeechSession | null = null;

port.on('message', ({ data }: { data: ToSpeech }) => {
  void (async () => {
    try {
      if (data.type === 'load') {
        const { SpeechSession: Session } = await import('./session');
        session = new Session(findSpeechModel(data.model), data.dir, data.vad, data.threads, {
          interim: (text) => send({ type: 'interim', text }),
          final: (text, pause) => send({ type: 'final', text, pause }),
        });
        send({ type: 'ready' });
      } else if (data.type === 'cleanup') {
        if (session) session.cleanup = data.how;
      } else if (data.type === 'audio') {
        session?.feed(data.samples);
      } else if (data.type === 'finish') {
        session?.finish();
        send({ type: 'finished' });
      } else if (data.type === 'download') {
        let last = -1;
        await downloadModel(findSpeechModel(data.model), data.dir, {
          fetch: ((url, init) => net.fetch(url, init as RequestInit)) as Fetch,
          onProgress: (share) => {
            if (Math.floor(share * 200) === last) return;
            last = Math.floor(share * 200);
            send({ type: 'progress', share });
          },
        });
        send({ type: 'downloaded' });
      }
    } catch (err) {
      send({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  })();
});
