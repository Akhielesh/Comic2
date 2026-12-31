// Lettering style gallery (lettering.md §4, §7.3; declutter DX-0). Each style is a picture drawn by the real engine
// (planLettering → svgMarkup): a caption, a speech balloon and a shout, the kinds where the styles differ most, so the
// picture is exact and costs nothing. A tile shows the style's name; its blurb is the tile's hint (the native title
// and the accessible description), never printed. Two views:
//   grid   ds/PresetGrid + PresetTile (Style › Lettering, the page editor's side panel, the Pro inspector's empty
//          state): the drawing fills a 4:3 art box; columns follow the container (presetColumns: 2 to 8);
//          the arrow keys move and choose (radio semantics);
//   chips  the Easy balloon panel's one row (56 px drawings, 12 px names never cut).
// The honest states: a style id this build does not list is the first tile ("Custom style", drawn by the engine's
// fallback), chosen; a Pro style the Director set while people cannot pick Pro styles is the first tile, drawn and
// chosen, its hint saying so (switching away drops it from the grid; Undo brings it back); `disabled` (a translated
// edition) still shows the styles, but no tile can be chosen.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { createEmptyDoc, type Balloon, type ComicDoc, type Line, type Page } from '../../../shared/comic/doc';
import { dirOf } from '../../../shared/comic/languages';
import { planLettering, type LetterPlan, type Measure } from '../../../shared/comic/lettering/layout';
import { fontsForDoc } from '../../../shared/comic/lettering/fonts';
import { LETTERING_PRESETS, LETTERING_PRESET_IDS, type LetteringPresetId, type LetterStylePatch } from '../../../shared/comic/lettering/style';
import { PresetGrid, type PresetOption } from '../../ds/PresetGrid';
import { FOCUS_RING, RADIUS_CONTROL, RADIUS_PILL } from '../../chat/studioDesign';
import { letteringNodes, planOutline } from './svgMarkup';
import { svgNodeToReact } from './LetteringSvg';
import { useLetteringFontsReady } from './useLetteringFontsReady';
import { planLetteringCached } from './useLetterPlans';
import { cx, useElementSize } from '../board/ui';
import { proFieldsWritable, proLooks } from '../editor/inspector/proSwitch';
import { applyOps } from '../../../shared/comic/ops';
import { canServeToOwner, effectiveRating, safetyStatusOf, type ContentRating } from '../../../shared/comic/safety';
import { LetteringSvg } from './LetteringSvg';
import { presetOps } from './styleOps';

const PREVIEW_ASPECT = 1.6;
/** The sample page's aspect (width / height): what a test plans the sample with. */
export const PRESET_PREVIEW_ASPECT = PREVIEW_ASPECT;

/** The name a style id this build does not list is shown under (never the raw id). */
export const CUSTOM_STYLE_NAME = 'Custom style';
/** The hint of a style a newer version of the app (or an older comic) set: it stays until another is picked. */
export const CUSTOM_STYLE_HINT = 'A lettering style this version of the app does not list. Pick another style to change it; Undo brings it back.';
/** The hint of a Pro style the Director chose while people pick from the base styles only (liveturn LET-3). */
export const DIRECTOR_STYLE_HINT = 'Chosen by the Director. Pick another style to change it; Undo brings it back.';
/** A translated edition: the styles are shown, disabled, with this one line (page editor and Pro inspector). */
export const EDITION_LETTERING_NOTE = 'The lettering style belongs to the original language. Switch to it to change the style.';
/**
 * Every whole-comic style pick: one labelled undo entry, and a run of picks within the undo window (arrowing through
 * the grid) folds into that one entry (useUndo's coalesce key).
 */
export const LETTERING_STYLE_UNDO = { label: 'Change lettering style', coalesce: 'lettering-style' } as const;

/**
 * The sample lines, one of each kind the styles differ most on, at pinned positions (page fractions) packed so the
 * three fill a 4:3 tile at the largest size: the caption across the top (wide enough that no style breaks the word),
 * the shout under it and the speech balloon beside the shout (two lines each, the tail pointing down). The drawing is
 * cropped to the lettering, so only how tightly the three sit matters, not where on the page they are.
 */
