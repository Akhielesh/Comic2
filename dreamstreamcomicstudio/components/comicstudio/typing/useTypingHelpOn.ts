// Whether "Fix my typing" is on for the person signed in (docs/features/voice-dictation.md § Typing help): the same
// stored choice Preferences shows (services/comicVoicePrefs.ts typingHelp, through cloudSync), on unless turned off.
// Signed out, it is on (there is no account to keep a choice for).

import { useAuth } from '../../../contexts/AuthContext';
import { useComicVoicePrefs } from '../../../services/comicVoicePrefs';

export function useTypingHelpOn(): boolean {
  const { user } = useAuth();
  const [prefs] = useComicVoicePrefs(user?.id);
  return prefs.typingHelp !== false;
}
