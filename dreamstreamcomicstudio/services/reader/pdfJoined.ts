// Arabic writes some pairs of letters, above all "la", as one joined sign. A PDF says which letters such a sign stands
// for, in the order they are spoken. pdf.js then turns the words of a line that runs to the left letter by letter, and the
// two come out the wrong way round: "دوالر" for "دولار". Then the word cannot be found, and the assistant reads another
// one. What was drawn, sign by sign, says where that happened; it is asked for only on pages with such pairs.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { RawPage } from './pdfLayout';

const ARABIC = /\p{Script=Arabic}/u;
const PAIR = /[\u0622\u0623\u0625\u0627\u0671]\u0644/;
const lettersIn = (text: string): string[] => [...text].filter((c) => ARABIC.test(c));

/** The letters of every line put right, by the signs of the page in the order they were drawn. */
export const joinedRight = (items: RawPage['items'], signs: readonly string[]): RawPage['items'] => {
  const drawn = signs.map(lettersIn).filter((s) => s.length);
  let at = 0;
  let lost = false;
  return items.map((item) => {
    if (lost || !('str' in item)) return item;
    const letters = lettersIn(item.str);
    const own: string[][] = [];
    for (let left = letters.length; left > 0 && !lost; at += 1) {
      const next = drawn[at];
      // The two do not tell the same story: nothing from here on is touched.
      if (!next || next.length > left) lost = true;
      else {
        own.push(next);
        left -= next.length;
      }
    }
    if (lost || item.dir !== 'rtl' || own.every((s) => s.length === 1)) return item;
    own.reverse();
    if (own.map((s) => [...s].reverse().join('')).join('') !== letters.join('')) return item;
    const right = own.flat();
    let k = 0;
    return { ...item, str: [...item.str].map((c) => (ARABIC.test(c) ? right[k++] : c)).join('') };
  });
};

export const withJoined = async (page: PDFPageProxy, content: RawPage): Promise<RawPage> => {
  if (!content.items.some((i) => 'str' in i && i.dir === 'rtl' && PAIR.test(i.str))) return content;
  const orders = await page.getOperatorList({ intent: 'print' }).catch(() => null);
  const signs: string[] = [];
  for (const args of (orders?.argsArray ?? []) as unknown[]) {
    const shown: unknown = Array.isArray(args) ? args[0] : null;
    if (Array.isArray(shown)) for (const g of shown) if (typeof (g as { unicode?: unknown } | null)?.unicode === 'string') signs.push((g as { unicode: string }).unicode);
  }
  return signs.length ? { ...content, items: joinedRight(content.items, signs) } : content;
};
