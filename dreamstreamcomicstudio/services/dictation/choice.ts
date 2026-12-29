// Whether this person has ever chosen how the mic listens. Until they have, a mic that asks first (Comic Studio's
// composer) offers the two ways once, in one short choice, instead of starting a large download unasked.

/** Where useDictation keeps the choice on this device. */
export const DICTATION_SETTINGS_KEY = 'ds.dictation.v1';

export const dictationChosen = (): boolean => {
  try {
    const raw = JSON.parse(localStorage.getItem(DICTATION_SETTINGS_KEY) ?? 'null') as { engine?: unknown } | null;
    return raw?.engine === 'whisper' || raw?.engine === 'webspeech';
  } catch {
    return false;
  }
};
