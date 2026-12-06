// Typing help in a box (docs/features/voice-dictation.md § Typing help): after a 900 ms pause, the finished words
// before the caret are fixed in place, on the device, with an exact Undo.
//
// - One local idle timer, cleared on every input, on composition and on unmount. Nothing calls /api; the only network
//   is the word list, fetched once (lexicon.ts) the first time the box gets focus.
// - Only words typed in this box are fixed. Every change to the box is read as one edit (what went, what came), and
//   text that came any other way is kept as it came wherever it moves to: a paste, a drop, the system's own replacement
//   (its autocorrect or a suggestion picked), the box's own undo and redo, and whatever the app put in (a dictation, a
//   prefill, a restored draft, the text already there when typing help starts). None of those sets the timer.
// - IME composition (compositionstart … compositionend, isComposing, keyCode 229) is never fixed and sets no timer; the
//   words it made are finished (and can be fixed) once it ends.
// - Fixes go in with `setRangeText(…, 'preserve')` (the caret stays where it was) and one bubbling `input` event, so a
//   React-controlled box takes the new value through its own onChange.
// - Each fix is followed to wherever the edits around it move it. An edit into a fixed word makes it the person's own
//   word: no longer followed, no longer counted, never changed back. Undo puts back the exact text and caret from before
//   the fixes when nothing was typed since, else changes each fixed word still in place back. "Change back" reverts one
//   word and keeps it from being fixed again in this box. Ctrl/Cmd+Z right after a fix (nothing typed since) is Undo.
// - `peekFixed()` reads how many fixes are still in place (hint.fixed on a send); `takeFixed()` reads it and starts
//   again; `giveBack(n)` puts back the count of a send that was refused (its words came back into the box).

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { announce } from '../../ds/announce';
import { lexiconNow, loadLexicon } from './lexicon';
import { suggestFixes } from './typingHelp';

/** The pause after which finished words are fixed. */
export const TYPING_IDLE_MS = 900;
/** Past this many characters typed since the last fix, the row steps aside (the count still goes with the send). */
const ROW_DRIFT = 60;

export interface TypingChange {
  /** The change's own id for as long as it lives (the list's key; Change back names it). */
  id: number;
  from: string;
  to: string;
  /** Where `to` stood when the row last changed (the hook follows where it stands now). */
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
  /** Changes one word back, by its change id. */
  revert(id: number): void;
  /** How many fixes are still in place since the last take; then starts again and hides the row. */
  takeFixed(): number;
  /** The same count, without resetting it. */
  peekFixed(): number;
  /** Puts back the count a refused send took (its words came back into the box). */
  giveBack(n: number): void;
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
  /** The box's current value, when it is controlled: an empty box hides the row, and text the app puts in is kept. */
  value?: string;
  /** Tests and the QA scene: the pause and the list loader. */
  idleMs?: number;
  load?: () => Promise<unknown>;
}

