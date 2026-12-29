// Following the answer: the thread stays on the newest words while the person has not scrolled away.
//
// Following used to be decided after each render, from how far the bottom was by then: one large chunk (a card, a
// table, a picture) put the bottom out of range and the thread stopped following for the rest of the answer. Here the
// decision changes only when the person scrolls: up lets go, back to the end takes hold again. Growth never changes it.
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

/** Scrolling down to within this many pixels of the end takes hold again. */
export const PIN_RANGE_PX = 24;

export interface StickToBottom {
  scrollerRef: RefObject<HTMLDivElement>;
  contentRef: RefObject<HTMLDivElement>;
  /** Following the newest message. */
  atBottom: boolean;
  /** Something new arrived while the person was reading further up. */
  missed: boolean;
  /** Take hold of the newest message at once (a send, a retry, an edit). */
  pin: () => void;
  /** Go to the newest message: the one smooth scroll, instant under reduced motion. */
  jump: () => void;
}

/**
 * `news` names the newest thing in the thread (it changes when a message is added or an answer lands): when it changes
 * while the person reads further up, `missed` says so until they come back down.
 */
export const useStickToBottom = (chatId: string, news: string): StickToBottom => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  // Where the scroller was last known to be, so a scroll event can tell the person moving up from content growing.
  const lastTop = useRef(0);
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

  const toEnd = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastTop.current = el.scrollTop;
  }, []);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const saved = readSavedScroll(chatId);
    el.scrollTop = typeof saved === 'number' ? saved : el.scrollHeight;
    lastTop.current = el.scrollTop;
    hold(typeof saved !== 'number' || el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_RANGE_PX);
    setMissed(false);
  }, [chatId, hold]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let pending: SavedScroll | null = null;
    let frame: number | null = null;
    const flush = () => {
      frame = null;
      if (pending === null) return;
      writeSavedScroll(chatId, pending);
      pending = null;
    };
    const onScroll = () => {
      const top = el.scrollTop;
      const left = el.scrollHeight - top - el.clientHeight;
      const up = top < lastTop.current;
      lastTop.current = top;
      // Moving up lets go at once, however little (a slow wheel must not be pulled back). Content that got shorter
      // also moves the scroller up, but leaves it at the end.
      if (up && left > 1) hold(false);
      else if (left <= PIN_RANGE_PX) hold(true);
      // The place is taken at the event: at cleanup the scroller may already hold the next chat's.
      pending = pinned.current ? 'bottom' : top;
      if (typeof window.requestAnimationFrame !== 'function') flush();
      else if (frame === null) frame = window.requestAnimationFrame(flush);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // The thread grew (words, a card, a picture that loaded) or its pane changed height (a longer draft, the phone
    // keyboard). It runs after layout and before paint, so the newest line never shows out of place.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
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
      resize?.disconnect();
      changes?.disconnect();
      viewport?.removeEventListener('resize', onViewport);
      if (frame !== null) window.cancelAnimationFrame(frame);
      flush();
    };
  }, [chatId, hold, toEnd]);

  const seen = useRef({ chatId, news });
  useEffect(() => {
    const changed = seen.current.chatId === chatId && seen.current.news !== news;
    seen.current = { chatId, news };
    if (changed && !pinned.current) setMissed(true);
  }, [chatId, news]);

  const pin = useCallback(() => {
    hold(true);
    toEnd();
  }, [hold, toEnd]);

  const jump = useCallback(() => {
    const el = scrollerRef.current;
    hold(true);
    if (!el) return;
    if (prefersReducedMotion() || typeof el.scrollTo !== 'function') toEnd();
    else el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [hold, toEnd]);

  return { scrollerRef, contentRef, atBottom, missed, pin, jump };
};
