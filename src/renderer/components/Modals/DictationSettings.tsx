import React, { useEffect, useState } from 'react';
import { Download, Trash2, X } from 'lucide-react';
import { useSpeechModels } from '../../dictation/useSpeechModels';
import { cleanupOf, type DictationCleanup } from '../../../shared/speechCleanup';
import { DEFAULT_SPEECH_MODEL, SPEECH_MODELS } from '../../../shared/speechModels';

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

/** Settings → Notes → Dictation (0.15): which speech model to use, and getting or removing them. */
export const DictationSettings: React.FC<{ onToast: (message: string) => void }> = ({ onToast }) => {
  const { models, active, choose } = useSpeechModels();
  const [cleanup, setCleanup] = useState<DictationCleanup>(() => cleanupOf(null));
  useEffect(() => void window.osmium.getAppConfig().then((c) => setCleanup(cleanupOf(c.dictation))), []);
  const change = (part: Partial<DictationCleanup>) => {
    const next = { ...cleanup, ...part };
    setCleanup(next);
    void window.osmium.saveAppConfig({ dictation: next });
  };
  return (
    <section>
      <div className="settings-label">Dictation</div>
      <div className="speech-list" role="radiogroup" aria-label="Speech model">
        {SPEECH_MODELS.map((m) => {
          const s = models.find((x) => x.id === m.id);
          const busy = s?.progress !== undefined;
          return (
            <div key={m.id} className={`speech-row ${active === m.id ? 'active' : ''}`}>
              <label>
                <input type="radio" name="speech-model" checked={active === m.id} disabled={!s?.installed} onChange={() => void choose(m.id)} />
                <span>
                  <b>{m.name}</b>
                  <small>{m.description}</small>
                  <small>{m.languages}</small>
                  {s?.error && <small className="nd-error">{s.error}</small>}
                </span>
              </label>
              {m.bundled ? (
                <span className="speech-note">Built in</span>
              ) : busy ? (
                <span className="speech-progress">
                  <progress max={1} value={s!.progress} aria-label={`Downloading ${m.name}`} />
                  {Math.round(s!.progress! * 100)}%
                  <button className="icon-btn" aria-label={`Cancel the ${m.name} download`} title="Cancel" onClick={() => void window.osmium.cancelSpeechDownload(m.id)}>
                    <X size={13} />
                  </button>
                </span>
              ) : s?.installed ? (
                <button
                  className="low-btn"
                  aria-label={`Remove ${m.name}`}
                  onClick={async () => {
                    if (active === m.id) await choose(DEFAULT_SPEECH_MODEL);
                    await window.osmium.removeSpeechModel(m.id);
                    onToast(`Removed the ${m.name} speech model`);
                  }}
                >
                  <Trash2 size={13} /> Remove
                </button>
              ) : (
                <button
                  className="low-btn"
                  aria-label={`Download ${m.name}`}
                  onClick={async () => {
                    await choose(m.id); // used as soon as it's here
                    await window.osmium.downloadSpeechModel(m.id);
                  }}
                >
                  <Download size={13} /> Download ({mb(m.downloadBytes)})
                </button>
              )}
            </div>
          );
        })}
      </div>
      <label className="speech-option">
        <input type="checkbox" checked={cleanup.numbers} onChange={(e) => change({ numbers: e.target.checked })} />
        <span>
          Write numbers as digits
          <small>“two thousand and sixteen” becomes 2016. Counts below ten stay words. English only.</small>
        </span>
      </label>
      <label className="speech-option">
        <input type="checkbox" checked={cleanup.fillers} onChange={(e) => change({ fillers: e.target.checked })} />
        <span>
          Leave out “uh”, “um” and repeated words
          <small>Also when a word breaks off and starts again. English only.</small>
        </span>
      </label>
      <div className="settings-hint">
        Your voice is turned into text on this computer and is never sent anywhere or saved. Downloads come from the open-source sherpa-onnx project on GitHub and are checked before
        use.
      </div>
    </section>
  );
};
