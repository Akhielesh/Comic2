// Typing help in a box (docs/features/voice-dictation.md § Typing help): after a 900 ms pause, the finished words
// before the caret are fixed in place, on the device, with an exact Undo.
//
// - One local idle timer, cleared on every input, on composition and on unmount. Nothing calls /api; the only network
//   is the word list, fetched once (lexicon.ts) the first time the box gets focus.
// - IME composition (compositionstart … compositionend, isComposing, keyCode 229) is never fixed and sets no timer; nor
//   is a paste, a drop, the system's own replacement text or the box's own undo and redo (typing only).
// - Fixes go in with `setRangeText(…, 'preserve')` (the caret stays where it was) and one bubbling `input` event, so a
//   React-controlled box takes the new value through its own onChange.
// - Undo puts back the exact text and caret of the moment before the fixes (or, after more typing, changes each word
//   still in place back). "Change back" on one word reverts that word and keeps it from being fixed again in this box.
//   Ctrl/Cmd+Z right after a fix (nothing typed since) is Undo.
// - `takeFixed()` reads how many fixes are still in place since the last read (hint.fixed on a send) and starts again.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { announce } from '../../ds/announce';
import { lexiconNow, loadLexicon } from './lexicon';
import { suggestFixes } from './typingHelp';

/** The pause after which finished words are fixed. */
export const TYPING_IDLE_MS = 900;
/** Past this many characters typed since the last fix, the row steps aside (the count still goes with the send). */
const ROW_DRIFT = 60;

export interface TypingChange {
  from: string;
  to: string;
  /** Where `to` was put (it may have moved since; revert looks for it nearby). */
  at: number;
}

export interface TypingBatch {
  /** Grows with every pause that fixed something (a new announcement each time). */
  id: number;
  changes: TypingChange[];
  /** The box right before the latest fixes: Undo's exact text and caret. */
  before: { text: string; start: number; end: number };
  /** The box right after the latest fixes. */
  after: string;
  /** Every change came from one pause (Undo can put back the exact text from before it). */
  single: boolean;
}

export interface TypingHelp {
  /** What the row shows (null: no row). */
  batch: TypingBatch | null;
  undo(): void;
  revert(index: number): void;
  /** How many fixes are still in place since the last take; then starts again and hides the row. */
  takeFixed(): number;
  /** The same count, without resetting it. */
  peekFixed(): number;
  /** Hides the row and forgets the count (the box was cleared or sent another way). */
  clear(): void;
}

export interface TypingHelpOptions {
  ref: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  /** "Fix my typing" (on unless the person turned it off). */
  enabled: boolean;
  /** Lower-cased words never fixed: the comic's cast and places. */
  protect?: ReadonlySet<string>;
  /** The comic's language; anything but English makes no fixes. */
  lang?: string;
  /** The box's current value, when it is controlled: an empty box hides the row. */
  value?: string;
  /** Tests and the QA scene: the pause and the list loader. */
  idleMs?: number;
  load?: () => Promise<unknown>;
}

const NONE: ReadonlySet<string> = new Set();
/** Input that is not typing (InputEvent.inputType): never sets the timer. */
const NOT_TYPING = /^(?:insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText|history)/;

const fixedWords = (n: number): string => (n === 1 ? 'Fixed 1 word' : `Fixed ${n} words`);

