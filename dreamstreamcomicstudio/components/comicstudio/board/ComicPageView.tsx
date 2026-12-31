// One comic page, exactly as it reads: the art at its true aspect ratio (never cropped —
// object-contain inside an aspect box that adopts the image's real pixel ratio once it
// loads), overlay balloons on top when the comic is lettered as an overlay, and a plan
// sketch (estimated panel grid, panel numbers, first beat of each panel's action) when
// nothing is drawn yet. Status overlays and editor layers slot in via props/children.
// Reader props (contract §13.3): `letteringAriaHidden`, `visibleLineIds` (guided reveal), `paper`
// (the reader's paper layer between art and lettering), `srcWidth` (variant pick from the measured
// box width) and `editionLang` (edition geometry edits are reported with { lang }).
//
// Safety (safety.md §10): with `safety`, the art AND its lettering sit inside a SafetyVeil (blurred when
// over the comic's rating, a neutral tile — never an <img> — when blocked). Without it, a blocked image
// still never waits on a URL the server will not sign: it shows the withheld tile instead of a shimmer.
// A public snapshot's `render.withheld` page shows "Page N isn't available right now".
// `ComicCoverView` is the cover counterpart: the art plus the overlay title (CoverTitleLayer).
//
// Composition (Ship 2 B1 + Pro Edit PE-COMPOSE; ComposedArt.tsx): a page shown in its panel frames draws the paper,
// every frame (one shared image URL for the page's drawing), the borders and the overlays as one SVG instead of the
// <img>; a page in page mode with overlays draws them over the <img>. Guide-only overlays only with `guides` (the
// editor), never in readers. Other pictures (another take in a frame, an image overlay) need `urlForPath`. A page
// without frames or overlays renders exactly as before (compose/legacyGolden.test.tsx).
//   - `loading="lazy"` holds a composed page's pictures back until the page box is within a viewport of the screen (an
//     IntersectionObserver that disconnects once it fires), as the <img>'s native lazy loading does.
//   - Each other picture is judged on its own safety verdict: one the owner may not be served (blocked) is left out,
//     and with `safety` the veil takes the strictest verdict among the drawing and the pictures drawn.
//   - Effects re-draw once their drawings have loaded (compose/pageNodes.ts ensureFxDrawings).
//
// Page designs (LAY-4, page-compositions.md § Page designs; PagePlate.tsx): a comic with a design reads on its plate —
// paper, margins, running head, page number and, for the word designs, a band under the art where the lines it sets are
// lettered as text instead of balloons. The page itself is drawn as above inside the plate's live rect. The editor (and
// its guides) and `plain` hosts draw the page as drawn; a comic without a design renders exactly as before.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHeldUrl } from './Picture';
import { EyeOff } from 'lucide-react';
import { mapAssetRefs, type AssetRef, type Balloon, type CellShape, type ComicDoc, type LineKind, type Page } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { canServeToOwner, ratingRank, safetyStatusOf, type ContentRating, type SafetyStatus } from '../../../shared/comic/safety';
import { composePage, pageComposes, type PageComposition } from '../../../shared/comic/panelize/compose';
import { composeScene, ensureFxDrawings, fxDrawingsPending, type ComposeResolve } from '../compose/pageNodes';
import type { PatchOptions } from '../types';
import { ImageDevelop } from '../../studio/kit/streamMotion';
import { SafetyVeil } from '../safety/SafetyVeil';
import { CoverTitleLayer } from '../lettering/CoverTitleLayer';
import { withoutBandLines } from '../../../shared/comic/composition/plate';
import { designOf } from '../../../shared/comic/composition/designs';
import { BalloonLayer } from './BalloonLayer';
import { ComposedArt } from './ComposedArt';
import { fitPlate, PlateLayer, usePagePlate } from './PagePlate';
import { pageAspectOf } from './balloonGeometry';
import { SHOT_LABEL, isFreshRender, castName } from './boardModel';
import { panelBoxesFor } from './pageLayout';
import { cx, useElementSize } from './ui';
import { feel } from '../mobile/feedback';
import '../reader/readerPaper.css';