const SAMPLE_LINES: Line[] = [
  { id: 'pv_caption', kind: 'caption', text: 'Meanwhile…' },
  { id: 'pv_speech', kind: 'speech', text: 'Hi there!' },
  { id: 'pv_shout', kind: 'shout', text: 'Look out!' }
];
const SAMPLE_BALLOONS: Balloon[] = [
  { lineId: 'pv_caption', x: 0.02, y: 0.02, w: 0.17, pinned: true },
  { lineId: 'pv_speech', x: 0.185, y: 0.14, w: 0.09, tailX: 0.21, tailY: 0.33, pinned: true },
  { lineId: 'pv_shout', x: 0.02, y: 0.165, w: 0.11, pinned: true }
];
/** Right-to-left: the reader starts at the right, so the sample mirrors (positions and tail). */
const mirrored = (b: Balloon): Balloon => ({
  ...b,
  x: Math.round((1 - b.x - b.w) * 1000) / 1000,
  ...(b.tailX !== undefined ? { tailX: Math.round((1 - b.tailX) * 1000) / 1000 } : {})
});

/** A tiny doc with one panel and sample lines, lettered with `presetId` (+ optional base patch). */
export function previewDoc(presetId: LetteringPresetId, opts: { lang?: string; base?: LetterStylePatch; lines?: Line[]; balloons?: Balloon[] } = {}): { doc: ComicDoc; page: Page } {
  const doc = createEmptyDoc('lettering-preview', 'Preview', 0);
  const lang = opts.lang || 'en';
  doc.format = { ...doc.format, language: lang, lettering: 'overlay' };
  doc.letterStyle = { presetId, ...(opts.base ? { base: opts.base } : {}) };
  const lines: Line[] = opts.lines ?? SAMPLE_LINES.map((l) => ({ ...l }));
  const rtl = dirOf(lang) === 'rtl';
  const balloons: Balloon[] = opts.balloons ?? SAMPLE_BALLOONS.map((b) => (rtl ? mirrored(b) : { ...b }));
  const page: Page = {
    id: 'pv_page',
    n: 1,
    summary: '',
    layout: 'Row 1: one wide panel.',
    panels: [{ id: 'pv_panel', n: 1, size: 'wide', shot: 'medium', action: '', castIds: [], lines }],
    render: { status: 'none', history: [] },
    balloons
  };
  doc.pages = [page];
  return { doc, page };
}

/**
 * Plans drawn inside a viewBox cropped to their outlines (thumbnails, font previews). `fill`: the drawing takes the
 * whole box it sits in, scaled to fit (a style tile's art); otherwise it is `height` px tall at its own width.
 */
export const PlansPreview: React.FC<{ plans: LetterPlan[]; height?: number; fill?: boolean; className?: string; label?: string }> = ({ plans, height = 44, fill = false, className, label }) => {
  // Unique per instance: every preview uses the same sample line ids, and a translucent preset's mask
  // id must not collide with another preview's (or another gallery's) on the same screen.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const nodes = useMemo(() => letteringNodes(plans, { aspect: PREVIEW_ASPECT, idPrefix: `pv${uid}` }), [plans, uid]);
  if (!plans.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of plans) {
    const o = planOutline(p);
    x0 = Math.min(x0, o.x);
    y0 = Math.min(y0, o.y);
    x1 = Math.max(x1, o.x + o.w);
    // A filled tile crops to the tail's real tip (the drawing as large as the box allows); the strip previews keep
    // their room below any tail or thought trail.
    if (fill && p.tip && !p.geometry.bubbles.length) {
      x0 = Math.min(x0, p.tip.x);
      x1 = Math.max(x1, p.tip.x);
      y1 = Math.max(y1, o.y + o.h, p.tip.y);
    } else y1 = Math.max(y1, o.y + o.h + (p.geometry.tail || p.geometry.bubbles.length ? 40 : 0));
  }
  const pad = fill ? 8 : 14;
  const vb = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  return (
    <svg
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      height={fill ? '100%' : height}
      width={fill ? '100%' : (height * vb.w) / vb.h}
      preserveAspectRatio={fill ? 'xMidYMid meet' : undefined}
      textRendering="geometricPrecision" // see LetteringSvg
      className={cx(fill ? 'block' : 'max-w-full', className)}
      role="img"
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {nodes.map((n, i) => svgNodeToReact(n, i))}
    </svg>
  );
};

const usePresetPlans = (lang: string, measure: Measure, ids: readonly LetteringPresetId[]) =>
  useMemo(() => {
    const out = new Map<LetteringPresetId, LetterPlan[]>();
    for (const id of ids) {
      const { doc, page } = previewDoc(id, { lang });
      out.set(id, planLettering(doc, page, PREVIEW_ASPECT, measure));
    }
    return out;
  }, [lang, measure, ids]);

