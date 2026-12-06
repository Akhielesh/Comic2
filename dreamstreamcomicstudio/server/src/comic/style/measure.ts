// The measured hand of a comic's drawings (style-from-drawings.md), for free: each drawing in Style is decoded with sharp
// inside the shared 3-slot gate (imageMeasure.ts withSharpSlot), measured by the shared measureStyle (the NB-3 measures,
// generalised), and the set's bands, centre and palette are committed as one SERVER-ONLY op (style_profile). $0: no model
// call. Never on a timer: it runs when drawings are added to Style, when the drawings are made to lead, and when the
// set changes (a star, a hide, a role); a set already measured is skipped by its key.
//
// Privacy: a fingerprint is numbers and colours only. Logs carry counts, never paths or names.

import { bandsOf, centreOf, MEASURE_LONG, measureStyle } from '../../../../shared/comic/style/fingerprint.js';
import { hashString } from '../../../../shared/comic/hash.js';
import { styleSamplesOn } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc, RefAsset, StyleFingerprint, StyleProfile } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { styleSamplesOf } from '../../../../shared/comic/style/sampleSet.js';
import { decodeRgba } from '../handmade/flatten.js';
import { logger } from '../../lib/logger.js';
import type { StudioContext } from '../types.js';

/** The drawings that describe the person's hand: in Style, servable, not hidden, not only an inspiration. */
export const handSamplesOf = (doc: Pick<ComicDoc, 'style'>): RefAsset[] => styleSamplesOf(doc).filter((r) => !r.hidden && r.role !== 'inspiration');

/** The set's key: the sorted paths (unchanged set = nothing measured again). */
export const profileKeyOf = (refs: readonly Pick<RefAsset, 'path'>[]): string => hashString(refs.map((r) => r.path).sort().join('|'));

/** ≤ 8 colours of the set, the most shared first (each drawing's palette is already its own most common first). */
const paletteOf = (fps: readonly StyleFingerprint[]): string[] => {
  const score = new Map<string, number>();
  for (const fp of fps) fp.palette.forEach((hex, i) => score.set(hex, (score.get(hex) ?? 0) + (fp.palette.length - i)));
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex).slice(0, 8);
};

/** The profile of a measured set (pure: tests and the server share it). */
export const profileOf = (refs: readonly RefAsset[], fps: readonly StyleFingerprint[], at: number): StyleProfile => ({
  v: 1,
  key: profileKeyOf(refs),
  status: 'measured',
  at,
  samples: refs.map((r) => r.path),
  bands: bandsOf(fps),
  centre: centreOf(fps),
  palette: paletteOf(fps)
});

const bytesOf = (dataUrl: string): Buffer | null => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
};

const yieldTick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Measure one drawing (null: it could not be read; the rest still count). */
const measureOne = async (ctx: Pick<StudioContext, 'assets'>, ref: RefAsset): Promise<StyleFingerprint | null> => {
  try {
    const bytes = bytesOf(await ctx.assets.loadDataUrl(ref.path));
    if (!bytes) return null;
    // Decoded at twice the measuring size: measureStyle brings it to MEASURE_LONG itself, by area.
    const img = await decodeRgba(bytes, MEASURE_LONG * 2);
    return await measureStyle(img, { tick: yieldTick });
  } catch {
    return null;
  }
};

export type MeasureOutcome = { status: 'measured'; measured: number; failed: number } | { status: 'unchanged' } | { status: 'nothing' } | { status: 'again' };

/**
 * Measure this comic's drawings and commit the profile when the set changed (or a drawing has no fingerprint yet).
 * With no drawing left that describes the hand, a stale profile is cleared. The set changing while it measures: nothing
 * is committed ('again'; the next change measures it).
 */
export async function measureStyleSamples(ctx: Pick<StudioContext, 'session' | 'assets' | 'projectId'>): Promise<MeasureOutcome> {
  const doc = ctx.session.doc;
  const refs = handSamplesOf(doc);
  if (!refs.length) {
    if (!doc.style.profile) return { status: 'nothing' };
    ctx.session.commit([{ op: 'style_profile', fps: [], profile: null }], { origin: 'job', label: 'Measure your drawings' });
    return { status: 'measured', measured: 0, failed: 0 };
  }
  const key = profileKeyOf(refs);
  if (doc.style.profile?.key === key && refs.every((r) => r.fp)) return { status: 'unchanged' };
  const fresh: { path: string; fp: StyleFingerprint | null }[] = [];
  let failed = 0;
  for (const ref of refs) {
    if (ref.fp) continue;
    const fp = await measureOne(ctx, ref);
    if (!fp) failed += 1;
    fresh.push({ path: ref.path, fp });
  }
  // The set moved on while measuring: commit nothing (its own change measures it again).
  const live = ctx.session.doc;
  if (profileKeyOf(handSamplesOf(live)) !== key) return { status: 'again' };
  const byPath = new Map(fresh.map((f) => [f.path, f.fp]));
  const measured = refs.map((r) => ({ ref: r, fp: r.fp ?? byPath.get(r.path) ?? null })).filter((x): x is { ref: RefAsset; fp: StyleFingerprint } => !!x.fp);
  const profile = measured.length ? profileOf(measured.map((m) => m.ref), measured.map((m) => m.fp), Date.now()) : null;
  const op: DocOp = { op: 'style_profile', fps: fresh.filter((f) => f.fp), profile: profile ? { ...profile, key } : null };
  ctx.session.commit([op], { origin: 'job', label: 'Measure your drawings' });
  logger.info('comic_style_measured', { projectId: ctx.projectId, measured: fresh.length - failed, failed, samples: refs.length });
  return { status: 'measured', measured: fresh.length - failed, failed };
}

/** Whether a committed change means the drawings should be measured (adopted, added, starred, hidden, a role). */
export const wantsMeasure = (doc: ComicDoc, ops: readonly DocOp[]): boolean =>
  doc.style.lead === 'samples' &&
  ops.some((op) => (op.op === 'style_lead' && op.lead === 'samples') || op.op === 'style_sample' || (op.op === 'ref_add' && op.owner.kind === 'style') || (op.op === 'ref_remove' && op.owner.kind === 'style'));

/** Measure in the background of a request (tracked, so a test or shutdown waits for it); a failure is only logged. */
export const measureInBackground = (ctx: Pick<StudioContext, 'session' | 'assets' | 'projectId' | 'track'>): void => {
  void ctx.track(
    measureStyleSamples(ctx).catch((err: unknown) => {
      logger.warn('comic_style_measure_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
      return { status: 'nothing' } as MeasureOutcome;
    })
  );
};

/**
 * After a commit: measure when the flag admits this person and the change made the drawings lead, or changed the set
 * they lead with (wantsMeasure). Every path that commits a lead goes through here: a patch, the Picked card, the Simple
 * start and set_style.
 */
export const measureAfter = (ctx: Pick<StudioContext, 'caps' | 'session' | 'assets' | 'projectId' | 'track'>, ops: readonly DocOp[]): void => {
  if (styleSamplesOn(ctx.caps) && wantsMeasure(ctx.session.doc, ops)) measureInBackground(ctx);
};