const NONE: ReadonlySet<string> = new Set();
/** Input that is not typing (InputEvent.inputType): kept as it came, and never sets the timer. */
const NOT_TYPING = /^(?:insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText|history)/;
/** A letter, a digit or an apostrophe right beside a fixed word: it is no longer that word on its own. */
const JOINS = /[\p{L}\p{M}\p{N}'’]/u;

const fixedWords = (n: number): string => (n === 1 ? 'Fixed 1 word' : `Fixed ${n} words`);
const wordKey = (w: string): string => w.toLowerCase().replace(/’/g, "'");

/** One edit to the box: at `p`, `removed` characters went and `added` came. */
interface Edit {
  p: number;
  removed: number;
  added: number;
}
type Span = [number, number];

/**
 * The one edit that turns `a` into `b` (the longest common start and end stay). With the caret after it known, the
 * edit ends there: a letter typed beside the same letter is read where it was typed.
 */
export const editOf = (a: string, b: string, caret?: number): Edit | null => {
  if (a === b) return null;
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p += 1;
  if (caret !== undefined) p = Math.max(0, Math.min(p, caret - Math.max(0, b.length - a.length)));
  let s = 0;
  while (s < max - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s += 1;
  return { p, removed: a.length - p - s, added: b.length - p - s };
};

/** Kept stretches after an edit: they move with it, and the edited stretch itself leaves them (read on its own). */
export const spansAfter = (spans: readonly Span[], e: Edit): Span[] => {
  const end = e.p + e.removed;
  const d = e.added - e.removed;
  const out: Span[] = [];
  for (const [a, b] of spans) {
    if (a < e.p) out.push([a, Math.min(b, e.p)]);
    if (b > end) out.push([Math.max(a, end) + d, b + d]);
  }
  return out;
};

/** One more kept stretch, merged with any it touches. */
const withSpan = (spans: readonly Span[], add: Span): Span[] => {
  const out: Span[] = [];
  for (const s of [...spans, add].sort((x, y) => x[0] - y[0])) {
    const top = out[out.length - 1];
    if (top && s[0] <= top[1]) top[1] = Math.max(top[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
};

/** Where a fixed word stands after an edit, or null when the edit went into it. */
const atAfter = (at: number, len: number, e: Edit): number | null => {
  if (e.p + e.removed <= at) return at + e.added - e.removed;
  if (e.p >= at + len) return at;
  return null;
};

/** The fixed word is still there, on its own. */
const inPlace = (text: string, c: TypingChange): boolean =>
  text.startsWith(c.to, c.at) && !JOINS.test(text[c.at - 1] ?? '') && !JOINS.test(text[c.at + c.to.length] ?? '');

/** Replaces [start, end) in the box keeping the caret (tell React with one bubbling input event after). */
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
  /** Words changed back: never fixed again in this box. */
  const kept = useRef<Set<string>>(new Set());
  /** The box as last read (null: never read). */
  const last = useRef<string | null>(null);
  /** Stretches that came some other way than typing here: never fixed. */
  const spans = useRef<Span[]>([]);
  /** Every fix since the last take, where it stands now. */
  const tracked = useRef<TypingChange[]>([]);
  /** A refused send's count, given back. */
  const carried = useRef(0);
  const nextId = useRef(1);
  const nextChange = useRef(1);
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

  /** The row without the changes no longer followed (a word the person typed into). */
  const publish = useCallback(() => {
    const b = batchRef.current;
    if (!b) return;
    const ids = new Set(tracked.current.map((c) => c.id));
    const changes = b.changes.filter((c) => ids.has(c.id));
    if (changes.length !== b.changes.length) show(changes.length ? { ...b, changes } : null);
  }, [show]);

  /** Moves the kept stretches and the fixes with one edit (a fix it went into is no longer followed). */
  const move = useCallback((e: Edit) => {
    spans.current = spansAfter(spans.current, e);
    const next: TypingChange[] = [];
    for (const c of tracked.current) {
      const at = atAfter(c.at, c.to.length, e);
      if (at !== null) next.push(at === c.at ? c : { ...c, at });
    }
    tracked.current = next;
  }, []);

  /** Reads the box: what changed since the last read is one edit, typed here or kept as it came. */
  const follow = useCallback(
    (text: string, typed: boolean, caret?: number) => {
      const prev = last.current;
      last.current = text;
      if (prev === null) {
        // The first read: whatever is already in the box was not typed here.
        spans.current = text ? [[0, text.length]] : [];
        tracked.current = [];
        return;
      }
      const e = editOf(prev, text, caret);
      if (!e) return;
      move(e);
      // A letter typed onto either end of a fixed word ("dragons") makes it the person's word too.
      tracked.current = tracked.current.filter((c) => inPlace(text, c));
      if (!typed && e.added) spans.current = withSpan(spans.current, [e.p, e.p + e.added]);
      publish();
    },
    [move, publish]
  );

  /** Our own edit (a fix put in, a word changed back): followed like any other, never kept. */
  const edit = useCallback(
    (el: HTMLTextAreaElement | HTMLInputElement, start: number, end: number, text: string) => {
      replaceIn(el, start, end, text);
      move({ p: start, removed: end - start, added: text.length });
      last.current = el.value;
    },
    [move]
  );

  /** An emptied box: no row, no count, nothing kept or followed. */
  const reset = useCallback(() => {
    stopTimer();
    last.current = '';
    spans.current = [];
    tracked.current = [];
    carried.current = 0;
    fresh.current = false;
    if (batchRef.current) show(null);
  }, [show, stopTimer]);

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
    // Anything that reached the box without an input event (the app set it) is kept as it came.
    follow(el.value, false);
    const text = el.value;
    const protect = new Set([...(o.protect ?? NONE), ...kept.current]);
    const fixes = suggestFixes(text, start, { lexicon, protect, lang: o.lang || 'en', keep: spans.current });
    if (!fixes.length) return;
    // Last to first: each fix stands where the ones before it leave it, and everything followed moves with them.
    for (const f of [...fixes].reverse()) edit(el, f.start, f.end, f.to);
    let shift = 0;
    const added: TypingChange[] = fixes.map((f) => {
      const at = f.start + shift;
      shift += f.to.length - (f.end - f.start);
      return { id: nextChange.current++, from: f.from, to: f.to, at };
    });
    tracked.current = [...tracked.current, ...added].sort((a, b) => a.at - b.at);
    tell(el);
    const prev = batchRef.current;
    const shown = new Set([...(prev?.changes ?? []).map((c) => c.id), ...added.map((c) => c.id)]);
    const changes = tracked.current.filter((c) => shown.has(c.id));
    fresh.current = true;
    const id = nextId.current++;
    show({ id, changes, before: { text, start, end }, after: el.value, single: !prev });
    // One polite line per pause ("Fixed 3 words"): the row's own count, said once.
    announce(fixedWords(changes.length));
  }, [edit, follow, show, tell]);

  const onInput = useCallback(
    (e: Event) => {
      if (applying.current) return;
      stopTimer();
      fresh.current = false;
      const el = bound.current;
      const o = live.current;
      if (!el || !o.enabled) return;
      if (!el.value) {
        reset();
        return;
      }
      const ie = e as InputEvent;
      // Typing only: a paste or a drop (a script brought in whole), the system's own replacement (its autocorrect or a
      // suggestion picked) and the box's own undo or redo are kept as they came, and set no timer.
      const typed = !NOT_TYPING.test(ie.inputType ?? '');
      follow(el.value, typed, el.selectionEnd ?? undefined);
      const b = batchRef.current;
      if (b && Math.abs(el.value.length - b.after.length) > ROW_DRIFT) show(null);
      if (composing.current || ie.isComposing || !typed) return;
      timer.current = setTimeout(fixNow, o.idleMs ?? TYPING_IDLE_MS);
    },
    [fixNow, follow, reset, show, stopTimer]
  );

  const undo = useCallback(() => {
    const el = bound.current;
    const b = batchRef.current;
    if (!el || !b) return;
    stopTimer();
    follow(el.value, false);
    // Nothing typed since: the exact text and caret from before (every change is in place, so changing each back is it).
    const exact = b.single && el.value === b.after;
    const ids = new Set(b.changes.map((c) => c.id));
    for (const c of b.changes) kept.current.add(wordKey(c.from));
    let changed = false;
    for (const c of tracked.current.filter((x) => ids.has(x.id)).sort((x, y) => y.at - x.at)) {
      if (!inPlace(el.value, c)) continue;
      edit(el, c.at, c.at + c.to.length, c.from);
      changed = true;
    }
    // Changed back or not in place any more: none of the row's changes is counted now.
    tracked.current = tracked.current.filter((x) => !ids.has(x.id));
    if (exact) el.setSelectionRange(b.before.start, b.before.end);
    if (changed) tell(el);
    fresh.current = false;
    show(null);
    el.focus({ preventScroll: true });
  }, [edit, follow, show, stopTimer, tell]);

  const revert = useCallback(
    (changeId: number) => {
      const el = bound.current;
      const b = batchRef.current;
      if (!el || !b || !b.changes.some((c) => c.id === changeId)) return;
      stopTimer();
      follow(el.value, false);
      const c = tracked.current.find((x) => x.id === changeId);
      const shownAs = b.changes.find((x) => x.id === changeId) as TypingChange;
      kept.current.add(wordKey(shownAs.from));
      if (c && inPlace(el.value, c)) {
        edit(el, c.at, c.at + c.to.length, c.from);
        tell(el);
      }
      tracked.current = tracked.current.filter((x) => x.id !== changeId);
      const ids = new Set(tracked.current.map((x) => x.id));
      const changes = b.changes.filter((x) => ids.has(x.id));
      fresh.current = false;
      show(changes.length ? { ...b, changes, after: el.value, single: false } : null);
      // The last one changed back: the row goes, and the focus goes back to the box (never lost to the page).
      if (!changes.length) el.focus({ preventScroll: true });
    },
    [edit, follow, show, stopTimer, tell]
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
    // What the box holds now and was not typed here while bound (a restored draft, words typed with help off) is kept.
    follow(el.value, false);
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

  // Turned off (or paused while a start is on its way): no row and no timer. The count stays: those fixes are still in
  // the words a send carries.
  useEffect(() => {
    if (enabled) return;
    stopTimer();
    show(null);
  }, [enabled, show, stopTimer]);

  // A controlled box: emptied (a send, a clear), the row and the count go with it; anything the app put in (a dictation,
  // a prefill, words given back after a refused send) is kept as it came. Typing here was read already, so it is no
  // change by now.
  useEffect(() => {
    if (value === undefined) return;
    if (value === '') reset();
    else if (last.current !== null) follow(value, false);
  }, [value, follow, reset]);

  const count = useCallback((): number => {
    const el = bound.current;
    if (el) follow(el.value, false);
    const text = last.current ?? '';
    return tracked.current.filter((c) => inPlace(text, c)).length + carried.current;
  }, [follow]);

  const takeFixed = useCallback(() => {
    const n = count();
    tracked.current = [];
    carried.current = 0;
    stopTimer();
    fresh.current = false;
    show(null);
    return n;
  }, [count, show, stopTimer]);
  const peekFixed = useCallback(() => count(), [count]);
  const giveBack = useCallback((n: number) => {
    if (n > 0) carried.current += n;
  }, []);
  const clear = useCallback(() => {
    tracked.current = [];
    carried.current = 0;
    fresh.current = false;
    show(null);
  }, [show]);

  return { batch, undo, revert, takeFixed, peekFixed, giveBack, clear };
}
