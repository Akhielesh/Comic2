// The page plate on screen (LAY-4, page-compositions.md § Page designs): the paper, margins, running head, page
// number and words band a comic's page design draws around a page. ComicPageView draws the page itself (its drawing or
// frames and its balloons) in the live rect between the paper and the furniture, exactly as it would without a design.
//
// The nodes come from shared/comic/composition/plate.ts, the same ones print (plateSvgMarkup) and downloads
// (drawPlateNodes) draw, measured with the reader's own metrics once the plate's faces have loaded (a generation bump
// re-plans, as the balloons do). Paper and furniture are hidden from assistive tech; the band's words are the page's
// own words and are read unless the host supplies its own transcript (letteringAriaHidden).

import React, { useEffect, useMemo } from 'react';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { fontFamilyOf, platePage, svgAnchor, type Plate, type PlateNode } from '../../../shared/comic/composition/plate';
import { designOf } from '../../../shared/comic/composition/designs';
import { i18nOf, localizeDoc } from '../../../shared/comic/i18n';
import type { ReaderItem } from '../reader/readerModel';
import { ensureFonts, fontLoadGeneration } from '../lettering/fontLoader';
import { measureForGeneration } from '../lettering/measure';
import { useFontGeneration } from '../lettering/useLetterPlans';
import { pageAspectOf } from './balloonGeometry';

/** The last plate per page object (the reader's geometry and the page view ask for the same one). */
const plates = new WeakMap<Page, { doc: ComicDoc; inner: number; gen: number; plate: Plate | null }>();

/**
 * The plate a page is drawn on in this browser (the current fonts' metrics), or null for the page as drawn. Shared by
 * the page view and the reader's layout, so the box a reader makes for a page is the plate's own shape.
 */
export function screenPlate(doc: ComicDoc, page: Page, innerAspect: number): Plate | null {
  const gen = fontLoadGeneration();
  const hit = plates.get(page);
  if (hit && hit.doc === doc && hit.inner === innerAspect && hit.gen === gen) return hit.plate;
  const plate = platePage(doc, page, innerAspect, { measure: measureForGeneration(gen) });
  plates.set(page, { doc, inner: innerAspect, gen, plate });
  return plate;
}

/**
 * The plate a reader item reads on, or null. A drawn page's plate is around `inner` (the shape the reader gives the
 * page as drawn: its picture's recorded size, else its own); a planned page in Storyboard mode is on the plate around
 * its planned shape, so the owner sees the zones with the real words before anything is drawn. Every reader (the
 * immersive reader, its Book stage and Read to me, the inline reader) sizes and frames a page through this one call.
 */
export function itemPlate(doc: ComicDoc, item: Pick<ReaderItem, 'kind' | 'page' | 'storyboard'> | undefined, inner: number): Plate | null {
  if (!item || item.kind !== 'page' || !item.page) return null;
  return screenPlate(doc, item.page, item.storyboard ? pageAspectOf(doc, item.page) : inner);
}

/** The shape a reader gives an item's box: its plate's when it reads on one, else `inner`. */
export const itemAspect = (doc: ComicDoc, item: Pick<ReaderItem, 'kind' | 'page' | 'storyboard'> | undefined, inner: number): number =>
  itemPlate(doc, item, inner)?.aspect ?? inner;

/** A page whose words band is crowded (its type at the floor and the band past the design's room), in an edition. */
export interface CrowdedBand {
  pageId: string;
  n: number;
  /** The edition's language (the comic's own for its own words). */
  lang: string;
}

/**
 * Every page whose words band is crowded (`pageId`: that page only), in the comic's own words and in each edition (a
 * long translation is the usual cause), measured with this browser's current metrics. The band's height does not
 * depend on the page's shape, so each page is set once per language at its own shape (outside the page view's cache,
 * which keeps the shape the view draws). A page an edition leaves untranslated is named once, in the comic's own
 * words. Empty without a design that sets words under the art.
 */
export function crowdedBands(doc: ComicDoc, pageId?: string): CrowdedBand[] {
  const design = designOf(doc);
  if (!design || design.words === 'balloons') return [];
  const measure = measureForGeneration(fontLoadGeneration());
  const own = doc.format?.language || 'en';
  const crowdedIn = (d: ComicDoc, lang: string, skip?: (page: Page) => boolean): CrowdedBand[] =>
    (d.pages ?? []).flatMap((page) =>
      (pageId && page.id !== pageId) || skip?.(page) || !platePage(d, page, pageAspectOf(d, page), { measure })?.band?.crowded
        ? []
        : [{ pageId: page.id, n: page.n, lang }]
    );
  const out = crowdedIn(doc, own);
  const ownPages = new Set(out.map((c) => c.pageId));
  for (const [lang, edition] of Object.entries(i18nOf(doc).editions ?? {})) {
    if (lang === own) continue;
    // A page crowded in the comic's own words and not translated here is the same words: named once, as the comic's.
    const sameWords = (page: Page) => ownPages.has(page.id) && !page.panels.some((p) => p.lines.some((l) => !!edition.lines?.[l.id]));
    out.push(...crowdedIn(localizeDoc(doc, lang), lang, sameWords));
  }
  return out;
}