/** Every face the gallery draws, in ONE batch (a face per tile would re-plan every tile as each one lands). */
const ALL_PRESET_FONTS = (lang: string, ids: readonly LetteringPresetId[] = LETTERING_PRESET_IDS) => [...new Set(ids.flatMap((id) => fontsForDoc(previewDoc(id, { lang }).doc)))];

type ProLookRow = { id: string; name: string; blurb: string };
/** A style's name and blurb: a base style, else a Pro style (PE-LETTER's 16), else a style this build does not list. */
const lookOf = (id: LetteringPresetId, pro: readonly ProLookRow[]): { name: string; blurb: string } =>
  (Object.prototype.hasOwnProperty.call(LETTERING_PRESETS, id) ? LETTERING_PRESETS[id] : undefined) ?? pro.find((p) => p.id === id) ?? { name: CUSTOM_STYLE_NAME, blurb: CUSTOM_STYLE_HINT };

// ── This page's own lines (VIS-5 try-on; docs/features/direct.md § Words) ─────────────────────────────────────────

/** A comic page to letter instead of the built-in sample: its own lines and balloons, over a small copy of its art. */
export interface LetteringSample {
  doc: ComicDoc;
  page: Page;
  /** The page's art (absent: paper only, e.g. a page not drawn yet or art the comic's rating keeps veiled). */
  artUrl?: string;
  /** The page's width / height. */
  aspect: number;
}

/** This page as a sample: its art only when the owner may see it unveiled at the comic's rating (else paper). */
export const pageSampleOf = (
  studio: { urlFor: (path: string, opts?: { width?: number }) => string | undefined; caps?: { ratingCeiling?: ContentRating } | null },
  doc: ComicDoc,
  page: Page
): LetteringSample => {
  const asset = page.render.status === 'ready' ? page.render.asset : undefined;
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const status = asset ? safetyStatusOf(asset.safety, rating) : null;
  const url = asset?.path && canServeToOwner(asset) && status !== 'over_rating' && status !== 'blocked' ? studio.urlFor(asset.path, { width: 480 }) : undefined;
  const aspect = asset?.w && asset?.h ? asset.w / asset.h : 2 / 3;
  return { doc, page, aspect, ...(url ? { artUrl: url } : {}) };
};

/** The sample's comic with this style picked exactly as a tap picks it (presetOps), on this one page only. */
export const sampleDocFor = (sample: Pick<LetteringSample, 'doc' | 'page'>, id: LetteringPresetId): ComicDoc =>
  applyOps({ ...sample.doc, pages: [sample.page] }, presetOps(id));

/** Becomes true once the element has been in view (no IntersectionObserver: at once). Plans only what is seen. */
const useSeen = (ref: React.RefObject<Element | null>): boolean => {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, ref]);
  return seen;
};

/**
 * This page lettered in one style, over its art: the gallery's tiles and the Words tab's "This page" both draw it. Planned
 * through the studio's plans cache (keyed by what lettering reads), so an edit elsewhere in the comic — another page, the
 * cast, a setting — hands back the same plans instead of lettering eight styles again.
 */
