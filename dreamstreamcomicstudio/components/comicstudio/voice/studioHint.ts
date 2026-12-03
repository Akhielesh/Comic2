// The per-message hint (shared/comic/events.ts StudioHint; docs/features/simple-creation.md § The hint): what the
// sender's screen is like when a message or an action goes. Pure helpers here; the shell (ComicStudio.tsx) builds the
// source from its own layout and hands it to useStudio, which adds the hint to every message and action it streams.
// Nothing here is stored, logged or sent anywhere else.

import type { HintInput, HintViewing, StudioHint } from '../../../shared/comic/events';
import type { Surface, VoiceChoice } from '../../../shared/comic/voice';
import type { FormFactor } from '../mobile/formFactor';

/** Builds the hint at send time. `input`: 'voice' when the words came from dictation. */
export type StudioHintSource = (input?: 'voice') => StudioHint | undefined;

/**
 * The screen class the Director's lengths follow: a compact window (or a phone held sideways) is a phone; a medium
 * window, or a large one driven by touch alone, is a tablet; a large window with a fine pointer is a desktop.
 */
export const surfaceOf = (ff: Pick<FormFactor, 'widthClass' | 'heightClass' | 'coarse' | 'anyFine'>): Surface => {
  if (ff.widthClass === 'compact' || (ff.heightClass === 'compact' && ff.coarse)) return 'phone';
  if (ff.widthClass === 'medium' || (ff.coarse && !ff.anyFine)) return 'tablet';
  return 'desktop';
};

/** How the words came in: spoken, else the primary pointer (a pen when the last press was a pen). */
export const hintInputOf = (ff: Pick<FormFactor, 'coarse'>, opts: { said?: boolean; lastPointer?: string | null } = {}): HintInput => {
  if (opts.said) return 'voice';
  if (opts.lastPointer === 'pen') return 'pen';
  if (opts.lastPointer === 'touch') return 'touch';
  if (opts.lastPointer === 'mouse') return 'mouse';
  return ff.coarse ? 'touch' : 'mouse';
};

/** What is on screen: the reader, the page the person is on in the board, the board, or only the conversation. */
export const viewingOf = (v: { readerOpen?: boolean; boardShown?: boolean; pageId?: string | null }): HintViewing => {
  if (v.readerOpen) return 'reader';
  if (!v.boardShown) return 'chat';
  return v.pageId && /^[A-Za-z0-9_-]{1,64}$/.test(v.pageId) ? `page:${v.pageId}` : 'board';
};

/** The hint as it is sent. */
export const buildStudioHint = (o: {
  ff: Pick<FormFactor, 'widthClass' | 'heightClass' | 'coarse' | 'anyFine'>;
  viewing: HintViewing;
  voice?: VoiceChoice;
  said?: boolean;
  lastPointer?: string | null;
}): StudioHint => ({
  surface: surfaceOf(o.ff),
  input: hintInputOf(o.ff, { said: o.said, lastPointer: o.lastPointer }),
  viewing: o.viewing,
  ...(o.voice ? { voice: o.voice } : {})
});

// The last pointer type pressed anywhere on the page (one passive listener for the page's life): a stylus on a tablet
// reads 'pen', a finger 'touch'. Read only when a hint is built; nothing is sent on its own.
let lastPointer: string | null = null;
let listening = false;
export const lastPointerType = (): string | null => {
  if (!listening && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    listening = true;
    window.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (typeof e.pointerType === 'string' && e.pointerType) lastPointer = e.pointerType;
      },
      { passive: true, capture: true }
    );
  }
  return lastPointer;
};
