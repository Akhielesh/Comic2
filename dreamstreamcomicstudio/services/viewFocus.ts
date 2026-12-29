// Where the keyboard and a screen reader stand after the page changes. The link that was pressed leaves with its page, so
// the browser drops the focus on <body>: the next Tab starts from the top and nothing is announced. The new page's
// heading takes it instead (or its main region while it has none), unless the page put the focus somewhere itself.

const TRIES = 60;
const away = '[hidden],[inert],[aria-hidden="true"]';

const landing = (): HTMLElement | null => {
  const seen = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => !el.closest(away)) ?? null;
  return seen('main h1') ?? seen('main') ?? seen('h1');
};
const lost = (): boolean => !document.activeElement || document.activeElement === document.body;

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
  let frame = 0;
  let tries = 0;
  const look = () => {
    if (!lost() || document.querySelector('[aria-modal="true"]')) return;
    const el = landing();
    if (!el || (el.tagName !== 'H1' && tries < TRIES)) {
      if ((tries += 1) <= TRIES) frame = requestAnimationFrame(look);
      return;
    }
    const added = !el.hasAttribute('tabindex');
    if (added) {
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
  look();
  return () => cancelAnimationFrame(frame);
};
