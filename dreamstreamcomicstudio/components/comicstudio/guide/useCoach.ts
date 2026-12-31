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
import { coachView, coachVoiceOf, tipInEditor, tipText, withTipSeen, type CoachTipId, type CoachView } from './guideModel';
import type { EditorCoachTip } from './editorTip';

export interface Coach extends CoachView {
  /** The voice the coach's words follow (a young creator's are everyday words whatever voice they picked). */
  voice: Voice;
  /** The tip the coach row shows (or points from): every due tip but the page editor's own. */
  rowTip: CoachTipId | null;
  /** The page editor's tip, shown in the editor's hint slot at the editor's layer (it covers the coach row). */
  editorTip: EditorCoachTip | null;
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
  /** A young creator (youngPersonIn): everyday words and no tips, whatever voice they picked. */
  young?: boolean;
  editorPageId?: string | null;
  readerOpen?: boolean;
  /** CoachInput.pagesHidden and CoachInput.phoneChat: what is on screen now. */
  pagesHidden?: boolean;
  phoneChat?: boolean;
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
        young: source.young,
        facts: source.facts,
        doc: source.doc,
        editorPageId: source.editorPageId,
        readerOpen: source.readerOpen,
        pagesHidden: source.pagesHidden,
        phoneChat: source.phoneChat
      }),
    [firstComic, coach, source.voice, source.young, source.facts, source.doc, source.editorPageId, source.readerOpen, source.pagesHidden, source.phoneChat]
  );
  const voice = coachVoiceOf(source.voice, source.young);
  const skip = useCallback(() => setComicCoachPrefs(userId, { ...coach, off: true }), [coach, userId]);
  const dismissTip = useCallback((id: CoachTipId) => setComicCoachPrefs(userId, withTipSeen(coach, id)), [coach, userId]);
  // Both of the guide's switches stamp the reset (resetAt), so another device's older Skip or seen tips never undo it
  // when it next signs in (comicVoicePrefs.ts mergeComicVoicePrefs).
  const resume = useCallback(() => setComicCoachPrefs(userId, { ...(coach?.seen?.length ? { seen: coach.seen } : {}), resetAt: Date.now() }), [coach, userId]);
  const replayTips = useCallback(() => setComicCoachPrefs(userId, { resetAt: Date.now() }), [userId]);
  const editorTipId = tipInEditor(view.tip) ? view.tip : null;
  const editorTip = useMemo<EditorCoachTip | null>(
    () => (editorTipId ? { id: editorTipId, text: tipText(editorTipId, voice), dismiss: () => dismissTip(editorTipId) } : null),
    [editorTipId, voice, dismissTip]
  );
  return { ...view, voice, rowTip: editorTipId ? null : view.tip, editorTip, firstComic, prefs: coach, skip, dismissTip, resume, replayTips };
}
