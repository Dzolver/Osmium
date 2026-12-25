import React from 'react';
import { AudioLines, Loader2, Mic, Settings2, Square, X } from 'lucide-react';
import type { DictationState } from './useDictation';

interface Props {
  state: DictationState;
  error: string | null;
  level: number;
  seconds: number;
  modelName: string;
  onStart: () => void;
  onStop: () => void;
  onClose: () => void;
  onOpenSettings: () => void;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The recorder above a note (0.15). It waits for Record; nothing is recorded before that. */
export const DictationBar: React.FC<Props> = ({ state, error, level, seconds, modelName, onStart, onStop, onClose, onOpenSettings }) => {
  const on = state === 'recording' || state === 'starting';
  return (
    <div className={`dictation-bar ${on ? 'on' : ''}`} role="region" aria-label="Dictation">
      {on ? (
        <button className="dictation-main stop" onClick={onStop}>
          <Square size={13} fill="currentColor" /> Stop
        </button>
      ) : (
        <button className="dictation-main" onClick={onStart} disabled={state === 'finishing'}>
          {state === 'finishing' ? <Loader2 size={15} className="spin" /> : <Mic size={15} />} {state === 'finishing' ? 'Finishing…' : 'Record'}
        </button>
      )}
      <span className="dictation-status" role="status">
        {error ? (
          <span className="nd-error">{error}</span>
        ) : on ? (
          <>
            <span className="dictation-meter" aria-hidden="true">
              <span style={{ transform: `scaleX(${level})` }} />
            </span>
            <span className="dictation-clock">{clock(seconds)}</span>
            <span>Listening. Say “new line” or “new paragraph” to break the text.</span>
          </>
        ) : state === 'idle' ? (
          <>
            <AudioLines size={14} />
            <span>Ready. Press Record and speak; your words appear at the cursor.</span>
          </>
        ) : null}
      </span>
      <button className="nd-link" onClick={onOpenSettings} title="Choose the language and accuracy">
        <Settings2 size={13} /> {modelName}
      </button>
      {!on && (
        <button className="icon-btn" aria-label="Close the recorder" title="Close" onClick={onClose}>
          <X size={14} />
        </button>
      )}
    </div>
  );
};
