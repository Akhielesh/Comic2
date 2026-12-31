// What the two ways of turning a book have in common: by scrolling (ScrollPages.tsx) and page by page (TurnedPages.tsx).
import type { ReaderType } from '../../../services/reader/types';
import type { FlowDoc, Spot, Stretch } from './flowDoc';
import { firstLetter, letterBox } from './domText';

export interface FlowPane {
  /** `start`: to the very top. Else the place is only brought into sight, and left alone when it is there already. */
  go(spot: Spot, how?: { start?: boolean; smooth?: boolean }): void;
  here(): Spot | null;
  /** Nothing comes after what is on the screen. */
  atEnd(): boolean;
  sees(stretch: Stretch): boolean;
  key(key: string, shift: boolean): boolean;
}

export interface PaneProps {
  doc: FlowDoc;
  type: ReaderType;
  label: string;
  start: Spot | null;
  onPane(pane: FlowPane | null): void;
  /** Somewhere else is on the screen now. Told a few times a second. */
  onMoved(): void;
  /** How wide the words stand, in pixels: what is said under them lines up with them. */
  onRoom(width: number): void;
  still: boolean;
}

/** Room between the bar and the first line. */
export const TOP = 16;
const ANCHOR = '[data-b],figure[data-at],.flow-missing[data-at]';

export const anchorsIn = (box: Element): HTMLElement[] => Array.from(box.querySelectorAll<HTMLElement>(ANCHOR));
export const idOf = (el: HTMLElement): string => el.dataset.b ?? el.dataset.at ?? '';

/** The element a place is in, where it is drawn. */
export const elementOf = (root: Element, block: string): HTMLElement | null => {
  const id = CSS.escape(block);
  return root.querySelector<HTMLElement>(`[data-b="${id}"]`) ?? root.querySelector<HTMLElement>(`[data-at="${id}"]`);
};
export const boxOf = (el: HTMLElement, offset: number): DOMRect => (offset && el.dataset.b !== undefined ? letterBox(el, offset) : el.getBoundingClientRect());

export const spotFrom = (doc: FlowDoc, el: HTMLElement, past: (box: DOMRect) => boolean): Spot | null => {
  const id = idOf(el);
  const found = doc.spot({ in: 'block', block: id });
  if (!found) return null;
  const leaf = el.dataset.b === undefined ? undefined : doc.leaf(id);
  return { ...found, offset: leaf ? firstLetter(el, leaf.text.length, past) : 0 };
};

/** A number of pixels out of the look's own values: "36em" at this size of text. */
export const pixels = (value: string, size: number, otherwise: number): number => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? (/px/.test(value) ? n : n * size) : otherwise;
};
export const sizesOf = (el: Element): { size: number; leading: number; measure: number } => {
  const style = getComputedStyle(el);
  const size = pixels(style.getPropertyValue('--read-size') || '17px', 1, 17);
  return { size, leading: (parseFloat(style.getPropertyValue('--read-leading')) || 1.65) * size, measure: pixels(style.getPropertyValue('--read-measure') || '36em', size, 36 * size) };
};