export const SampleArt: React.FC<{ sample: LetteringSample; id: LetteringPresetId; measure: Measure; className?: string; label?: string }> = ({ sample, id, measure, className, label }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useSeen(ref);
  const plans = useMemo(() => {
    if (!seen) return [];
    const doc = sampleDocFor(sample, id);
    return planLetteringCached(doc, doc.pages[0] ?? sample.page, sample.aspect, measure);
  }, [seen, sample, id, measure]);
  return (
    <span ref={ref} className={cx('flex h-full w-full items-center justify-center bg-[var(--ds-reader-paper-back)]', className)} data-sample-style={id} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="relative block h-full max-w-full overflow-hidden" style={{ aspectRatio: String(sample.aspect) }}>
        {sample.artUrl ? <img src={sample.artUrl} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full select-none object-cover" /> : null}
        <LetteringSvg plans={plans} aspect={sample.aspect} ariaHidden />
      </span>
    </span>
  );
};

/** The faces this page needs in every offered style (one batch, like the built-in sample's). */
const sampleFonts = (sample: LetteringSample, ids: readonly LetteringPresetId[]) => [...new Set(ids.flatMap((id) => fontsForDoc(sampleDocFor(sample, id))))];

/** Hold (touch, 350 ms), hover (fine pointers, 300 ms) or Space on a tile previews its style; letting go reverts. */
const HOLD_MS = 350;
const HOVER_MS = 300;

/**
 * Columns by the container's width (PresetGrid's Up / Down step a row of this many). Four or eight on a wide screen: the
 * styles come in eights, so the last row is always full.
 */
export const presetColumns = (width: number): number => (width < 400 ? 2 : width < 640 ? 3 : width < 1400 ? 4 : 8);

export interface PresetGalleryProps {
  /** The comic's style id (at runtime possibly a Pro id or one a newer build stored). */
  value: LetteringPresetId;
  onChange(id: LetteringPresetId): void;
  variant?: 'chips' | 'grid';
  /** Lettering language (previews use its script faces and reading direction). */
  lang?: string;
  /** Pro Edit: also offer the Pro styles (8 → 24) — only while Pro fields are writable. */
  pro?: boolean;
  /** Shown but not choosable (a translated edition: the style belongs to the original language). */
  disabled?: boolean;
  /** VIS-5: letter this page (its own lines and balloons over its art) instead of the built-in sample. */
  sample?: LetteringSample;
  /** With `sample`: each tile takes the page's own shape, so the page fills it (a wide place; the panels keep 4:3). */
  wholePage?: boolean;
  /** VIS-5: press and hold, hover or Space shows a style (no op); null when let go. */
  onPreview?(id: LetteringPresetId | null): void;
  /** Only these styles (the big-picture Words tab's four cards); the comic's own style stays first when not among them. */
  only?: readonly LetteringPresetId[];
}

const NO_IDS: readonly LetteringPresetId[] = [];

/**
 * The try-on gestures, on the gallery's own element (event delegation: the tiles are PresetGrid's radios, in `ids`
 * order). Touch or pen: hold 350 ms shows the style, letting go reverts it and the hold never counts as a tap. Mouse:
 * resting 300 ms on a tile shows it, leaving reverts. Keyboard: Space held on a tile shows it (Enter and the arrow keys
 * still choose). Nothing here sends an op; no timer outlives the gesture.
 */
function usePreviewGestures(ids: readonly LetteringPresetId[], onPreview: ((id: LetteringPresetId | null) => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = useRef<LetteringPresetId | null>(null);
  const swallowClick = useRef(false);
  const latest = useRef(onPreview);
  latest.current = onPreview;
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = (id: LetteringPresetId | null) => {
    if (shown.current === id) return;
    shown.current = id;
    latest.current?.(id);
  };
  useEffect(() => () => {
    clear();
    if (shown.current) latest.current?.(null);
  }, []);
  if (!onPreview) return {};
  const idOf = (target: EventTarget | null, root: HTMLElement): LetteringPresetId | null => {
    const tile = (target as HTMLElement | null)?.closest?.('[role="radio"]');
    if (!tile || !root.contains(tile)) return null;
    const i = Array.from(root.querySelectorAll('[role="radio"]')).indexOf(tile);
    return i >= 0 ? (ids[i] ?? null) : null;
  };
  const end = () => {
    clear();
    if (shown.current) {
      show(null);
      return true;
    }
    return false;
  };
  return {
    onPointerDownCapture: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') return;
      const id = idOf(e.target, e.currentTarget);
      clear();
      if (!id) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        swallowClick.current = true;
        show(id);
      }, HOLD_MS);
    },
    onPointerUpCapture: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'mouse') end();
    },
    onPointerCancelCapture: () => {
      swallowClick.current = false;
      end();
    },
    onPointerOverCapture: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'mouse') return;
      const id = idOf(e.target, e.currentTarget);
      clear();
      if (!id) {
        show(null);
        return;
      }
      if (shown.current) show(id);
      else timer.current = setTimeout(() => {
        timer.current = null;
        show(id);
      }, HOVER_MS);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') end();
    },
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      // A hold showed the style: letting go reverts it, and it is not a tap.
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onKeyDownCapture: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key !== ' ') return;
      const id = idOf(e.target, e.currentTarget);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      show(id);
    },
    onKeyUpCapture: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      end();
    },
    onBlurCapture: () => {
      end();
    }
  };
}

