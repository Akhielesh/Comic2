import { useLayoutEffect, useState } from 'react';
import type React from 'react';

// The short version of a card that has none of its own. It ends on a whole line, never through one, and the button under
// it says what is inside.

/** Drawn as one piece: a cut goes above or below, never through. */
const WHOLE = new Set(['IMG', 'SVG', 'VIDEO', 'CANVAS', 'IFRAME', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'HR']);

interface Band {
  top: number;
  bottom: number;
}

const CLEAR = /^(transparent|rgba\(.*, 0\))$/;
/** Drawn with an edge or a ground of its own: a pill, a row with a line under it, a tile. */
const isBox = (el: Element): boolean => {
  const s = getComputedStyle(el);
  return !CLEAR.test(s.backgroundColor) || (parseFloat(s.borderBottomWidth) > 0 && !CLEAR.test(s.borderBottomColor));
};

/** Every line of words and every whole thing in `root`, from its top. */
const bandsOf = (root: HTMLElement, limit: number): Band[] => {
  const from = root.getBoundingClientRect().top;
  const out: Band[] = [];
  const add = (r: DOMRect) => {
    if (r.height > 0 && r.width > 0) out.push({ top: r.top - from, bottom: r.bottom - from });
  };
  const range = document.createRange();
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.nodeValue?.trim() || typeof range.getClientRects !== 'function') return;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) add(r);
    } else if (node instanceof Element) {
      const r = node.getBoundingClientRect();
      if (WHOLE.has(node.tagName.toUpperCase())) return add(r);
      // A box is kept whole when it is small enough to be, when it fits, or when it starts far enough down to be left
      // out whole. A tall one that starts near the top is the body of the card, and the cut goes between its lines.
      if (r.height > 0 && (r.height <= limit * 0.6 || r.top - from >= limit * 0.4 || r.bottom - from <= limit) && isBox(node)) add(r);
      node.childNodes.forEach(walk);
    }
  };
  walk(root);
  return out;
};

/** What the "Show all" row takes. Cutting off less than that would make the card taller, not shorter. */
const SHOW_ALL = 44;

/**
 * Where to end a preview of at most `limit` px: under the last line that fits whole. Null when everything fits, or
 * nothing could be measured. A picture taller than the preview is the one thing that may be cut.
 */
export const wholeLineCut = (bands: readonly Band[], limit: number): number | null => {
  const foot = Math.max(0, ...bands.map((b) => b.bottom));
  if (foot <= limit + SHOW_ALL) return null;
  let cut = limit;
  for (let moved = true; moved; ) {
    moved = false;
    for (const b of bands) {
      if (b.top < cut && b.bottom > cut && b.top >= limit * 0.25) {
        cut = b.top;
        moved = true;
      }
    }
  }
  const last = Math.max(0, ...bands.filter((b) => b.bottom <= cut).map((b) => b.bottom));
  return Math.round(last >= limit * 0.25 ? last : limit);
};

/** Measures the content of `ref` while `on`. The cut in px, or null when the whole card is showing. */
export const useWholeLines = (ref: React.RefObject<HTMLElement | null>, on: boolean, limit: number): number | null => {
  const [cut, setCut] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) {
      setCut(null);
      return;
    }
    const measure = () => setCut(wholeLineCut(bandsOf(el, limit), limit));
    measure();
    // A part that slides in is not where it will be until it has.
    el.addEventListener('animationend', measure);
    // Its own height never depends on the cut (the box around it is the one being cut), so this cannot chase itself.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => {
      el.removeEventListener('animationend', measure);
      watch?.disconnect();
    };
  }, [ref, on, limit]);
  return cut;
};

const NOT_CONTENT = /^(tags|keywords|series|citations|topics|palette|history)$/i;

const plural = (n: number, key: string): string => {
  const many = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return `${n} ${n === 1 ? many.replace(/ies$/, 'y').replace(/(?<!s)s$/, '') : many}`;
};

/** What a card holds, in its data's own words: "5 questions, 2 tips". Empty when the data does not say. */
export const insideWords = (data: unknown): string => {
  if (!data || typeof data !== 'object') return '';
  return Object.entries(data as Record<string, unknown>)
    .filter(([key, value]) => Array.isArray(value) && value.length > 0 && /[a-z]s$/.test(key) && !NOT_CONTENT.test(key))
    .slice(0, 2)
    .map(([key, value]) => plural((value as unknown[]).length, key))
    .join(', ');
};
