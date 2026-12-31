// useCoach (docs/features/first-comic-coach.md; fn-coach): the first-comic coach for the comic on screen. It reads the
// caps the studio already has (caps.firstComic, sent with every studio read: no request of its own), the stage facts the
// strip reads, the person's voice (useVoice: the same derivation the server makes) and the coach's seen tips and Skip
// from the account's Comic Studio preferences (services/comicVoicePrefs.ts: this browser's copy in try/catch, synced to
// the account settings row through cloudSync). No timer, no request: everything here follows what is already on screen.
// Reading the comic or opening Share is that tip done, whether or not it was on screen then: nobody is told about a thing
// they have used.

import { useCallback, useEffect, useMemo } from 'react';
import { firstComicOf, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StageFacts } from '../../../shared/comic/stage';
import type { Voice } from '../../../shared/comic/voice';
import { useAuth } from '../../../contexts/AuthContext';
import { setComicCoachPrefs, useComicVoicePrefs, type ComicCoachPrefs } from '../../../services/comicVoicePrefs';
import { coachView, coachVoiceOf, tipInEditor, tipText, withTipSeen, type CoachTipId, type CoachView } from './guideModel';
import type { EditorCoachTip } from './editorTip';
import { OPEN_SHARE_EVENT } from '../share/openShare';

/** The header's Share button (share/ShareButton.tsx). */
export const SHARE_CONTROL = '[data-coach-anchor="share"]';

export interface Coach extends CoachView {
  /** The voice the coach's words follow (a young creator's are everyday words whatever voice they picked). */
  voice: Voice;
  /** The tip the coach row shows: every due tip but the page editor's own. */
  rowTip: CoachTipId | null;
  /** The page editor's tip, shown in the editor's hint slot at the editor's layer (it covers the studio). */
  editorTip: EditorCoachTip | null;
  /** caps.firstComic: the coach may show (the guide offers its switches only then). */
  firstComic: boolean;
  prefs: ComicCoachPrefs | undefined;
  /** Skip: no trail line and no tips until the guide turns the coach back on. */
  skip(): void;
  /** Got it or Esc on a tip: it is seen on every device. */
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
  /** CoachInput.chatShown: the chat is on screen, alone or beside the board. */
  chatShown?: boolean;
  /** The comic is being read now: the reader is open, or the board shows its Read tab. */
  reading?: boolean;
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
        chatShown: source.chatShown
      }),
    [firstComic, coach, source.voice, source.young, source.facts, source.doc, source.editorPageId, source.readerOpen, source.chatShown]
  );
  const voice = coachVoiceOf(source.voice, source.young);
  const skip = useCallback(() => setComicCoachPrefs(userId, { ...coach, off: true }), [coach, userId]);
  const dismissTip = useCallback((id: CoachTipId) => setComicCoachPrefs(userId, withTipSeen(coach, id)), [coach, userId]);
  // Once a page is drawn there is something to read; before that the Read tab only says so.
  const readDone = firstComic && !!source.reading && (source.facts?.drawn ?? 0) > 0 && !coach?.seen?.includes('first_read');
  useEffect(() => {
    if (readDone) dismissTip('first_read');
  }, [readDone, dismissTip]);
  const shareUnseen = firstComic && !coach?.seen?.includes('first_publish');
  useEffect(() => {
    if (!shareUnseen || typeof document === 'undefined') return;
    const used = () => dismissTip('first_publish');
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(SHARE_CONTROL)) used();
    };
    // The header's button opens its own sheet; everything else (the phone's menu, a card, the strip) asks by this event.
    document.addEventListener('click', onClick, true);
    window.addEventListener(OPEN_SHARE_EVENT, used);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener(OPEN_SHARE_EVENT, used);
    };
  }, [shareUnseen, dismissTip]);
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