export interface ComicPageViewProps {
  doc: ComicDoc;
  page: Page;
  imageUrl?: string;
  editable?: boolean;
  onBalloonChange?: (lineId: string, patch: Partial<Balloon>, opts?: { lang?: string }) => void;
  /** Batched lettering edits from the balloon layer (delete, duplicate, z-order, lock, inline text). */
  onLetteringOps?: (ops: DocOp[], opts?: PatchOptions) => void;
  className?: string;
  /** Status layer (shimmer, error, stale badge) drawn over the page. */
  overlay?: React.ReactNode;
  /** Extra layers inside the page box (e.g. the editor's mark-up layer). */
  children?: React.ReactNode;
  /** Hide the lettering (e.g. to compare against the clean art). */
  hideLettering?: boolean;
  selectedLineId?: string | null;
  onSelectLine?: (lineId: string | null) => void;
  /** Image loading hint (lazy by default; the editor loads eagerly). */
  loading?: 'lazy' | 'eager';
  onImageError?: () => void;
  /** Readers can refresh an expired frame or printed overlay without discarding the page's main drawing. */
  onSourceError?: () => void;
  /** Play the develop-in reveal when the render just landed (default true). */
  develop?: boolean;
  style?: React.CSSProperties;
  alt?: string;
  /** Called with the art's real width/height ratio once the image has loaded. */
  onAspectChange?: (aspect: number) => void;
  /** aria-hidden on the lettering (the reader supplies its own ordered transcript). */
  letteringAriaHidden?: boolean;
  /** Balloons not in the set render at opacity 0 (guided reading). Undefined = all visible. */
  visibleLineIds?: ReadonlySet<string>;
  /** Insert the reader's paper layer (.ds-reader-paper) between the art and the lettering. */
  paper?: boolean;
  /**
   * Readers: a page still waiting for its image shows the page box's own background (the reader's toned paper),
   * still, instead of the shimmer, which repaints the whole page every frame (background-position). The reader
   * animates transform and opacity only.
   */
  stillLoading?: boolean;
  /**
   * Variant pick: called with the page box's CSS width; return the best image URL for it (e.g.
   * `w => studio.urlFor(asset, { width: w })`). Falls back to `imageUrl`.
   */
  srcWidth?: (boxWidthPx: number) => string | undefined;
  /** Editing a translated edition: balloon geometry changes are reported with `{ lang }`. */
  editionLang?: string;
  /** Show the subtle "not translated yet" marker on fallback-language lines. */
  markUntranslated?: boolean;
  /** Multi-selection (primary first) for the page editor. */
  selectedLineIds?: readonly string[];
  onSelectionChange?: (ids: string[]) => void;
  /** Inline balloon text editor (controlled). */
  editingLineId?: string | null;
  onEditingChange?: (lineId: string | null) => void;
  /** Add mode: the next click on the page adds a line of this kind there. */
  addKind?: LineKind | null;
  onAddAt?: (kind: LineKind, point: { x: number; y: number }) => void;
  /** Long-press / right-click / Menu key on a balloon (editor): open its action menu. */
  onBalloonMenu?: (lineId: string, at: { x: number; y: number }) => void;
  /** Editing a translated edition: inline text edits (a `translation`, never a source `line`). */
  onEditionTextChange?: (lineId: string, text: string) => void;
  /** Wrap the art and lettering in a SafetyVeil at this rating, with the actions the host offers. */
  safety?: PageSafety;
  /**
   * A storage path's URL (another take or an image in a frame, an image overlay). Without it those pictures are not
   * fetched: such a frame shows empty and such an overlay is left out. The page's own drawing always uses `imageUrl`.
   * An image overlay is asked with `widthPx`, the CSS width it is drawn at (pick a variant, as `srcWidth` does).
   */
  urlForPath?: (path: string, widthPx?: number) => string | undefined;
  /** The editor: also draw guide-only overlays (print: false) and a dashed placeholder in an empty frame. */
  guides?: boolean;
  /**
   * The editor only (PE-INSPECT, the Layers eye: editor/layers/viewHidden): balloon line ids and overlay ids hidden in
   * this view — neither drawn nor hit-tested here. Readers and exports never pass it; nothing is saved.
   */
  viewHidden?: ReadonlySet<string>;
  /** Draw the page as drawn, without the comic's page design (its paper, margins, page number and words band). */
  plain?: boolean;
}

