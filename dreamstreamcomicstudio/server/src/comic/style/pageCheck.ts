// Same hand on every page (style-from-drawings.md § Same hand), the server's half of the page check: after a page is
// saved its stored art is measured ($0: sharp inside the shared slot, the shared measureStyle) and fitted to the
// drawings' measured bands (shared styleFit); the paid page check that already runs gets the best drawing beside the
// page (768 px, one more image in the same call, NB-4's extra price). Both halves land in QcReport.style (jobs.ts
// letterPage). Never on a timer: only after a page save. Never throws: a page that cannot be measured has no style
// reading (the tile says nothing; nothing stops on it).
//
// Privacy: a fingerprint is numbers and colours only; logs carry codes, never paths or names.

import { styleSamplesOn, stylePauseOn } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc, QcStyle, StyleFit, TraitAxis } from '../../../../shared/comic/doc.js';
import { MEASURE_LONG, measureStyle } from '../../../../shared/comic/style/fingerprint.js';
import { offAxesOf, styleFit, type StyleFitOptions } from '../../../../shared/comic/style/styleFit.js';
import { checkSampleOf, styleCheckReadsSample } from '../../../../shared/comic/style/check.js';
import { lookProfileOf, mixedOf, originalAxesOf, originalMeasures } from '../../../../shared/comic/style/mix.js';
import { stylePasses } from '../../../../shared/comic/style/thresholds.js';
import { decodeRgba } from '../handmade/flatten.js';
import { logger } from '../../lib/logger.js';
import type { StudioContext } from '../types.js';

/** The best drawing rides the page check at this long edge (one more image, the size NB-4's price was set for). */
export const STYLE_SAMPLE_EDGE = 768;

const yieldTick = () => new Promise<void>((resolve) => setImmediate(resolve));

const bytesOf = (dataUrl: string): Buffer | null => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
};

/** The page check runs for this comic: drawings lead and are measured (styleCheckReadsSample) and COMIC_STYLE_SAMPLES is on. */
export const styleCheckOn = (ctx: Pick<StudioContext, 'caps'>, doc: Pick<ComicDoc, 'style' | 'handmade'>): boolean =>
  styleSamplesOn(ctx.caps) && styleCheckReadsSample(doc);

/**
 * What a saved page is judged against: the look it was drawn from (style/mix.ts lookProfileOf, the one view the prompt,
 * the writer and the Look card read), never the drawings' own numbers alone. Mixed with a Studio Original, colour, fill
 * and texture (or the rows the person swapped) follow the Original: their bands already come from its crops (bandsOf per
 * source), and so do the centre (colour mode, texture, the generic-drift check), the palette and the rows struck or kept.
 * In Exactly like mine those measures are judged at Inspired width: Exactly is about the person's own drawings, and the
 * Original's crops ride every page as STYLE SOURCES. No Original: exactly the drawings' profile, as before.
 */
export const lookFitOptions = (style: Pick<ComicDoc['style'], 'profile' | 'strength' | 'tune'>): StyleFitOptions => {
  const look = lookProfileOf(style.profile);
  const strength = style.strength === 'inspired' ? 'inspired' : 'exact';
  const loose = strength === 'exact' && mixedOf(style.profile) ? originalMeasures(style.profile) : [];
  return {
    strength,
    off: offAxesOf(look, style.tune),
    ...(look?.centre ? { centre: look.centre } : {}),
    ...(look?.palette?.length ? { palette: look.palette } : {}),
    ...(loose.length ? { loose } : {})
  };
};

/**
 * The free fit of a saved page to the look it was drawn from ($0; lookFitOptions). `art`: the stored art as a data URL
 * (the paper-free art when a page is laid on paper). Undefined when the comic is not checked or the art cannot be read.
 */
export async function measurePageFit(ctx: Pick<StudioContext, 'caps' | 'projectId'>, doc: Pick<ComicDoc, 'style' | 'handmade'>, art: string): Promise<StyleFit | undefined> {
  if (!styleCheckOn(ctx, doc)) return undefined;
  const profile = doc.style.profile;
  if (!profile?.bands) return undefined;
  try {
    const bytes = bytesOf(art);
    if (!bytes) return undefined;
    // Decoded at twice the measuring size: measureStyle brings it to MEASURE_LONG itself, by area (as the drawings were).
    const img = await decodeRgba(bytes, MEASURE_LONG * 2);
    const fp = await measureStyle(img, { tick: yieldTick });
    return styleFit(fp, profile.bands, lookFitOptions(doc.style));
  } catch (err) {
    logger.warn('comic_style_fit_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return undefined;
  }
}

/**
 * The best drawing for the page check (checkSampleOf: the starred one, else Style's first, of the person's own), small,
 * with the trait axes a mixed look takes from a Studio Original (`elsewhere`: the check never judges those against the
 * drawing). Undefined when the comic is not checked or the drawing cannot be loaded (the check then runs without it; the
 * fit decides alone).
 */
export async function styleSampleForCheck(
  ctx: Pick<StudioContext, 'caps' | 'projectId' | 'assets'>,
  doc: Pick<ComicDoc, 'style' | 'handmade'>
): Promise<{ sample: string; inspired: boolean; elsewhere?: TraitAxis[] } | undefined> {
  if (!styleCheckOn(ctx, doc)) return undefined;
  const best = checkSampleOf(doc);
  if (!best) return undefined;
  // Mixed with a Studio Original: the rows the page takes from it are not judged against the drawing (vision.ts).
  const elsewhere = originalAxesOf(doc.style.profile);
  try {
    return { sample: await ctx.assets.previewDataUrl(best.path, STYLE_SAMPLE_EDGE), inspired: best.inspiration, ...(elsewhere.length ? { elsewhere } : {}) };
  } catch (err) {
    logger.warn('comic_style_sample_load_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return undefined;
  }
}

/** The check's merged reading: the fit, and the page check's answer when it gave one. */
export const qcStyleFrom = (fit: StyleFit, answer?: { sameHand?: number; drift: string[]; borrowed?: true }): QcStyle => ({
  fit,
  ...(answer?.sameHand !== undefined ? { sameHand: answer.sameHand } : {}),
  ...(answer?.drift.length ? { drift: answer.drift.slice(0, 3) } : {}),
  ...(answer?.borrowed ? { borrowed: true } : {})
});

/**
 * Page 1's verdict (decision 7): 'pass', or 'miss' that pauses the run, or 'note' (a miss that never pauses: Inspired,
 * the kill switch off, or the check's answer came after the fail-open timer: then the fit alone says pass or miss, and a
 * miss is only a note, because a fail-open timeout never pauses).
 */
export type PilotDecision = 'pass' | 'pause' | 'note';
export const pilotDecision = (
  ctx: Pick<StudioContext, 'caps'>,
  doc: Pick<ComicDoc, 'style'>,
  check: QcStyle | undefined,
  opts: { failedOpen?: boolean } = {}
): PilotDecision | null => {
  const pass = stylePasses(check, { fitOnly: opts.failedOpen === true });
  if (pass === undefined) return null;
  if (pass) return 'pass';
  if (opts.failedOpen === true || doc.style.strength === 'inspired' || !stylePauseOn(ctx.caps)) return 'note';
  return 'pause';
};
