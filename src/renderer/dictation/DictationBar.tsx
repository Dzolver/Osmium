import React from 'react';
import { AudioLines, Loader2, Mic, Settings2, Square, X } from 'lucide-react';
import { VoiceLevel } from './VoiceCloud';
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

/** The recorder, floating over the note. It waits for Record; nothing is recorded before that. */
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
            <VoiceLevel level={level} />
            <span className="dictation-clock">{clock(seconds)}</span>
            <span title="Say “new line” or “new paragraph” to break the text">Listening</span>
          </>
        ) : state === 'idle' ? (
          <>
            <AudioLines size={14} />
            <span>Press Record and speak</span>
          </>
        ) : null}
      </span>
      {!on && (
        <button className="icon-btn" onClick={onOpenSettings} title={`${modelName}. Choose the language and accuracy`} aria-label="Dictation settings">
          <Settings2 size={15} />
        </button>
      )}
      {!on && (
        <button className="icon-btn" aria-label="Close the recorder" title="Close" onClick={onClose}>
          <X size={14} />
        </button>
      )}
    </div>
  );
};
