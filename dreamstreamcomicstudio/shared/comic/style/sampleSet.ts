// Which of a comic's style images are sent as samples when the person's drawings lead (style-from-drawings.md), in
// what order, and how many a model keeps in view. Pure; the server's compile, the quote and the client share it.

import type { AssetRef, ComicDoc, RefAsset, StyleFingerprint } from '../doc.js';
import type { ImageModelSpec } from '../models.js';
import { canServeToOwner } from '../safety.js';
import { HANDMADE_PRESET_ID } from '../stylePresets.js';
import { STYLE_MEASURES } from './fingerprint.js';
import { hashString } from '../hash.js';

/** At most this many samples ride on one image job. */
export const SAMPLES_MAX = 3;

/** How a sample is named in a job's legend and the anchor card: the person's own drawing, or (Inspired by them) a source. */
export const SAMPLE_LABEL = "THE ARTIST'S OWN DRAWING";
export const SOURCE_LABEL = 'STYLE SOURCE';

/** One sample as a job sends it. `board`: a handmade book's own cleaned drawing (its board), always first. */
export interface SampleItem {
  path: string;
  inspiration: boolean;
  best: boolean;
  ref?: RefAsset;
  board?: true;
}

/** A drawing, by the upload check's verdict (KID-2's RefAsset.photo: false = artwork). */
export const isDrawingRef = (r: Pick<RefAsset, 'photo'> | undefined): boolean => r?.photo === false;

const servable = (a: AssetRef | undefined): a is AssetRef => !!a?.path && canServeToOwner(a);

/** The comic's style refs that can be sent (any role), in order; hidden ones included (the strip shows them). */
export const styleSamplesOf = (doc: Pick<ComicDoc, 'style'>): RefAsset[] => (doc.style.refs ?? []).filter((r) => servable(r));

/** The drawings that describe the person's hand: in Style, servable, not hidden, not only an inspiration (what is
 *  measured and read). */
export const handSamplesOf = (doc: Pick<ComicDoc, 'style'>): RefAsset[] => styleSamplesOf(doc).filter((r) => !r.hidden && r.role !== 'inspiration');

/** A set's key: its sorted paths (the same set = nothing measured or read again). */
export const profileKeyOf = (refs: readonly Pick<RefAsset, 'path'>[]): string => hashString(refs.map((r) => r.path).sort().join('|'));

/** ≤ 8 colours of a set of fingerprints, the most shared first (each one's palette is already its own most common first). */
export const setPaletteOf = (fps: readonly Pick<StyleFingerprint, 'palette'>[]): string[] => {
  const score = new Map<string, number>();
  for (const fp of fps) fp.palette.forEach((hex, i) => score.set(hex, (score.get(hex) ?? 0) + (fp.palette.length - i)));
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex).slice(0, 8);
};

/**
 * The samples a job may send, best first: the starred one, then the rest in Style's order, hidden ones left out. A
 * handmade book's board (its own cleaned drawing) is sample 1. Empty unless the drawings lead.
 */
export const sampleSet = (doc: Pick<ComicDoc, 'style' | 'handmade'>): SampleItem[] => {
  if (doc.style.lead !== 'samples') return [];
  const inspired = doc.style.strength === 'inspired';
  const refs = styleSamplesOf(doc).filter((r) => !r.hidden);
  const ordered = [...refs.filter((r) => r.best), ...refs.filter((r) => !r.best)];
  const out: SampleItem[] = ordered.map((r) => ({ path: r.path, inspiration: inspired || r.role === 'inspiration', best: !!r.best, ref: r }));
  const board = doc.style.board;
  if (doc.handmade && doc.style.presetId === HANDMADE_PRESET_ID && servable(board) && !out.some((s) => s.path === board.path)) {
    out.unshift({ path: board.path, inspiration: inspired, best: false, board: true });
  }
  return out;
};

/** The drawings lead this comic for these caps (COMIC_STYLE_SAMPLES) and at least one can be sent. */
export const samplesLed = (doc: Pick<ComicDoc, 'style' | 'handmade'>, on: boolean | undefined): boolean => on === true && sampleSet(doc).length > 0;

/** How many samples fit a budget on this model: style slots on a model that has them, else object slots. */
export const sampleSlots = (spec: Pick<ImageModelSpec, 'refs'>, budget: { total: number; objects: number }): number =>
  Math.max(0, Math.min(SAMPLES_MAX, spec.refs.style > 0 ? spec.refs.style : budget.objects, budget.total));

/** How many of this comic's samples a page on `spec` keeps in view (the model picker's line), before characters. */
export const samplesSent = (spec: Pick<ImageModelSpec, 'refs'>, doc: Pick<ComicDoc, 'style' | 'handmade'>): number =>
  Math.min(sampleSet(doc).length, sampleSlots(spec, { total: spec.refs.total, objects: spec.refs.objects }));

const distance = (a: StyleFingerprint, b: StyleFingerprint): number => {
  let d = 0;
  for (const k of STYLE_MEASURES) d += (a[k] - b[k]) ** 2;
  return Math.sqrt(d);
};

/**
 * Up to `n` samples for one job: the first (the starred one, or a handmade board) always; then, among the rest, those
 * not too small or blurry first, picked for variety (farthest measured hand from the ones already picked; Style's order
 * when not measured).
 */
export const pickSamples = (set: readonly SampleItem[], n: number): SampleItem[] => {
  if (n <= 0 || !set.length) return [];
  const out: SampleItem[] = [set[0]];
  const poor = (s: SampleItem) => !!(s.ref?.quality?.lowRes || s.ref?.quality?.blurry);
  const rest = [...set.slice(1).filter((s) => !poor(s)), ...set.slice(1).filter(poor)];
  while (out.length < n && rest.length) {
    let pick = 0;
    let far = -1;
    if (!poor(rest[0])) {
      rest.forEach((s, i) => {
        if (poor(s) || !s.ref?.fp) return;
        const near = Math.min(...out.map((o) => (o.ref?.fp ? distance(o.ref.fp, s.ref!.fp!) : Infinity)));
        if (Number.isFinite(near) && near > far) {
          far = near;
          pick = i;
        }
      });
    }
    out.push(rest.splice(pick, 1)[0]);
  }
  return out;
};
