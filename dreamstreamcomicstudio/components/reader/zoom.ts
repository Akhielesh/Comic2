// The steps a page is made larger and smaller by. `width` and `page` follow the reader's own size, so they stay as they
// are until somebody asks for another size.
import type { ReaderKind, ReaderZoom } from '../../services/reader/types';

export const ZOOM_STEPS = [0.25, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5] as const;

/** A slide and a picture are seen whole first; a page is read across. */
export const firstZoom = (kind: ReaderKind): ReaderZoom => (kind === 'slides' || kind === 'image' ? 'page' : kind === 'sheet' || kind === 'json' ? 1 : 'width');

/** The next step from the size in use. `now` is what the page is drawn at when the zoom only says "fit". */
export const stepZoom = (zoom: ReaderZoom, now: number, by: 1 | -1): number => {
  const from = typeof zoom === 'number' ? zoom : now;
  if (by > 0) return ZOOM_STEPS.find((z) => z > from + 0.01) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < from - 0.01) ?? ZOOM_STEPS[0];
};

export const zoomWords = (zoom: ReaderZoom): string => (zoom === 'width' ? 'Fit width' : zoom === 'page' ? 'Whole page' : `${Math.round(zoom * 100)}%`);

/** What the page is drawn at now: the element that scrolls says so in `data-scale` when it only knows "fit". */
export const scaleIn = (scroller: Element | null): number => {
  const said = Number(scroller?.getAttribute('data-scale'));
  return Number.isFinite(said) && said > 0 ? said : 1;
};
