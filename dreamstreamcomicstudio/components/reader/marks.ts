// The colours a person marks with. Seven slots of the design system, each with a plain name, so nothing rests on colour
// alone. The adapters draw a highlight from the same slot (ReaderMark.hue).
import { atToPassage } from '../../services/reader/place';
import type { ReaderMark, ReaderPassage } from '../../services/reader/types';
import type { LibraryHighlight } from '../../shared/library/types';
import { HUE_MARK } from '../chat/studioDesign';
import { readStored, writeStored } from '../ds/storage';

export interface MarkColour {
  hue: number;
  name: string;
  dot: string;
}
/** The order they are offered in; five are enough to tell apart, and the other two are still drawn and named. */
export const MARK_COLOURS: readonly MarkColour[] = [
  { hue: 3, name: 'Orange', dot: HUE_MARK.dot[2] },
  { hue: 6, name: 'Green', dot: HUE_MARK.dot[5] },
  { hue: 7, name: 'Sky', dot: HUE_MARK.dot[6] },
  { hue: 2, name: 'Pink', dot: HUE_MARK.dot[1] },
  { hue: 5, name: 'Violet', dot: HUE_MARK.dot[4] }
];
const OTHERS: readonly MarkColour[] = [
  { hue: 1, name: 'Blue', dot: HUE_MARK.dot[0] },
  { hue: 4, name: 'Teal', dot: HUE_MARK.dot[3] }
];
export const colourOf = (hue: number): MarkColour => MARK_COLOURS.find((c) => c.hue === hue) ?? OTHERS.find((c) => c.hue === hue) ?? MARK_COLOURS[0];

const HUE_KEY = 'ds.reader.hue.v1';
/** The colour used last, for the next highlight. */
export const lastHue = (): number => readStored(HUE_KEY, MARK_COLOURS[0].hue, { parse: (v) => (MARK_COLOURS.some((c) => c.hue === v) ? (v as number) : undefined) });
export const rememberHue = (hue: number): void => void writeStored(HUE_KEY, hue);

export const passageOf = (h: LibraryHighlight): ReaderPassage | null => {
  const where = atToPassage(h.at);
  return where ? { text: h.text, ...where, label: h.label ?? '' } : null;
};

export const markOf = (h: LibraryHighlight): ReaderMark | null => {
  const passage = passageOf(h);
  return passage ? { id: h.id, passage, as: 'highlight', hue: h.hue, ...(h.note || h.asked.length ? { noted: true } : {}) } : null;
};

/** A quote with where it is from, for the clipboard: “words” and then File name, page 12. */
export const withSource = (text: string, name: string, label: string): string => `“${text.trim()}”\n${name}${label ? `, ${/^Page \d/.test(label) ? label.toLowerCase() : label}` : ''}`;

export const copyWords = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
