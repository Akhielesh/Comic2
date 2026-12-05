// useVoice (docs/features/simple-creation.md): the voice the Director talks in for this person on this comic, as the
// server will derive it (shared/comic/voiceDoc.ts voiceOfDoc, the same function), and its profile on this screen. The
// conversation reads it to fold a reply still streaming after the same number of sentences the server will keep shown,
// and to cap the chips it offers; RecapCard reads it to stay out of the young and simple voices.

import { useMemo } from 'react';
import { simpleOn, youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { voiceProfile, type Surface, type Voice, type VoiceChoice, type VoiceProfile } from '../../../shared/comic/voice';
import { voiceOfDoc } from '../../../shared/comic/voiceDoc';
import { useAuth } from '../../../contexts/AuthContext';
import { useComicVoicePrefs, voicePreferenceOf } from '../../../services/comicVoicePrefs';
import { useFormFactor } from '../mobile/useFormFactor';
import { surfaceOf } from './studioHint';

export interface StudioVoice {
  voice: Voice;
  profile: VoiceProfile;
  surface: Surface;
  /** COMIC_SIMPLE admits this person (off: always balanced). */
  on: boolean;
}

type VoiceDoc = Pick<ComicDoc, 'conversation' | 'settings'>;

// One derivation per doc and inputs: every reply row reads the voice, and the doc object only changes with the doc.
const cache = new WeakMap<object, Map<string, Voice>>();

/** voiceOfDoc, remembered per doc object (rows share it). */
export const studioVoiceOf = (caps: StudioCaps | null | undefined, doc: VoiceDoc | null | undefined, preference?: VoiceChoice): Voice => {
  const on = simpleOn(caps);
  const young = youngCreatorOf(caps);
  if (!on) return 'balanced';
  if (!doc) return voiceOfDoc({ simpleOn: on, youngCreator: young, preference }, null);
  const key = `${young ? 1 : 0}:${preference ?? ''}`;
  let byInputs = cache.get(doc);
  if (!byInputs) {
    byInputs = new Map();
    cache.set(doc, byInputs);
  }
  const hit = byInputs.get(key);
  if (hit) return hit;
  const voice = voiceOfDoc({ simpleOn: on, youngCreator: young, preference }, doc);
  byInputs.set(key, voice);
  return voice;
};

/** This person's voice on this comic and its profile on this screen. */
export function useVoice(studio: { caps?: StudioCaps | null; doc?: VoiceDoc | null }): StudioVoice {
  const { user } = useAuth();
  const [prefs] = useComicVoicePrefs(user?.id);
  const ff = useFormFactor();
  const surface = surfaceOf(ff);
  const preference = voicePreferenceOf(prefs);
  const voice = studioVoiceOf(studio.caps, studio.doc, preference);
  return useMemo(() => ({ voice, profile: voiceProfile(voice, surface), surface, on: simpleOn(studio.caps) }), [voice, surface, studio.caps]);
}
