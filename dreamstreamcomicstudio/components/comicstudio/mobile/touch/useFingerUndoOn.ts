// Whether a two-finger tap undoes (and a three-finger tap redoes) on the page canvas for the person signed in
// (VIS-2; docs/features/direct.md § Undo everywhere): the stored choice Preferences shows ("Tap with two fingers to
// undo", services/comicVoicePrefs.ts fingerUndo, synced through cloudSync like the other preferences), on unless turned
// off. Signed out it is on (there is no account to keep a choice for).

import { useAuth } from '../../../../contexts/AuthContext';
import { useComicVoicePrefs } from '../../../../services/comicVoicePrefs';

export function useFingerUndoOn(): boolean {
  const { user } = useAuth();
  const [prefs] = useComicVoicePrefs(user?.id);
  return prefs.fingerUndo !== false;
}
