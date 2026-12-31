// Between the words of a file and the letters on the screen: where a passage stands on a slide that is drawn, and which
// words somebody has marked. Marked words are the browser's own selection, so a phone's handles, the keyboard and a screen
// reader work as everywhere; what is kept and copied is the clean text of them.
import { around, findIn, fold, locate, type Folded } from '../../../services/reader/pdfFind';
import type { ReaderPassage } from '../../../services/reader/types';

/** The letters of a slide as they are drawn, or of its notes. Boxes, lines and cells stand on lines of their own. */
export interface DrawnWords {
  text: string;
  folded: Folded;
  nodes: { node: Text; from: number }[];
}
/** A part of a whole, for a style. */
export const per = (part: number): string => `${Math.round(part * 1e6) / 1e4}%`;

const BLOCK = 'div,p,td,th,li,h3,caption';

export const wordsIn = (root: Element): DrawnWords => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => (node.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : (node as Element).matches('[data-out],style,script,title,desc') ? NodeFilter.FILTER_REJECT : (node as Element).localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
  });
  const nodes: DrawnWords['nodes'] = [];
  let text = '';
  let block: Element | null = null;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.nodeType !== 3) {
      if (text && !text.endsWith('\n')) text += '\n';
      continue;
    }
    const { data } = node as Text;
    if (!data) continue;
    const own = node.parentElement?.closest(BLOCK) ?? null;
    if (block && own !== block && !text.endsWith('\n')) text += '\n';
    block = own;
    nodes.push({ node: node as Text, from: text.length });
    text += data;
  }
  return { text, folded: fold(text), nodes };
};

/** The boxes of the letters from one place to another, line by line. */
export const boxesOf = (words: DrawnWords, from: number, to: number): DOMRect[] => {
  const boxes: DOMRect[] = [];
  const range = document.createRange();
  if (typeof range.getClientRects !== 'function') return boxes;
  for (const { node, from: start } of words.nodes) {
    const end = start + node.data.length;
    if (end <= from) continue;
    if (start >= to) break;
    range.setStart(node, Math.max(0, from - start));
    range.setEnd(node, Math.min(node.data.length, to - start));
    for (const box of range.getClientRects()) if (box.width > 0.5 && box.height > 0.5) boxes.push(box);
  }
  return boxes;
};

const shared = (a: string, b: string, fromEnd: boolean): number => {
  let n = 0;
  while (n < 24 && n < a.length && n < b.length && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n += 1;
  return n;
};
export interface Placed {
  from: number;
  to: number;
}
/**
 * Where each passage stands. The same words may stand on a slide more than once: what is around them tells which is meant,
 * and no two hits are given the same place while there is another.
 */
export const placeAll = (words: DrawnWords, passages: readonly Pick<ReaderPassage, 'text' | 'before' | 'after' | 'nth'>[]): (Placed | null)[] => {
  const out: (Placed | null)[] = passages.map(() => null);
  const pairs: { i: number; at: Placed; score: number }[] = [];
  const seen = new Map<string, Placed[]>();
  passages.forEach((p, i) => {
    let found = seen.get(p.text);
    if (!found) seen.set(p.text, (found = findIn(words.folded, p.text)));
    const before = fold(p.before ?? '').text.trimEnd();
    const after = fold(p.after ?? '').text.trimStart();
    for (const [k, at] of found.entries()) {
      const head = fold(words.text.slice(Math.max(0, at.from - 60), at.from)).text.trimEnd();
      const tail = fold(words.text.slice(at.to, at.to + 60)).text.trimStart();
      pairs.push({ i, at, score: shared(head, before, true) + shared(tail, after, false) + (k + 1 === p.nth ? 0.5 : 0) });
    }
  });
  const taken = new Set<Placed>();
  for (const { i, at } of pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.at.from - b.at.from)) {
    if (out[i] || taken.has(at)) continue;
    out[i] = at;
    taken.add(at);
  }
  return out.map((at, i) => {
    if (at) return at;
    // Another one took its place, or a line ends elsewhere here: then its ends are looked for.
    const own = locate(words.folded, passages[i]);
    return own ? { from: own.from, to: own.to } : null;
  });
};

/** What of these words is inside a range of the page. */
export const markedIn = (words: DrawnWords, range: Range): Placed | null => {
  let from = -1;
  let to = -1;
  for (const { node, from: start } of words.nodes) {
    if (!range.intersectsNode(node)) continue;
    const first = node === range.startContainer ? range.startOffset : 0;
    const last = node === range.endContainer ? range.endOffset : node.data.length;
    if (last <= first) continue;
    if (from < 0) from = start + first;
    to = start + last;
  }
  return from < 0 ? null : { from, to };
};
export const cleanWords = (text: string): string =>
  text
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/(?<![ \t])[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
/** Which of the same words on the slide this is, when they stand there more than once. */
export const nthOf = (words: DrawnWords, at: Placed, text: string): number | undefined => {
  const found = findIn(words.folded, text);
  const k = found.findIndex((s) => s.to > at.from);
  return found.length > 1 && k > 0 ? k + 1 : undefined;
};
export const aroundOf = (words: DrawnWords, at: Placed): { before: string; after: string } => {
  const { before, after } = around(words.text, at, 60);
  return { before, after };
};
