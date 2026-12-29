// The book's own colours, for the space a picture will fill: a soft wash of the comic's palette instead of a grey box
// while its art loads or before it is drawn. The colours measured from the person's drawings come first, then the
// style's palette. A book with no colours yet keeps the neutral well.

import type { ComicDoc } from '../../../shared/comic/doc';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Relative lightness 0-1 of a hex colour. */
const lightness = (hex: string): number => {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The palette's real colours: ink and paper are left out while there is anything between them. */
export const bookColours = (doc: Pick<ComicDoc, 'style'> | null | undefined): string[] => {
  const style = doc?.style;
  const measured = (style?.profile?.palette ?? []).filter((c) => HEX.test(c));
  const all = measured.length ? measured : (style?.palette ?? []).filter((c) => HEX.test(c));
  const mid = all.filter((c) => lightness(c) > 0.1 && lightness(c) < 0.9);
  return mid.length ? mid : all;
};

/** The wash for the i-th picture of the book: its colours in turn, softened into the page so it works in both themes. */
export const bookTint = (doc: Pick<ComicDoc, 'style'> | null | undefined, i = 0): string | undefined => {
  const colours = bookColours(doc);
  return colours.length ? `color-mix(in srgb, ${colours[i % colours.length]} 38%, var(--ds-well-strong))` : undefined;
};
