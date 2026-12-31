// Where the keyboard and a screen reader stand after the page changes. The link that was pressed leaves with its page, so
// the browser drops the focus on <body>: the next Tab starts from the top and nothing is announced. The new page's
// heading takes it instead (or its main region while it has none), unless the page put the focus somewhere itself.

import { inAppWebView } from './appHost';

/** Frames to wait for a heading before the page's main region will do. */
const TRIES = 60;
/** How long a page may still swap the region that took the focus (its loading state) for the real one. */
const SETTLE_MS = 10_000;
const CHECK_MS = 200;
const away = '[hidden],[inert],[aria-hidden="true"]';

const landing = (): HTMLElement | null => {
  const seen = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => !el.closest(away)) ?? null;
  return seen('main h1') ?? seen('main') ?? seen('h1');
};
/** Nowhere, or (on the web; the app keeps what it does) on a screen that is kept but not shown: Images while it draws. */
const lost = (): boolean => {
  const at = document.activeElement;
  return !at || at === document.body || (!inAppWebView() && !!at.closest(away));
};

const take = (el: HTMLElement): void => {
  if (!el.hasAttribute('tabindex')) {
    // Focusable for this visit only, and no ring around a heading or a whole page: it is a place, not a control.
    el.tabIndex = -1;
    el.style.outline = 'none';
    el.addEventListener('blur', () => {
      el.removeAttribute('tabindex');
      el.style.outline = '';
    }, { once: true });
  }
  el.focus({ preventScroll: true });
};

let shown: string | null = null;
/** Tests: as on a first load. */
export const resetViewFocusForTests = (): void => void (shown = null);

/**
 * `view` is on screen. Nothing happens on the first one (a page load starts at the top on its own) or for the same one
 * again. Its heading may still be on its way, so it is looked for over the next frames; the page never scrolls for it.
 * Returns the way to stop looking.
 */
export const focusShownView = (view: string): (() => void) => {
  const first = shown === null || shown === view;
  shown = view;
  if (first) return () => undefined;
  const until = Date.now() + SETTLE_MS;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let looking = true;
  const look = () => {
    looking = false;
    if (!lost() || document.querySelector('[aria-modal="true"]')) return;
    const el = landing();
    if (!el || (el.tagName !== 'H1' && tries < TRIES)) {
      looking = (tries += 1) <= TRIES;
      if (looking) frame = requestAnimationFrame(look);
      return;
    }
    take(el);
    // A loading page's main region goes when the page arrives, and the focus with it.
    const stays = () => {
      if (!el.isConnected) look();
      else if (document.activeElement === el && Date.now() < until) timer = setTimeout(stays, CHECK_MS);
    };
    timer = setTimeout(stays, CHECK_MS);
  };
  look();
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    // Stopped before it found a place (React's development double run): the next call starts over.
    if (looking) shown = '';
  };
};
