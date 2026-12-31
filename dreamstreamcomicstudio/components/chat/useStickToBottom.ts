// Following the answer: the thread stays on the newest words while the person has not scrolled away.
//
// Following used to be decided after each render, from how far the bottom was by then: one large chunk (a card, a
// table, a picture) put the bottom out of range and the thread stopped following for the rest of the answer. Here the
// decision changes only when the person scrolls: up lets go, back to the end takes hold again. Growth never changes it,
// but for one kind: a card that opens right after the person pressed it. They want to read it from where it begins, and
// following would show them its last lines. A press that asks the chat something is over with the question: its card may
// say so in a line of its own, and the answer is still followed. Closed again, the card leaves the thread at its end: then
// it takes hold again.
//
// An answer longer than the pane is followed only until its own beginning reaches the top. There the thread stands
// still, so a long answer or a trip is read from its first line and nobody scrolls back up to find it; the round
// button says that more is being written below. Pressing it, or scrolling down to the end, follows the last words.
//
// Each chat's place is kept for this tab: a scrollTop, or 'bottom' (follow the newest message). Not
// components/ds/useScrollRestore: that hook remembers a number and waits for a list to grow into it, and "the newest
// message" is not a number (the thread grows while the person is away). The two share the rules that matter: restore
// in a layout effect before anything listens, save only from real scroll events, at most once a frame, flush on close.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../ds/useReducedMotion';

export const CHAT_SCROLL_KEY = 'ds.chat.scroll.v1';
type SavedScroll = number | 'bottom';

const readScrollStore = (): Record<string, SavedScroll> => {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(CHAT_SCROLL_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, SavedScroll>) : {};
  } catch {
    return {};
  }
};
const readSavedScroll = (id: string): SavedScroll | undefined => {
  const v = readScrollStore()[id];
  return v === 'bottom' || (typeof v === 'number' && Number.isFinite(v) && v >= 0) ? v : undefined;
};
const writeSavedScroll = (id: string, v: SavedScroll) => {
  try {
    const store = readScrollStore();
    store[id] = v;
    window.sessionStorage.setItem(CHAT_SCROLL_KEY, JSON.stringify(store));
  } catch {
    /* private mode: the place just isn't remembered */
  }
};

/** The room kept above the beginning of an answer that stands at the top, and the most its question may take there. */
const START_GAP_PX = 16;
const QUESTION_SHARE = 0.3;

/** Scrolling down to within this many pixels of the end takes hold again. */
export const PIN_RANGE_PX = 24;

/** A card that opens does so within this time of the press; one that grows later does it by itself. */
export const PRESS_OPENS_MS = 1_000;

export interface StickToBottom {
  scrollerRef: RefObject<HTMLDivElement>;
  contentRef: RefObject<HTMLDivElement>;
  /** Following the newest message. */
  atBottom: boolean;
  /** Something new arrived while the person was reading further up. */
  missed: boolean;
  /** Take hold of the newest message at once (a send, a retry, an edit). `turnId`: the answer that is written again. */
  pin: (turnId?: string) => void;
  /** Go to the newest message: the one smooth scroll, instant under reduced motion. */
  jump: () => void;
}

/**
 * `news` names the newest thing in the thread (it changes when a message is added or an answer lands): when it changes
 * while the person reads further up, `missed` says so until they come back down. `writing` is the answer being written.
 */
