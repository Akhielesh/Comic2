// What the board scrolls in. On a page of its own that is the window; on a board and in a card opened large it is a box
// inside the window, and what has scrolled out of that box is out of sight before it ever reaches the window's edge.

/** The nearest box around it that scrolls up and down. Null: the window itself. */
export const scrollerOf = (el: Element | null): HTMLElement | null => {
  for (let n = el?.parentElement ?? null; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const { overflowY } = getComputedStyle(n);
    if (overflowY === 'auto' || overflowY === 'scroll') return n;
  }
  return null;
};