/** The crowded bands of a comic (or one page), measured again when a face arrives. */
export function useCrowdedBands(doc: ComicDoc | null | undefined, pageId?: string): CrowdedBand[] {
  const generation = useFontGeneration();
  // generation: a face arrived, measure again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (doc ? crowdedBands(doc, pageId) : []), [doc, pageId, generation]);
}

/**
 * The plate this page is drawn on, or null (no design, Classic, a handmade book, a webtoon, or `enabled` false: the
 * editor and its guides draw the page as drawn). Loads the plate's faces; real metrics re-plan once they arrive.
 */
export function usePagePlate(doc: ComicDoc, page: Page, innerAspect: number, enabled: boolean): Plate | null {
  const generation = useFontGeneration();
  // generation: a face arrived, measure again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plate = useMemo(() => (enabled ? screenPlate(doc, page, innerAspect) : null), [enabled, doc, page, innerAspect, generation]);
  const faces = plate?.faces;
  const sample = useMemo(
    () => (plate ? plate.nodes.flatMap((n) => (n.kind === 'text' ? [n.text] : [])).join(' ').slice(0, 120) : ''),
    [plate]
  );
  const key = faces ? faces.map((f) => `${f.fontId}:${f.weight}:${f.italic ? 'i' : ''}`).join('|') : '';
  useEffect(() => {
    if (!faces?.length) return;
    for (const f of faces) void ensureFonts([f.fontId], { weights: [f.weight], italic: f.italic, sample });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return plate;
}

/** Where the plate sits in a box of this size: fitted to the plate's shape and centred (a host may force the box). */
export const fitPlate = (plate: Pick<Plate, 'aspect' | 'live'>, boxW: number, boxH: number) => {
  const wide = boxW / Math.max(1, boxH) > plate.aspect;
  const w = wide ? boxH * plate.aspect : boxW;
  const h = wide ? boxH : boxW / plate.aspect;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h, liveW: w * plate.live.w, liveH: h * plate.live.h };
};

const NodeEl: React.FC<{ n: PlateNode; hidden?: boolean }> = ({ n, hidden }) => {
  if (n.kind === 'rect') return <rect x={n.x} y={n.y} width={n.w} height={n.h} fill={n.fill} />;
  if (n.kind === 'path') return <path d={n.d} fill={n.fill ?? 'none'} stroke={n.stroke} strokeWidth={n.stroke ? (n.sw ?? 1) : undefined} opacity={n.opacity} />;
  return (
    <text
      x={n.x}
      y={n.y}
      fontFamily={fontFamilyOf(n.font)}
      fontSize={n.px}
      fontWeight={n.weight}
      fontStyle={n.italic ? 'italic' : undefined}
      fill={n.fill}
      textAnchor={svgAnchor(n.align, n.dir)}
      direction={n.dir === 'rtl' ? 'rtl' : undefined}
      letterSpacing={n.spacing || undefined}
      xmlLang={n.lang}
      lang={n.lang}
      opacity={hidden ? 0 : undefined}
      data-line-id={n.lineId}
    >
      {n.text}
    </text>
  );
};

export interface PlateLayerProps {
  plate: Plate;
  part: PlateNode['part'];
  /** The words band only: hide it from assistive tech (the reader reads its own transcript). */
  ariaHidden?: boolean;
  /** The words band only: lines not in the set are drawn invisible (guided reading). Undefined = all. */
  visibleLineIds?: ReadonlySet<string>;
}

/** One part of the plate (paper, furniture or words) as an SVG over the whole plate box. */
export const PlateLayer: React.FC<PlateLayerProps> = ({ plate, part, ariaHidden, visibleLineIds }) => {
  const nodes = plate.nodes.filter((n) => n.part === part);
  if (!nodes.length) return null;
  const hide = part !== 'words' || ariaHidden;
  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${plate.w} ${plate.h}`}
      textRendering="geometricPrecision" // see LetteringSvg
      aria-hidden={hide ? true : undefined}
      data-plate={part}
    >
      {nodes.map((n, i) => (
        <NodeEl key={i} n={n} hidden={part === 'words' && !!visibleLineIds && n.kind === 'text' && !!n.lineId && !visibleLineIds.has(n.lineId)} />
      ))}
    </svg>
  );
};
