import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_SPEECH_MODEL, isSpeechModelId, type SpeechModelId, type SpeechModelState } from '../../shared/speechModels';

/** Which speech models are here, and which one is chosen (0.15). */
export function useSpeechModels() {
  const [models, setModels] = useState<SpeechModelState[]>([]);
  const [chosen, setChosen] = useState<SpeechModelId>(DEFAULT_SPEECH_MODEL);
  useEffect(() => {
    let alive = true;
    void window.osmium.getSpeechModels().then((m) => alive && setModels(m));
    const read = () => void window.osmium.getAppConfig().then((c) => alive && setChosen(isSpeechModelId(c.speechModel) ? c.speechModel : DEFAULT_SPEECH_MODEL));
    read();
    window.addEventListener('osmium:speech-model', read);
    const off = window.osmium.onDictationEvent((ev) => ev.type === 'models' && ev.models && setModels(ev.models));
    return () => {
      alive = false;
      window.removeEventListener('osmium:speech-model', read);
      off();
    };
  }, []);
  const choose = useCallback(async (id: SpeechModelId) => {
    setChosen(id);
    await window.osmium.saveAppConfig({ speechModel: id });
    window.dispatchEvent(new Event('osmium:speech-model'));
  }, []);
  // A chosen model that isn't here (yet) means the built-in one is used.
  const active = models.find((m) => m.id === chosen)?.installed === false ? DEFAULT_SPEECH_MODEL : chosen;
  return { models, chosen, active, choose };
}