/** SafetyVeil wiring for a page or cover (the host decides which actions it can offer). */
export interface PageSafety {
  rating: ContentRating;
  onRedrawSafer?(): void;
  /**
   * What "Redraw safer" costs, already formatted for THIS user (board costFormat `cost.quote`: "≈ $0.07" on
   * their own key / admins, "≈2% of your usage" for governed users — never dollars for them).
   */
  redrawPrice?: string;
  onCheckAgain?(): void;
  onChangeRating?(): void;
}

/** The calm placeholder for art that isn't shown (withheld from readers, or blocked for everyone). */
export const WithheldArt: React.FC<{ label: string; detail?: string }> = ({ label, detail }) => (
  <div
    role="img"
    aria-label={label}
    data-testid="withheld-art"
    className="absolute inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden bg-[var(--ds-well-strong)] p-3 text-center"
  >
    <div className="min-w-0 max-w-full">
      <EyeOff className="mx-auto mb-1.5 h-5 w-5 text-[var(--ds-muted)]" aria-hidden />
      <p className="break-words text-[12.5px] font-medium leading-snug text-[var(--ds-ink)]">{label}</p>
      {detail && <p className="mt-0.5 break-words text-[11.5px] leading-snug text-[var(--ds-muted)]">{detail}</p>}
    </div>
  </div>
);

/** Fallback page width for geometry before the box has been measured (and in tests). */
const FALLBACK_WIDTH = 600;

/** Every stored picture's AssetRef by path (a variant maps to its picture), built once per doc object. */
const refIndex = new WeakMap<ComicDoc, Map<string, AssetRef>>();
const assetRefOf = (doc: ComicDoc, path: string): AssetRef | undefined => {
  let map = refIndex.get(doc);
  if (!map) {
    map = new Map<string, AssetRef>();
    const m = map;
    try {
      mapAssetRefs(doc, (a) => {
        if (a && typeof a.path === 'string' && !m.has(a.path)) m.set(a.path, a);
        for (const v of a?.variants || []) if (v && typeof v.path === 'string' && !m.has(v.path)) m.set(v.path, a);
        return a;
      });
    } catch {
      /* a partial doc: no verdicts known */
    }
    refIndex.set(doc, m);
  }
  return map.get(path);
};

/** The owner may be shown this picture (no verdict known, or not blocked). */
const servable = (doc: ComicDoc, path: string): boolean => {
  const ref = assetRefOf(doc, path);
  return !ref || canServeToOwner(ref);
};

const VEIL_RANK: Record<SafetyStatus, number> = { unchecked: 0, pass: 0, pending: 1, over_rating: 2, blocked: 3 };

/**
 * The verdict the veil shows for a composed page: the strictest among its drawing and the other pictures it draws (a
 * take rated above the comic inside a frame blurs the page as it would on its own).
 */
const veilAssetOf = (doc: ComicDoc, page: Page, composition: PageComposition, rating: ContentRating): AssetRef | undefined => {
  const drawing = page.render.asset;
  const paths = new Set<string>(composition.paths);
  for (const o of composition.overlays) if (o.layer.kind === 'image' && o.layer.src?.path) paths.add(o.layer.src.path);
  if (drawing?.path) paths.delete(drawing.path);
  let best = drawing;
  let bestRank = VEIL_RANK[safetyStatusOf(drawing?.safety, rating)];
  for (const path of paths) {
    const ref = assetRefOf(doc, path);
    if (!ref || !canServeToOwner(ref)) continue;
    const rank = VEIL_RANK[safetyStatusOf(ref.safety, rating)];
    const higher = rank === 2 && bestRank === 2 && ratingRank(ref.safety!.assessed!) > ratingRank(best!.safety!.assessed!);
    if (rank > bestRank || higher) {
      best = ref;
      bestRank = rank;
    }
  }
  return best;
};

/** A composed page's pictures wait until its box is within a viewport of the screen (loading="lazy"). */
const NEAR_MARGIN = '100%';

