// Between a letter of a block (what a place counts) and a spot on the page. A block's element carries `data-b="<its id>"`;
// what the drawing adds to the words (a list's number, a note's sign, small letters over others) carries `data-out` and is
// not counted.

export const BLOCK = '[data-b]';
const OUT = '[data-out]';

const lettersOf = (el: Element): TreeWalker =>
  document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => (node.nodeType === 1 ? ((node as Element).matches(`${OUT},${BLOCK}`) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT)
  });

/** The text node a letter is in, and where in it. The end of the block for a letter past its last. */
export const spotIn = (el: Element, letter: number): { node: Text; at: number } | null => {
  const walk = lettersOf(el);
  let left = letter;
  let last: Text | null = null;
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    if (left < node.data.length) return { node, at: left };
    left -= node.data.length;
    last = node;
  }
  return last ? { node: last, at: last.data.length } : null;
};

/** Where one letter stands on the screen; the block itself when it has none. */
export const letterBox = (el: Element, letter: number): DOMRect => {
  const spot = spotIn(el, letter);
  if (!spot || typeof document.createRange().getClientRects !== 'function') return el.getBoundingClientRect();
  const range = document.createRange();
  const at = Math.min(spot.at, Math.max(0, spot.node.data.length - 1));
  range.setStart(spot.node, at);
  range.setEnd(spot.node, Math.min(spot.node.data.length, at + 1));
  const boxes = range.getClientRects();
  // At a line's end a space has a box on both lines, or none.
  const box = boxes[boxes.length - 1];
  return box && box.height ? box : (spot.node.parentElement ?? el).getBoundingClientRect();
};

/** Letters of the block before a spot the browser names: where a selection starts or ends. */
export const letterAt = (el: Element, node: Node, offset: number): number => {
  const until = document.createRange();
  until.setStart(el, 0);
  try {
    until.setEnd(node, offset);
  } catch {
    return 0;
  }
  const walk = lettersOf(el);
  let letters = 0;
  for (let text = walk.nextNode() as Text | null; text; text = walk.nextNode() as Text | null) {
    if (text === node) return letters + Math.min(offset, text.data.length);
    if (until.comparePoint(text, 0) > 0) return letters;
    letters += text.data.length;
  }
  return letters;
};

/** The first letter for which `past` says yes, given that it says no before and yes after. */
export const firstLetter = (el: Element, length: number, past: (box: DOMRect) => boolean): number => {
  let [low, high] = [0, Math.max(0, length - 1)];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (past(letterBox(el, middle))) high = middle;
    else low = middle + 1;
  }
  return low;
};

export const blockOf = (node: Node | null): HTMLElement | null => (node instanceof Element ? node : (node?.parentElement ?? null))?.closest<HTMLElement>(BLOCK) ?? null;