export const useStickToBottom = (chatId: string, news: string, writing: string | null = null): StickToBottom => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  // The answer whose beginning is kept in view: set when it starts, dropped as soon as the person moves by themselves.
  const startOf = useRef<string | null>(null);
  // Where the scroller was last known to be, so a scroll event can tell the person moving up from content growing.
  const lastTop = useRef(0);
  // The card pressed a moment ago, as it was then, and where the thread stood.
  const pressed = useRef<{ card: Element; height: number; top: number; at: number } | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [missed, setMissed] = useState(false);

  const hold = useCallback((on: boolean) => {
    pinned.current = on;
    // Browsers move a scroller by themselves to keep its text still when something above changes height (scroll
    // anchoring). Right for someone reading further up; while following, the activity line closing as an answer ends
    // would move the thread up, just as a person does, and following would let go.
    if (scrollerRef.current) scrollerRef.current.style.setProperty('overflow-anchor', on ? 'none' : 'auto');
    setAtBottom(on);
    if (on) setMissed(false);
  }, []);

  /**
   * The scrollTop that puts the beginning of that answer at the top. What stands between it and its question (the
   * numbers to call when somebody is in danger) stays in view with it, and the question too when it is short.
   */
  const startTop = useCallback((): number | null => {
    const el = scrollerRef.current;
    const id = startOf.current?.replace(/["\\]/g, '\\$&');
    const answer = id && contentRef.current?.querySelector(`[data-turn-id="${id}"]`);
    if (!el || !answer) return null;
    const topOf = (node: Element) => node.getBoundingClientRect().top;
    let from = topOf(answer);
    let before = answer.previousElementSibling;
    for (; before && !before.hasAttribute('data-turn-id'); before = before.previousElementSibling) from = topOf(before);
    if (before && from - topOf(before) <= el.clientHeight * QUESTION_SHARE) from = topOf(before);
    return Math.max(0, el.scrollTop + from - topOf(el) - START_GAP_PX);
  }, []);

  const kept = useRef<{ chatId: string; at: SavedScroll } | null>(null);
  /** The place of the last scroll event, until the next frame writes it. */
  const pending = useRef<SavedScroll | null>(null);
  const save = useCallback((at: SavedScroll) => {
    pending.current = null;
    if (kept.current?.chatId === chatId && kept.current.at === at) return;
    kept.current = { chatId, at };
    writeSavedScroll(chatId, at);
  }, [chatId]);

  /** To the newest words, but never past the beginning of the answer being written. */
  const toEnd = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const start = startTop();
    const end = el.scrollHeight - el.clientHeight;
    el.scrollTop = start === null ? el.scrollHeight : Math.min(start, end);
    lastTop.current = el.scrollTop;
    const stands = start !== null && end - start > PIN_RANGE_PX;
    setAtBottom(!stands);
    // The answer grows on below without a scroll event: this is the place to come back to, not the end.
    if (stands) save(el.scrollTop);
  }, [startTop, save]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const saved = readSavedScroll(chatId);
    startOf.current = null;
    el.scrollTop = typeof saved === 'number' ? saved : el.scrollHeight;
    lastTop.current = el.scrollTop;
    hold(typeof saved !== 'number' || el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_RANGE_PX);
    setMissed(false);
  }, [chatId, hold]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let frame: number | null = null;
    const flush = () => {
      frame = null;
      if (pending.current !== null) save(pending.current);
    };
    const onScroll = () => {
      const top = el.scrollTop;
      const left = el.scrollHeight - top - el.clientHeight;
      const up = top < lastTop.current;
      const moved = Math.abs(top - lastTop.current) > 1;
      lastTop.current = top;
      // Moving up lets go at once, however little (a slow wheel must not be pulled back). Content that got shorter
      // also moves the scroller up, but leaves it at the end.
      if (up && left > 1) {
        startOf.current = null;
        hold(false);
      } else if (startOf.current === null || !pinned.current) {
        if (left <= PIN_RANGE_PX) hold(true);
      } else if (moved && !up) {
        // Down from the beginning of the answer: reading on, or all the way to follow the last words.
        startOf.current = null;
        hold(left <= PIN_RANGE_PX);
      }
      // The place is taken at the event: at cleanup the scroller may already hold the next chat's.
      pending.current = pinned.current && left <= PIN_RANGE_PX ? 'bottom' : top;
      if (typeof window.requestAnimationFrame !== 'function') flush();
      else if (frame === null) frame = window.requestAnimationFrame(flush);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // The thread grew (words, a card, a picture that loaded) or its pane changed height (a longer draft, the phone
    // keyboard). It runs after layout and before paint, so the newest line never shows out of place.
    const onPress = (e: Event) => {
      const card = e.target instanceof Element ? e.target.closest('[data-widget-frame]') : null;
      pressed.current = card ? { card, height: card.getBoundingClientRect().height, top: el.scrollTop, at: Date.now() } : null;
    };
    // While an answer is written the question only waits in the message box, and nobody calls `pin`.
    const onAsked = () => { pressed.current = null; };
    window.addEventListener('dreamstream:send', onAsked);
    /** The card just pressed grew, and the thread no longer ends where it stood then (it may open little by little). */
    const opened = (): boolean => {
      const p = pressed.current;
      if (!p?.card.isConnected || Date.now() - p.at > PRESS_OPENS_MS) return false;
      return p.card.getBoundingClientRect().height > p.height + 1 && el.scrollHeight - p.top - el.clientHeight > PIN_RANGE_PX;
    };
    const content = contentRef.current;
    content?.addEventListener('click', onPress, true);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (pinned.current && opened()) {
        pressed.current = null;
        startOf.current = null;
        hold(false);
      } else if (!pinned.current && el.clientHeight > 0 && el.scrollHeight - el.scrollTop - el.clientHeight <= 1) {
        // The end came to the person: a card was closed. No scroll event says so when the scroller itself stood still.
        hold(true);
      }
      if (pinned.current) toEnd();
    });
    resize?.observe(el);
    if (contentRef.current) resize?.observe(contentRef.current);
    // Content that gets shorter also moves the scroller up, and more may be added before its scroll event comes: by
    // then it looks like the person scrolling up. So a move that a change left exactly at the end is noted as the
    // change's own. Only read here: scrolling now would fight a
    // finger already moving the thread.
    const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      if (!pinned.current) return;
      const top = el.scrollTop;
      if (top < lastTop.current && el.scrollHeight - top - el.clientHeight <= 1) lastTop.current = top;
    });
    // The whole column: a shorter message box moves the thread the same way.
    changes?.observe(el.parentElement?.parentElement ?? el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    // iOS draws the keyboard over the page without changing the pane's size: the visual viewport says so.
    const viewport = window.visualViewport;
    const onViewport = () => {
      if (pinned.current) toEnd();
    };
    viewport?.addEventListener('resize', onViewport);
    return () => {
      el.removeEventListener('scroll', onScroll);
      content?.removeEventListener('click', onPress, true);
      window.removeEventListener('dreamstream:send', onAsked);
      resize?.disconnect();
      changes?.disconnect();
      viewport?.removeEventListener('resize', onViewport);
      if (frame !== null) window.cancelAnimationFrame(frame);
      flush();
    };
  }, [chatId, hold, save, toEnd]);

  // An answer that starts while the thread is at its end is kept in view from its beginning. A chat opened again in the
  // middle of an answer goes to where it was left.
  const wrote = useRef({ chatId: '', writing: null as string | null });
  useLayoutEffect(() => {
    const before = wrote.current;
    wrote.current = { chatId, writing };
    if (!writing || writing === before.writing || !pinned.current) return;
    if (before.chatId !== chatId && readSavedScroll(chatId) !== undefined) return;
    startOf.current = writing;
    pressed.current = null;
    toEnd();
  }, [chatId, writing, toEnd]);

  const seen = useRef({ chatId, news });
  useEffect(() => {
    const changed = seen.current.chatId === chatId && seen.current.news !== news;
    seen.current = { chatId, news };
    if (changed && !pinned.current) setMissed(true);
  }, [chatId, news]);

  const pin = useCallback((turnId?: string) => {
    startOf.current = turnId ?? null;
    pressed.current = null;
    hold(true);
    toEnd();
  }, [hold, toEnd]);

  const jump = useCallback(() => {
    const el = scrollerRef.current;
    startOf.current = null;
    hold(true);
    if (!el) return;
    if (prefersReducedMotion() || typeof el.scrollTo !== 'function') toEnd();
    else el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [hold, toEnd]);

  return { scrollerRef, contentRef, atBottom, missed, pin, jump };
};
