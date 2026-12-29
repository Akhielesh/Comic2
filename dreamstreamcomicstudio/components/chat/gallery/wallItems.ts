import type { ReactNode } from 'react';
import type { GalleryDemo } from '../ComponentGallery';
import { EXAMPLE_PROMPT } from '../widgetStudioMeta';
import { DEVELOPER_ONLY, NEED_BY_ID, NEED_OF_CATEGORY, NEEDS, WIDGET_COPY, type Need } from './widgetCopy';

export interface WallItem {
  id: string;
  type?: string;
  label: string;
  line: string;
  /** What to ask for one. Missing only when nobody has written one yet; the tile then has no Try it. */
  prompt?: string;
  needs: readonly Need[];
  node: ReactNode;
  /** Lower case: the label, then everything else worth matching. */
  search: string;
}

const ORDER = new Map(Object.keys(WIDGET_COPY).map((type, i) => [type, i]));
const orderOf = (type: string | undefined): number => ORDER.get(type ?? '') ?? ORDER.size;

/** "Fare finder (cheapest · fastest)" reads as "Fare finder". */
const headOf = (title: string): string => title.split(/\s+[(—·]/)[0].trim();

/**
 * The tiles of the wall. Left to the Developer view: settled and error states, and a second sample of a widget that
 * has no name of its own (two tiles called the same thing tell nobody anything).
 */
export const buildWallItems = (demos: readonly GalleryDemo[]): WallItem[] => {
  const seen = new Map<string, number>();
  const shown = new Set<string>();
  return demos
    .filter((d) => {
      if (d.state || (d.type && DEVELOPER_ONLY.has(d.type))) return false;
      if (!d.type) return true;
      const again = shown.has(d.type);
      shown.add(d.type);
      return !again || !!d.label;
    })
    .sort((a, b) => orderOf(a.type) - orderOf(b.type))
    .map((d) => {
      const copy = d.type ? WIDGET_COPY[d.type] : undefined;
      const label = d.label ?? copy?.label ?? headOf(d.title);
      const line = d.line ?? copy?.line ?? '';
      const needs = d.needs ?? copy?.needs ?? [NEED_OF_CATEGORY[d.category ?? 'Data & charts'] ?? 'work'];
      const prompt = d.prompt ?? (d.type ? EXAMPLE_PROMPT[d.type] : undefined);
      const base = d.type ?? 'demo';
      const nth = (seen.get(base) ?? 0) + 1;
      seen.set(base, nth);
      return {
        id: nth === 1 ? base : `${base}-${nth}`,
        type: d.type,
        label,
        line,
        prompt,
        needs,
        node: d.node,
        search: [label, prompt, line, ...needs.map((n) => `${NEED_BY_ID[n].label} ${NEED_BY_ID[n].words}`)].join(' ').toLowerCase()
      };
    });
};

/** Every word must match somewhere; tiles whose name matches come first. */
export const searchWall = (items: readonly WallItem[], query: string): WallItem[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...items];
  const hits = items.filter((i) => words.every((w) => i.search.includes(w)));
  const named = (i: WallItem) => (words.some((w) => i.label.toLowerCase().includes(w)) ? 0 : 1);
  return hits.map((item, at) => ({ item, at })).sort((a, b) => named(a.item) - named(b.item) || a.at - b.at).map((h) => h.item);
};

/** A need's own widgets first, then the ones that help with it too. */
export const itemsForNeed = (items: readonly WallItem[], need: Need): WallItem[] => [
  ...items.filter((i) => i.needs[0] === need),
  ...items.filter((i) => i.needs[0] !== need && i.needs.includes(need))
];

export interface WallSection {
  need: Need;
  items: WallItem[];
}

/**
 * The All view. Each widget shows once, under its main need, so nothing is mounted twice; a need with fewer than
 * `min` widgets of its own borrows the ones that also help with it.
 */
export const wallSections = (items: readonly WallItem[], min = 3): WallSection[] =>
  NEEDS.map(({ id }) => {
    const own = items.filter((i) => i.needs[0] === id);
    return { need: id, items: own.length >= min ? own : itemsForNeed(items, id) };
  }).filter((s) => s.items.length > 0);