/** Where `word` stands as a whole word nearest to `near` (or -1). */
const findNear = (text: string, word: string, near: number): number => {
  let best = -1;
  let at = text.indexOf(word);
  while (at >= 0) {
    const before = text[at - 1];
    const after = text[at + word.length];
    const whole = (!before || !/[\p{L}'’]/u.test(before)) && (!after || !/[\p{L}]/u.test(after));
    if (whole && (best < 0 || Math.abs(at - near) < Math.abs(best - near))) best = at;
    at = text.indexOf(word, at + 1);
  }
  return best;
};

/** Replaces [start, end) in the box keeping the caret, and tells React (one bubbling input event). */
const replaceIn = (el: HTMLTextAreaElement | HTMLInputElement, start: number, end: number, text: string): void => {
  if (typeof el.setRangeText === 'function') el.setRangeText(text, start, end, 'preserve');
  else {
    const caret = el.selectionStart ?? el.value.length;
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    const moved = caret >= end ? caret + text.length - (end - start) : caret;
    el.setSelectionRange(moved, moved);
  }
};

export function useTypingHelp(opts: TypingHelpOptions): TypingHelp {
  const { ref, enabled, value } = opts;
  const [batch, setBatch] = useState<TypingBatch | null>(null);
  const batchRef = useRef<TypingBatch | null>(null);
  const live = useRef(opts);
  live.current = opts;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const applying = useRef(false);
  /** Nothing typed since the latest fix (Ctrl/Cmd+Z undoes only then). */
  const fresh = useRef(false);
  const kept = useRef<Set<string>>(new Set());
  const count = useRef(0);
  const nextId = useRef(1);
  const bound = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const unbind = useRef<(() => void) | null>(null);

  const show = useCallback((next: TypingBatch | null) => {
    batchRef.current = next;
    setBatch(next);
  }, []);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const tell = useCallback((el: HTMLTextAreaElement | HTMLInputElement) => {
    applying.current = true;
    try {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      applying.current = false;
    }
  }, []);

  const fixNow = useCallback(() => {
    timer.current = null;
    const el = bound.current;
    const o = live.current;
    if (!el || !o.enabled || composing.current) return;
    const lexicon = lexiconNow();
    if (!lexicon) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    if (start !== end) return;
    const text = el.value;
    const protect = new Set([...(o.protect ?? NONE), ...kept.current]);
    const fixes = suggestFixes(text, start, { lexicon, protect, lang: o.lang || 'en' });
    if (!fixes.length) return;
    for (const f of [...fixes].reverse()) replaceIn(el, f.start, f.end, f.to);
    tell(el);
    // Where each fix now stands, and where the earlier changes moved to.
    let shift = 0;
    const added: TypingChange[] = fixes.map((f) => {
      const at = f.start + shift;
      shift += f.to.length - (f.end - f.start);
      return { from: f.from, to: f.to, at };
    });
    const moved = (at: number) => at + fixes.filter((f) => f.end <= at).reduce((s, f) => s + f.to.length - (f.end - f.start), 0);
    const prev = batchRef.current;
    const changes = [...(prev?.changes ?? []).map((c) => ({ ...c, at: moved(c.at) })), ...added].sort((a, b) => a.at - b.at);
    count.current += fixes.length;
    fresh.current = true;
    const id = nextId.current++;
    show({ id, changes, before: { text, start, end }, after: el.value, single: !prev });
    // One polite line per pause ("Fixed 3 words"): the row's own count, said once.
    announce(fixedWords(changes.length));
  }, [show, tell]);

  const onInput = useCallback(
    (e: Event) => {
      if (applying.current) return;
      stopTimer();
      fresh.current = false;
      const el = bound.current;
      const o = live.current;
      if (!el || !o.enabled) return;
      if (!el.value) {
        show(null);
        count.current = 0;
        return;
      }
      const b = batchRef.current;
      if (b && Math.abs(el.value.length - b.after.length) > ROW_DRIFT) show(null);
      if (composing.current || (e as InputEvent).isComposing) return;
      // Typing only: a paste or a drop (a script brought in whole), the system's own replacement (its autocorrect or a
      // suggestion picked) and the box's own undo or redo are left as they came.
      if (NOT_TYPING.test((e as InputEvent).inputType ?? '')) return;
      timer.current = setTimeout(fixNow, o.idleMs ?? TYPING_IDLE_MS);
    },
    [fixNow, show, stopTimer]
  );

  const undo = useCallback(() => {
    const el = bound.current;
    const b = batchRef.current;
    if (!el || !b) return;
    stopTimer();
    if (b.single && el.value === b.after) {
      // Nothing typed since: the exact text and caret from before.
      replaceIn(el, 0, el.value.length, b.before.text);
      el.setSelectionRange(b.before.start, b.before.end);
    } else {
      for (const c of [...b.changes].sort((x, y) => y.at - x.at)) {
        const at = el.value.slice(c.at, c.at + c.to.length) === c.to ? c.at : findNear(el.value, c.to, c.at);
        if (at >= 0) replaceIn(el, at, at + c.to.length, c.from);
      }
    }
    for (const c of b.changes) kept.current.add(c.from.toLowerCase().replace(/’/g, "'"));
    tell(el);
    count.current = Math.max(0, count.current - b.changes.length);
    fresh.current = false;
    show(null);
    el.focus({ preventScroll: true });
  }, [show, stopTimer, tell]);

  const revert = useCallback(
    (index: number) => {
      const el = bound.current;
      const b = batchRef.current;
      const c = b?.changes[index];
      if (!el || !b || !c) return;
      stopTimer();
      const at = el.value.slice(c.at, c.at + c.to.length) === c.to ? c.at : findNear(el.value, c.to, c.at);
      kept.current.add(c.from.toLowerCase().replace(/’/g, "'"));
      const delta = c.from.length - c.to.length;
      if (at >= 0) {
        replaceIn(el, at, at + c.to.length, c.from);
        tell(el);
        count.current = Math.max(0, count.current - 1);
      }
      const changes = b.changes.filter((_, i) => i !== index).map((x) => (at >= 0 && x.at > at ? { ...x, at: x.at + delta } : x));
      fresh.current = false;
      show(changes.length ? { ...b, changes, after: el.value, single: false } : null);
    },
    [show, stopTimer, tell]
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) {
        stopTimer();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && fresh.current && batchRef.current) {
        e.preventDefault();
        undo();
      }
    },
    [stopTimer, undo]
  );

  // Bind to the box (re-bound if the element changes); unbound on unmount, with the timer.
  useEffect(() => {
    const el = enabled ? ref.current : null;
    if (el === bound.current) return;
    unbind.current?.();
    unbind.current = null;
    bound.current = el;
    stopTimer();
    if (!el) return;
    const load = () => void (live.current.load ?? loadLexicon)();
    const onFocus = () => load();
    const onStart = () => {
      composing.current = true;
      stopTimer();
    };
    const onEnd = () => {
      composing.current = false;
    };
    el.addEventListener('focus', onFocus);
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', onKeyDown as EventListener);
    el.addEventListener('compositionstart', onStart);
    el.addEventListener('compositionend', onEnd);
    // Already focused when bound (an autofocused box): that is its first focus.
    if (typeof document !== 'undefined' && document.activeElement === el) load();
    unbind.current = () => {
      el.removeEventListener('focus', onFocus);
      el.removeEventListener('input', onInput);
      el.removeEventListener('keydown', onKeyDown as EventListener);
      el.removeEventListener('compositionstart', onStart);
      el.removeEventListener('compositionend', onEnd);
    };
  });

  useEffect(
    () => () => {
      unbind.current?.();
      unbind.current = null;
      bound.current = null;
      stopTimer();
    },
    [stopTimer]
  );

  // Turned off: no row, no count.
  useEffect(() => {
    if (enabled) return;
    stopTimer();
    show(null);
    count.current = 0;
  }, [enabled, show, stopTimer]);

  // A controlled box emptied (a send, a clear): the row goes with it.
  useEffect(() => {
    if (value !== '') return;
    stopTimer();
    if (batchRef.current) show(null);
    count.current = 0;
  }, [value, show, stopTimer]);

  const takeFixed = useCallback(() => {
    const n = count.current;
    count.current = 0;
    stopTimer();
    fresh.current = false;
    show(null);
    return n;
  }, [show, stopTimer]);
  const peekFixed = useCallback(() => count.current, []);
  const clear = useCallback(() => {
    count.current = 0;
    fresh.current = false;
    show(null);
  }, [show]);

  return { batch, undo, revert, takeFixed, peekFixed, clear };
}