export const PresetGallery: React.FC<PresetGalleryProps> = ({ value, onChange, variant = 'grid', lang = 'en', pro, disabled = false, sample, wholePage = false, onPreview, only }) => {
  const writable = proFieldsWritable();
  const withPro = !!pro && writable;
  const allPro = useMemo(() => proLooks(), []);
  const offered = useMemo<readonly LetteringPresetId[]>(
    () => only ?? [...LETTERING_PRESET_IDS, ...((withPro ? allPro.map((l) => l.id) : []) as unknown as LetteringPresetId[])],
    [withPro, allPro, only]
  );
  // The comic's own style when the list does not hold it (a Pro style set for it, or one this build does not know):
  // first, drawn and chosen, so the grid never shows nothing chosen. Gone from the list once another is picked.
  const ids = useMemo<readonly LetteringPresetId[]>(() => (offered.includes(value) ? offered : [value, ...offered]), [offered, value]);
  const fonts = useMemo(() => (sample ? sampleFonts(sample, ids) : ALL_PRESET_FONTS(lang, ids)), [lang, ids, sample]);
  const preview = usePreviewGestures(ids, disabled ? undefined : onPreview);
  const { measure } = useLetteringFontsReady(fonts, { weights: [400, 500, 600, 700, 800] });
  const plans = usePresetPlans(lang, measure, sample ? NO_IDS : ids);
  const [sizeRef, size] = useElementSize<HTMLDivElement>();
  const hintId = useId();
  // A right-to-left sample starts at the top right (its caption sits there), so the chosen check takes the top-left
  // corner, which that sample leaves empty (a left-to-right sample leaves the top right empty).
  const rtl = dirOf(lang) === 'rtl';

  // A Pro style people cannot pick yet is one the Director chose: its hint says so (and how to change it).
  const hintOf = (id: LetteringPresetId): string => (!writable && !offered.includes(id) && allPro.some((p) => p.id === id) ? DIRECTOR_STYLE_HINT : lookOf(id, allPro).blurb);
  const pick = (id: LetteringPresetId) => {
    if (!disabled && id !== value) onChange(id);
  };

  if (variant === 'chips') {
    return (
      <div role="radiogroup" aria-label="Lettering style" aria-disabled={disabled || undefined} className="-mx-1 flex gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:thin]" {...preview}>
        {ids.map((id, i) => {
          const look = lookOf(id, allPro);
          const hint = hintOf(id);
          const on = value === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-describedby={hint ? `${hintId}-${i}` : undefined}
              title={hint || undefined}
              disabled={disabled}
              onClick={() => pick(id)}
              className={cx(
                'relative flex min-h-[44px] min-w-[6.5rem] shrink-0 flex-col items-center gap-1 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-1.5 hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50',
                RADIUS_CONTROL,
                FOCUS_RING,
                on && 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]'
              )}
            >
              <span className={cx('grid h-16 w-full place-items-center overflow-hidden bg-[var(--ds-reader-paper-back)] px-1', RADIUS_PILL)}>
                {sample ? <SampleArt sample={sample} id={id} measure={measure} /> : <PlansPreview plans={plans.get(id) || []} height={56} />}
              </span>
              <span data-slot="preset-chip-name" className="px-0.5 text-[12px] font-medium leading-4 text-[var(--ds-ink)]">
                {look.name}
              </span>
              {on && (
                <span aria-hidden="true" data-slot="preset-chip-check" className={`absolute ${rtl ? 'left-1' : 'right-1'} top-1 inline-flex size-4 items-center justify-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] [&_svg]:size-2.5`}>
                  <Check strokeWidth={3} />
                </span>
              )}
              {hint ? (
                <span id={`${hintId}-${i}`} hidden>
                  {hint}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  const options: PresetOption<LetteringPresetId>[] = ids.map((id) => ({
    value: id,
    label: lookOf(id, allPro).name,
    hint: hintOf(id),
    ...(rtl ? { checkSide: 'left' as const } : {}),
    disabled,
    art: sample ? (
      <SampleArt sample={sample} id={id} measure={measure} className={wholePage ? undefined : 'p-1'} />
    ) : (
      <span className="block h-full w-full bg-[var(--ds-reader-paper-back)] p-1.5">
        <PlansPreview plans={plans.get(id) || []} fill />
      </span>
    )
  }));
  return (
    // Columns follow the CONTAINER, not the window (a 320 px side sheet on a landscape phone, a wide aside or tab).
    <div ref={sizeRef} className="min-w-0" {...preview}>
      <PresetGrid<LetteringPresetId> label="Lettering style" options={options} value={value} onChange={pick} columns={presetColumns(size.width)} aspect={wholePage && sample ? String(sample.aspect) : '4 / 3'} />
    </div>
  );
};

export default PresetGallery;
