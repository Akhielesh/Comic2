// useCoach (docs/features/first-comic-coach.md; fn-coach): the first-comic coach for the comic on screen. It reads the
// caps the studio already has (caps.firstComic, sent with every studio read: no request of its own), the stage facts the
// strip reads, the person's voice (useVoice: the same derivation the server makes) and the coach's seen tips and Skip
// from the account's Comic Studio preferences (services/comicVoicePrefs.ts: this browser's copy in try/catch, synced to
// the account settings row through cloudSync). No timer, no request: everything here follows what is already on screen.

import { useCallback, useMemo } from 'react';
import { firstComicOf, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StageFacts } from '../../../shared/comic/stage';
import type { Voice } from '../../../shared/comic/voice';
import { useAuth } from '../../../contexts/AuthContext';
import { setComicCoachPrefs, useComicVoicePrefs, type ComicCoachPrefs } from '../../../services/comicVoicePrefs';
import { coachView, withTipSeen, type CoachTipId, type CoachView } from './guideModel';

export interface Coach extends CoachView {
  /** caps.firstComic: the coach may show (the guide offers its switches only then). */
  firstComic: boolean;
  prefs: ComicCoachPrefs | undefined;
  /** Skip: no trail line and no tips until the guide turns the coach back on. */
  skip(): void;
  /** Got it, the close mark or Esc on a tip: it is seen on every device. */
  dismissTip(id: CoachTipId): void;
  /** The guide's "Show the coach again" (after Skip). */
  resume(): void;
  /** The guide's "Show the tips again": every tip comes back at its moment. */
  replayTips(): void;
}

export interface CoachSource {
  caps: StudioCaps | null | undefined;
  doc: ComicDoc | null;
  facts: StageFacts | null;
  voice: Voice;
  editorPageId?: string | null;
  readerOpen?: boolean;
}

export function useCoach(source: CoachSource): Coach {
  const { user } = useAuth();
  const userId = user?.id;
  const [prefs] = useComicVoicePrefs(userId);
  const coach = prefs.coach;
  const firstComic = firstComicOf(source.caps);
  const view = useMemo(
    () =>
      coachView({
        firstComic,
        prefs: coach,
        voice: source.voice,
        facts: source.facts,
        doc: source.doc,
        editorPageId: source.editorPageId,
        readerOpen: source.readerOpen
      }),
    [firstComic, coach, source.voice, source.facts, source.doc, source.editorPageId, source.readerOpen]
  );
  const skip = useCallback(() => setComicCoachPrefs(userId, { ...coach, off: true }), [coach, userId]);
  const dismissTip = useCallback((id: CoachTipId) => setComicCoachPrefs(userId, withTipSeen(coach, id)), [coach, userId]);
  const resume = useCallback(() => setComicCoachPrefs(userId, coach?.seen?.length ? { seen: coach.seen } : undefined), [coach, userId]);
  const replayTips = useCallback(() => setComicCoachPrefs(userId, undefined), [userId]);
  return { ...view, firstComic, prefs: coach, skip, dismissTip, resume, replayTips };
}