const clip = (text: string, max: number) => {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** A shaped panel's outline in a 100 by 100 box, and how far its slanted sides eat into the left and right (0..1). */
const sketchShape = (shape: CellShape | undefined): { d: string; left: number; right: number } | undefined => {
  if (shape?.kind === 'ellipse') return { d: 'M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50Z', left: 0.15, right: 0.15 };
  if (shape?.kind !== 'poly' || shape.pts.length < 6) return undefined;
  const xs = shape.pts.filter((_, i) => i % 2 === 0);
  const ys = shape.pts.filter((_, i) => i % 2 === 1);
  return {
    d: `M${xs.map((x, i) => `${x * 100} ${ys[i] * 100}`).join('L')}Z`,
    left: Math.max(0, ...xs.filter((x) => x < 0.5)),
    right: 1 - Math.min(1, ...xs.filter((x) => x >= 0.5))
  };
};

/** The planned page as a sketch: panel boxes with numbers and the first beat of each action. */
export const PlanSketch: React.FC<{ doc: ComicDoc; page: Page; width: number }> = ({ doc, page, width }) => {
  const boxes = panelBoxesFor(doc, page);
  // On a card in the grid the words are read, not only seen; smaller sketches keep the numbers.
  const fontPx = Math.max(width > 260 ? 11 : 9, Math.min(15, width * 0.024));
  if (!page.panels.length) {
    return (
      <div className="absolute inset-0 grid place-items-center p-4 text-center text-[12px] text-[var(--ds-muted)]">
        No panels planned for this page yet.
      </div>
    );
  }
  return (
    <div className="absolute inset-0" aria-label={`Page ${page.n} plan sketch`} role="img">
      {page.panels.map((panel, i) => {
        const box = boxes[i];
        if (!box) return null;
        const lines = panel.lines.filter((l) => l.text.trim());
        const said = width > 260 ? lines[0] : undefined;
        const shape = sketchShape(page.composition?.shapes?.[panel.id]);
        return (
          <div
            key={panel.id}
            className={cx('absolute overflow-hidden', !shape && 'rounded-[3px] border border-dashed border-[var(--ds-faint)] bg-[var(--ds-well)]')}
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
          >
            {shape && (
              <svg aria-hidden className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" data-testid="sketch-shape">
                <path d={shape.d} vectorEffect="non-scaling-stroke" strokeDasharray="3 3" className="fill-[var(--ds-well)] stroke-[var(--ds-faint)]" />
              </svg>
            )}
            <div
              className={cx('flex h-full flex-col gap-1 p-[6%]', shape && 'relative')}
              style={{ fontSize: fontPx, ...(shape ? { paddingLeft: `${(shape.left + 0.05) * 100}%`, paddingRight: `${(shape.right + 0.04) * 100}%` } : {}) }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="grid shrink-0 place-items-center rounded-full bg-[var(--ds-surface-strong)] font-semibold text-[var(--ds-ink)] shadow-sm"
                  style={{ width: fontPx * 1.7, height: fontPx * 1.7, fontSize: fontPx * 0.95 }}
                >
                  {panel.n}
                </span>
                <span className="truncate text-[0.85em] font-medium uppercase tracking-wide text-[var(--ds-muted)]">{SHOT_LABEL[panel.shot] || panel.shot}</span>
              </div>
              {width > 160 && panel.action && (
                <p className="line-clamp-4 leading-snug text-[var(--ds-ink)] opacity-80">{clip(panel.action, 140)}</p>
              )}
              {said ? (
                <p className="mt-auto line-clamp-2 leading-snug text-[var(--ds-muted)]" data-sketch-line="">
                  {said.kind !== 'caption' && said.kind !== 'sfx' && said.speakerId ? <span className="font-medium">{castName(doc, said.speakerId)}: </span> : null}
                  {said.kind === 'caption' || said.kind === 'sfx' ? clip(said.text, 90) : `“${clip(said.text, 90)}”`}
                  {lines.length > 1 ? ` +${lines.length - 1}` : ''}
                </p>
              ) : width > 220 && lines.length > 0 ? (
                <p className="mt-auto text-[0.85em] text-[var(--ds-muted)]">
                  {lines.length} {lines.length === 1 ? 'line' : 'lines'}
                </p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** fn-feel's `ready` for a page that just developed in (the vibration is throttled, so a batch buzzes once). */
const pageReady = (): void => {
  feel('ready');
};

export const ComicPageView: React.FC<ComicPageViewProps> = ({
  doc,
  page,
  imageUrl,
  editable = false,
  onBalloonChange,
  className,
  overlay,
  children,
  hideLettering,
  selectedLineId,
  onSelectLine,
  loading = 'lazy',
  onImageError,
  onSourceError,
  develop = true,
  style,
  alt,
  onAspectChange,
  letteringAriaHidden,
  visibleLineIds,
  paper,
  stillLoading,
  srcWidth,
  editionLang,
  markUntranslated,
  selectedLineIds,
  onSelectionChange,
  editingLineId,
  onEditingChange,
  addKind,
  onAddAt,
  onLetteringOps,
  onBalloonMenu,
  onEditionTextChange,
  safety,
  urlForPath,
  guides,
  viewHidden,
  plain
}) => {
  const [measureRef, size] = useElementSize<HTMLDivElement>();
  const elRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useCallback(
    (el: HTMLDivElement | null) => {
      elRef.current = el;
      measureRef(el);
    },
    [measureRef]
  );
  const [natural, setNatural] = useState<{ path: string; w: number; h: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [variantFailed, setVariantFailed] = useState<string | null>(null);
  const assetPath = page.render.asset?.path;
  // Frames or overlays to draw (undefined: the page renders exactly as before Ship 2).
  // An overlay the Layers eye hides is left out of this view's tree (the editor only; the page itself is unchanged).
  const shownPage = useMemo(
    () => (viewHidden?.size && page.layers?.some((l) => viewHidden.has(l.id)) ? { ...page, layers: page.layers.filter((l) => !viewHidden.has(l.id)) } : page),
    [page, viewHidden]
  );
  const composition = useMemo(() => (pageComposes(shownPage, { guides }) ? composePage(doc, shownPage, { guides }) : undefined), [doc, shownPage, guides]);
  const framed = composition?.mode === 'panels';
  // loading="lazy": a composed page's pictures (its drawing in frames, other takes, overlays) wait until the page is
  // near the screen, like a lazy <img>. Without IntersectionObserver (jsdom, old engines) they load at once.
  const lazyPictures = loading === 'lazy' && !!composition;
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!lazyPictures || near) return;
    const el = elRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setNear(true);
      },
      { rootMargin: NEAR_MARGIN }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [lazyPictures, near]);
  const picturesNow = !lazyPictures || near;
  // Effects draw once their drawings have loaded (lazily, once for the app): re-draw when they arrive.
  const [fxEpoch, setFxEpoch] = useState(0);
  const fxWaiting = !!composition && picturesNow && fxDrawingsPending(page);
  useEffect(() => {
    if (!fxWaiting) return;
    let live = true;
    void ensureFxDrawings(page).then((loaded) => {
      if (live && loaded) setFxEpoch((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [fxWaiting, page]);
  // Adopt the real pixel ratio once the image is known (models snap to their nearest supported aspect). A page shown in
  // its frames has the book's aspect, whatever shape the drawing came back in.
  const naturalAspect = !framed && natural && natural.path === assetPath && natural.w > 0 && natural.h > 0 ? natural.w / natural.h : 0;
  const aspect = naturalAspect || pageAspectOf(doc, page);
  // The page design's plate (null: the page as drawn). The art and its balloons fill the plate's live rect. A page not
  // drawn yet has no picture for a page number to stand on (it would cover the plan's own words), only a design's margins.
  const plate = usePagePlate(doc, page, aspect, !editable && !guides && !plain && (!!assetPath || framed || !!designOf(doc)));
  const fit = plate ? fitPlate(plate, size.width || FALLBACK_WIDTH, size.height || (size.width || FALLBACK_WIDTH) / plate.aspect) : null;
  const width = fit ? fit.liveW : size.width || FALLBACK_WIDTH;
  const height = fit ? fit.liveH : size.height || width / aspect;
  const artBoxWidth = size.width > 0 ? (fit ? fit.liveW : size.width) : 0;
  const letterPage = useMemo(() => (plate ? withoutBandLines(page, plate.routed) : page), [plate, page]);
  // In frames the drawing is shown enlarged: pick the variant for the most zoomed frame (at most 4×).
  const zoom = framed ? Math.min(4, Math.max(1, ...composition!.pieces.filter((p) => p.raster && p.src).map((p) => p.dst.w / p.src!.w))) : 1;
  // Variant pick from the real box width (only once measured; the plain URL until then).
  // A variant that fails to load falls back to the original image (never to the sketch while the
  // original is fine).
  const pickedUrl = srcWidth && artBoxWidth > 0 ? srcWidth(framed ? Math.round(artBoxWidth * zoom) : artBoxWidth) : undefined;
  // A picture already on screen keeps its own link while a newer one for the same file is on its way.
  const held = useHeldUrl(assetPath, pickedUrl && variantFailed !== pickedUrl ? pickedUrl : imageUrl);
  const [, redraw] = useState(0);
  const src = held.src;
  // Frames that show only other pictures need no drawing.
  const needsDrawing = !framed || composition!.pieces.some((p) => p.raster && !p.empty);
  const showImage = needsDrawing ? !!src && failed !== src : true;
  const waitingForUrl = needsDrawing && !src && !!assetPath;
  const lettering = doc.format.lettering === 'overlay' && showImage && !hideLettering;
  // Where the pictures come from: nothing until the page is near (lazy); a picture the owner may not be served is
  // never asked for (its frame shows empty, its overlay is left out).
  const overlayWidth = artBoxWidth > 0 ? Math.round(artBoxWidth) : undefined;
  const resolve = useMemo<ComposeResolve>(
    () =>
      picturesNow
        ? {
            rasterUrl: src,
            ...(urlForPath
              ? { urlForPath: (path: string, widthPx?: number) => (!servable(doc, path) ? undefined : widthPx ? urlForPath(path, widthPx) : urlForPath(path)) }
              : {}),
            ...(overlayWidth ? { widthPx: overlayWidth } : {})
          }
        : { libUrl: () => undefined },
    [picturesNow, src, urlForPath, doc, overlayWidth]
  );
  const scene = useMemo(
    () => (composition && showImage ? composeScene(doc, page, { guides, composition, resolve }) : undefined),
    // fxEpoch: the effect drawings arrived, draw the effects again.
    [composition, showImage, doc, page, guides, resolve, fxEpoch]
  );
  const veilAsset = useMemo(
    () => (safety && composition ? veilAssetOf(doc, page, composition, safety.rating) : page.render.asset),
    [safety, composition, doc, page]
  );
  const description = page.readerAlt || page.summary;
  const pageLabel = alt || `Page ${page.n}${description ? ` — ${description}` : ''}`;
  const onDrawingError = () => {
    if (held.failed()) {
      redraw((n) => n + 1);
      return;
    }
    if (pickedUrl && src === pickedUrl && pickedUrl !== imageUrl) {
      setVariantFailed(pickedUrl);
      return;
    }
    setFailed(src || null);
    onImageError?.();
  };
  // Public snapshots mark art they withhold; a blocked image is never signed, so never wait for it.
  const withheld = !!page.render.withheld;
  const blocked = !withheld && !safety && !!page.render.asset && !canServeToOwner(page.render.asset);

  const img = showImage && !framed ? (
    <img
      src={src}
      alt={pageLabel}
      loading={loading}
      decoding="async"
      draggable={false}
      className="absolute inset-0 h-full w-full select-none object-contain"
      onLoad={(e) => {
        const el = e.currentTarget;
        held.loaded(el);
        if (assetPath && el.naturalWidth > 0 && el.naturalHeight > 0) {
          setNatural({ path: assetPath, w: el.naturalWidth, h: el.naturalHeight });
          onAspectChange?.(el.naturalWidth / el.naturalHeight);
        }
      }}
      onError={onDrawingError}
    />
  ) : null;

  if (withheld || blocked) {
    return (
      <div
        ref={boxRef}
        data-testid="comic-page"
        data-page-id={page.id}
        data-withheld={withheld ? page.render.withheld : 'blocked'}
        className={cx('relative w-full overflow-hidden bg-white', className)}
        style={{ aspectRatio: String(plate?.aspect ?? aspect), ...style }}
      >
        <WithheldArt
          label={withheld ? `Page ${page.n} isn’t available right now` : 'Image withheld'}
          detail={withheld ? undefined : 'This take didn’t fit the content rules.'}
        />
        {children}
        {overlay}
      </div>
    );
  }

  // A page just drawn develops in once on this surface (fn-feel's `ready`: one glow pass and, on Android, 10-30-10). The
  // reader passes develop={false}, so a moment never plays there.
  const once = assetPath ? `page:${assetPath}` : undefined;
  const art = (
    <>
      {showImage && framed && scene ? (
        // The page in its frames: one SVG (paper, frames, borders, overlays), the page image itself.
        <div className="absolute inset-0">
          <ImageDevelop key={assetPath || src || page.id} active={develop && isFreshRender(page.render)} once={once} onDevelop={pageReady} className="h-full w-full" rounded="rounded-none">
            <ComposedArt scene={scene} label={pageLabel} onImageError={(url) => url === src ? onDrawingError() : onSourceError?.()} />
          </ImageDevelop>
        </div>
      ) : showImage ? (
        // Keyed by asset: a new render remounts (and develops in when it just landed); the
        // wrapper never changes shape as time passes, so the image is never re-created.
        <div className="absolute inset-0">
          <ImageDevelop key={assetPath || src} active={develop && isFreshRender(page.render)} once={once} onDevelop={pageReady} className="h-full w-full" rounded="rounded-none">
            {img}
          </ImageDevelop>
        </div>
      ) : waitingForUrl && failed === null ? (
        <div data-reader-art-loading="" className={stillLoading ? 'absolute inset-0' : 'studio-shimmer absolute inset-0'} aria-label="Loading page image" role="img" />
      ) : (
        <div className="absolute inset-0 bg-[var(--ds-surface-strong)]">
          <PlanSketch doc={doc} page={page} width={width} />
          {failed && (
            <p className="absolute inset-x-2 bottom-2 rounded-lg bg-[var(--ds-surface-strong)] px-2 py-1 text-center text-[11px] text-[var(--ds-muted)] shadow-sm">
              Couldn’t load this image — it will retry with a fresh link.
            </p>
          )}
        </div>
      )}
      {showImage && !framed && scene && <ComposedArt scene={scene} onImageError={onSourceError} />}
      {paper && showImage && <div className="ds-reader-paper pointer-events-none absolute inset-0" aria-hidden data-testid="reader-paper" />}
      {lettering && (
        <BalloonLayer
          doc={doc}
          page={letterPage}
          pageWidth={width}
          pageHeight={height}
          aspect={aspect}
          editable={editable}
          onBalloonChange={onBalloonChange}
          onOps={onLetteringOps}
          selectedLineId={selectedLineId}
          onSelectLine={onSelectLine}
          selectedLineIds={selectedLineIds}
          onSelectionChange={onSelectionChange}
          ariaHidden={letteringAriaHidden}
          visibleLineIds={visibleLineIds}
          viewHidden={viewHidden}
          editionLang={editionLang}
          markUntranslated={markUntranslated}
          editingLineId={editingLineId}
          onEditingChange={onEditingChange}
          addKind={addKind}
          onAddAt={onAddAt}
          onBalloonMenu={onBalloonMenu}
          onEditionTextChange={onEditionTextChange}
        />
      )}
    </>
  );

  // On a plate: paper under the page, the page in the live rect, the furniture and the words band over the paper.
  const body =
    plate && fit ? (
      <div className="absolute" data-testid="page-plate" data-design={plate.design.id} style={{ left: fit.x, top: fit.y, width: fit.w, height: fit.h }}>
        <PlateLayer plate={plate} part="paper" />
        <div
          className="absolute"
          data-testid="page-live"
          style={{ left: `${plate.live.x * 100}%`, top: `${plate.live.y * 100}%`, width: `${plate.live.w * 100}%`, height: `${plate.live.h * 100}%` }}
        >
          {art}
          {children}
        </div>
        <PlateLayer plate={plate} part="furniture" />
        {showImage && !hideLettering && <PlateLayer plate={plate} part="words" ariaHidden={letteringAriaHidden} visibleLineIds={visibleLineIds} />}
      </div>
    ) : (
      art
    );

  return (
    <div
      ref={boxRef}
      data-testid="comic-page"
      data-page-id={page.id}
      className={cx('relative w-full overflow-hidden bg-white', className)}
      style={{ aspectRatio: String(plate?.aspect ?? aspect), ...style }}
    >
      {safety ? (
        // The veil wraps the art AND its lettering (a blurred page must not keep crisp balloons on top).
        <div className="absolute inset-0" data-testid="page-veil">
          <SafetyVeil asset={veilAsset} rating={safety.rating} onRedrawSafer={safety.onRedrawSafer} redrawPrice={safety.redrawPrice} onCheckAgain={safety.onCheckAgain} onChangeRating={safety.onChangeRating}>
            {body}
          </SafetyVeil>
        </div>
      ) : (
        body
      )}
      {/* Extra layers are in the page's own coordinates: on a plate they sit in its live rect (above). */}
      {!plate && children}
      {overlay}
    </div>
  );
};

export interface ComicCoverViewProps {
  /** The (localized) doc: the overlay title is drawn in its language. */
  doc: ComicDoc;
  imageUrl?: string;
  srcWidth?: (boxWidthPx: number) => string | undefined;
  className?: string;
  style?: React.CSSProperties;
  alt?: string;
  loading?: 'lazy' | 'eager';
  onImageError?: () => void;
  /** The reader's paper layer between the art and the title. */
  paper?: boolean;
  safety?: PageSafety;
  /** Status layer drawn over the cover. */
  overlay?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * The cover as it reads: the art at its real aspect (object-contain), the overlay title and tagline set by
 * software when the cover is textless (`cover.lettering === 'overlay'`; CoverTitleLayer draws nothing for
 * a painted title), the SafetyVeil, and the withheld placeholder.
 */
export const ComicCoverView: React.FC<ComicCoverViewProps> = ({ doc, imageUrl, srcWidth, className, style, alt, loading = 'lazy', onImageError, paper, safety, overlay, children }) => {
  const [boxRef, size] = useElementSize<HTMLDivElement>();
  const [failed, setFailed] = useState<string | null>(null);
  const [variantFailed, setVariantFailed] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ path: string; aspect: number } | null>(null);
  const render = doc.cover.render;
  const assetPath = render.asset?.path;
  const known = render.asset?.w && render.asset?.h ? render.asset.w / render.asset.h : 0;
  const aspect = (natural && natural.path === assetPath ? natural.aspect : 0) || known || pageAspectOf(doc, { render });
  const pickedUrl = srcWidth && size.width > 0 ? srcWidth(size.width) : undefined;
  const held = useHeldUrl(assetPath, pickedUrl && variantFailed !== pickedUrl ? pickedUrl : imageUrl);
  const [, redraw] = useState(0);
  const src = held.src;
  const showImage = !!src && failed !== src;
  const withheld = !!render.withheld;
  const blocked = !withheld && !safety && !!render.asset && !canServeToOwner(render.asset);
  const title = doc.brief?.title || 'Untitled comic';

  const art = (
    <>
      {showImage ? (
        <img
          src={src}
          alt={alt || `Cover of ${title}`}
          loading={loading}
          decoding="async"
          draggable={false}
          className="absolute inset-0 h-full w-full select-none object-contain"
          onLoad={(e) => {
            const el = e.currentTarget;
            held.loaded(el);
            if (assetPath && el.naturalWidth > 0 && el.naturalHeight > 0) setNatural({ path: assetPath, aspect: el.naturalWidth / el.naturalHeight });
          }}
          onError={() => {
            if (held.failed()) {
              redraw((n) => n + 1);
              return;
            }
            if (pickedUrl && src === pickedUrl && pickedUrl !== imageUrl) {
              setVariantFailed(pickedUrl);
              return;
            }
            setFailed(src || null);
            onImageError?.();
          }}
        />
      ) : assetPath && failed === null ? (
        <div className="studio-shimmer absolute inset-0" role="img" aria-label="Loading cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-[var(--ds-surface-strong)] p-3 text-center text-[12px] text-[var(--ds-muted)]">
          {failed ? 'Couldn’t load the cover — it will retry with a fresh link.' : 'No cover drawn yet.'}
        </div>
      )}
      {paper && showImage && <div className="ds-reader-paper pointer-events-none absolute inset-0" aria-hidden />}
      {showImage && <CoverTitleLayer doc={doc} aspect={aspect} />}
    </>
  );

  return (
    <div
      ref={boxRef}
      data-testid="comic-cover"
      data-withheld={withheld ? render.withheld : blocked ? 'blocked' : undefined}
      className={cx('relative w-full overflow-hidden bg-white', className)}
      style={{ aspectRatio: String(aspect), ...style }}
    >
      {withheld || blocked ? (
        <WithheldArt label={withheld ? 'The cover isn’t available right now' : 'Image withheld'} detail={withheld ? undefined : 'This take didn’t fit the content rules.'} />
      ) : safety ? (
        <div className="absolute inset-0">
          <SafetyVeil asset={render.asset} rating={safety.rating} onRedrawSafer={safety.onRedrawSafer} redrawPrice={safety.redrawPrice} onCheckAgain={safety.onCheckAgain} onChangeRating={safety.onChangeRating}>
            {art}
          </SafetyVeil>
        </div>
      ) : (
        art
      )}
      {children}
      {overlay}
    </div>
  );
};
