// The measured hand of a comic's drawings (style-from-drawings.md), for free: each drawing in Style is decoded with sharp
// inside the shared 3-slot gate (imageMeasure.ts withSharpSlot), measured by the shared measureStyle (the NB-3 measures,
// generalised), and the set's bands, centre and palette are committed as one SERVER-ONLY op (style_profile). $0: no model
// call. Never on a timer: it runs when drawings are added to Style, when the drawings are made to lead, and when the
// set changes (a star, a hide, a role); a set already measured is skipped by its key.
//
// A Studio Original's look (STY-5; § Studio Originals as looks) is kept here too: `original` is recomputed from the kit's
// crops in Style on every measure (their fingerprints come from the kit's data file, never measured again), so a profile
// with only the kit is kept (not cleared), a mixed one takes each measure's band from its source (bandsOf's bySource),
// and taking the crops away (Undo, "Only my drawings") takes the kit away.
//
// Privacy: a fingerprint is numbers and colours only. Logs carry counts, never paths or names.

import { bandsOf, centreOf, MEASURE_LONG, measureStyle } from '../../../../shared/comic/style/fingerprint.js';
import { styleSamplesOn, youngCreatorOf, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc, RefAsset, StyleFingerprint, StyleOriginalLook, StyleProfile } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { handSamplesOf, profileKeyOf, setPaletteOf } from '../../../../shared/comic/style/sampleSet.js';
import { carryRead } from '../../../../shared/comic/style/traits.js';
import { isLibraryLook, kitFps, kitKeyOfRefs, kitRefsOf, originalMeasures } from '../../../../shared/comic/style/mix.js';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../../../../shared/comic/originalStyles.js';
import { decodeRgba } from '../handmade/flatten.js';
import { logger } from '../../lib/logger.js';
import type { StudioContext } from '../types.js';

// One definition each, shared with the client's Look card (shared/comic/style/sampleSet.ts).
export { handSamplesOf, profileKeyOf };

/** ≤ 8 colours of the set, the most shared first. */
const paletteOf = setPaletteOf;

/** The profile of a measured set (pure: tests and the server share it). With a Studio Original's look, it rides along
 *  and the measures it leads take their band from its crops. */
export const profileOf = (refs: readonly RefAsset[], fps: readonly StyleFingerprint[], at: number, original?: StyleOriginalLook): StyleProfile => {
  const base: StyleProfile = {
    v: 1,
    key: profileKeyOf(refs),
    status: 'measured',
    at,
    samples: refs.map((r) => r.path),
    bands: bandsOf(fps),
    centre: centreOf(fps),
    palette: paletteOf(fps)
  };
  if (!original) return base;
  const withKit: StyleProfile = { ...base, original };
  return { ...withKit, bands: bandsOf(fps, { fps: kitFps(original), measures: originalMeasures(withKit) }) };
};

/** Only a Studio Original's look (no drawing of the person's own): its crops' bands, centre and palette. */
export const kitProfileOf = (kitRefs: readonly RefAsset[], original: StyleOriginalLook, at: number): StyleProfile => ({
  v: 1,
  key: profileKeyOf(kitRefs),
  status: 'measured',
  at,
  samples: [],
  bands: bandsOf(kitFps(original)),
  centre: { ...original.centre },
  palette: original.palette.slice(0, 8),
  original
});

/**
 * The kit the comic's crops are of, as the look it carries (what the person did to the same kit kept: the comic's own, or
 * `prev` when an Undo carries it back).
 */
export const originalOf = (doc: Pick<ComicDoc, 'style'>, prev?: StyleOriginalLook): { refs: RefAsset[]; look?: StyleOriginalLook } => {
  const refs = kitRefsOf(doc);
  const key = kitKeyOfRefs(refs);
  if (!key) return { refs: [] };
  const mine = refs.filter((r) => r.provenance?.kind === 'original' && r.provenance.key === key);
  return { refs: mine, look: originalLookOf(ORIGINAL_STYLE_KITS[key], prev ?? doc.style.profile?.original) };
};

/** What a re-measure would change (status and stamps aside): nothing → nothing is committed. */
export const sameMeasure = (a: StyleProfile | undefined, b: StyleProfile | null): boolean => {
  if (!a || !b) return !a && !b;
  const pick = (p: StyleProfile) => JSON.stringify([p.key, p.samples, p.bands, p.centre, p.palette, p.original ?? null]);
  return pick(a) === pick(b);
};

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

/**
 * The profile Style gives with nothing to measure: only a Studio Original's look (its own numbers), every drawing already
 * measured (with the kit mixed in), or nothing at all (null). Undefined: a drawing still has to be measured.
 */
export const profileNow = (doc: Pick<ComicDoc, 'style'>, at = Date.now(), prev?: StyleOriginalLook): StyleProfile | null | undefined => {
  const refs = handSamplesOf(doc);
  const kit = originalOf(doc, prev);
  if (!refs.length) return kit.look ? kitProfileOf(kit.refs, kit.look, at) : null;
  if (!refs.every((r) => r.fp)) return undefined;
  return carryRead({ ...profileOf(refs, refs.map((r) => r.fp!), at, kit.look), key: profileKeyOf(refs) }, doc.style.profile);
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
  const key = profileKeyOf(refs);
  // Nothing to measure (only a Studio Original's look, or every drawing measured already): the profile is recomputed
  // for free and committed only when it changed (a kit adopted or taken away, a row swapped to the other source).
  const now = profileNow(doc);
  if (now !== undefined) {
    if (sameMeasure(doc.style.profile, now)) return doc.style.profile ? { status: 'unchanged' } : { status: 'nothing' };
    ctx.session.commit([{ op: 'style_profile', fps: [], profile: now }], { origin: 'job', label: 'Measure your drawings' });
    return { status: 'measured', measured: 0, failed: 0 };
  }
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
  const liveKit = originalOf(live);
  const profile = measured.length
    ? profileOf(measured.map((m) => m.ref), measured.map((m) => m.fp), Date.now(), liveKit.look)
    : liveKit.look
      ? kitProfileOf(liveKit.refs, liveKit.look, Date.now())
      : null;
  // What an earlier read learned stays: the same set again is 'read' at no cost, another set is 'stale' (Read again).
  const op: DocOp = { op: 'style_profile', fps: fresh.filter((f) => f.fp), profile: profile ? carryRead({ ...profile, key }, live.style.profile) : null };
  ctx.session.commit([op], { origin: 'job', label: 'Measure your drawings' });
  logger.info('comic_style_measured', { projectId: ctx.projectId, measured: fresh.length - failed, failed, samples: refs.length });
  return { status: 'measured', measured: fresh.length - failed, failed };
}

/**
 * Whether a committed change means the drawings should be measured (adopted, added, starred, hidden, a role; a row of a
 * mixed look swapped to the other source). A Studio Original's look on the comic is also recomputed when its crops go
 * or the lead changes (an Undo that gives the lead back), so a look never outlives its crops.
 */
export const wantsMeasure = (doc: ComicDoc, ops: readonly DocOp[]): boolean =>
  (doc.style.lead === 'samples' &&
    ops.some(
      (op) =>
        (op.op === 'style_lead' && op.lead === 'samples') ||
        op.op === 'style_sample' ||
        op.op === 'style_mix' ||
        (op.op === 'ref_add' && op.owner.kind === 'style') ||
        (op.op === 'ref_remove' && op.owner.kind === 'style')
    )) ||
  (!!doc.style.profile?.original && ops.some((op) => op.op === 'style_lead' || (op.op === 'ref_remove' && op.owner.kind === 'style')));

/** The measures still running for a session (measureSettled waits for them). */
const running = new WeakMap<object, Set<Promise<unknown>>>();

/** Measure in the background of a request (tracked, so a test or shutdown waits for it); a failure is only logged. */
export const measureInBackground = (ctx: Pick<StudioContext, 'session' | 'assets' | 'projectId' | 'track'>): void => {
  const run = measureStyleSamples(ctx).catch((err: unknown) => {
    logger.warn('comic_style_measure_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return { status: 'nothing' } as MeasureOutcome;
  });
  const set = running.get(ctx.session) ?? new Set<Promise<unknown>>();
  running.set(ctx.session, set);
  set.add(run);
  void run.finally(() => set.delete(run));
  void ctx.track(run);
};

/** How long a page waits for a measure still running before it is drawn (measuring is local and quick: well under this). */
export const MEASURE_WAIT_MS = 15_000;

/**
 * Wait for this session's measures still running (style-from-drawings.md § When a page goes out of date): with three or
 * more drawings, which ones a page sends depends on their measured fingerprints, so a page drawn before the measure lands
 * would read out of date the moment it lands. A measure started while waiting is waited for too; `maxMs` bounds it all
 * (a page is never held long: past it, the page is drawn as Style stands).
 */
export async function measureSettled(ctx: Pick<StudioContext, 'session'>, maxMs = MEASURE_WAIT_MS): Promise<void> {
  const until = Date.now() + maxMs;
  for (;;) {
    const set = running.get(ctx.session);
    const left = until - Date.now();
    if (!set?.size || left <= 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([...set]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, left);
        (timer as { unref?: () => void }).unref?.();
      })
    ]);
    if (timer) clearTimeout(timer);
  }
}

/**
 * After a commit: measure when the flag admits this person and the change made the drawings lead, or changed the set
 * they lead with (wantsMeasure). Every path that commits a lead goes through here: a patch, the Picked card, the Simple
 * start and set_style.
 */
export const measureAfter = (ctx: Pick<StudioContext, 'caps' | 'session' | 'assets' | 'projectId' | 'track'>, ops: readonly DocOp[]): void => {
  if (!styleSamplesOn(ctx.caps) || !wantsMeasure(ctx.session.doc, ops)) return;
  const exact = youngExactOps(ctx.session.doc, ctx.caps);
  if (exact.length) ctx.session.commit(exact, { origin: 'job', label: 'Your drawings lead' });
  measureInBackground(ctx);
};

/**
 * A young creator's own drawings are drawn Exactly (style-from-drawings.md §17: the kids' version has no strength
 * switch). The sanitizer turns their Inspired into Exactly (sanitize/style.ts); this covers a comic a Studio Original
 * or a preset led first, at its own Inspired: once one of their own pictures leads with it, the comic turns Exactly.
 * Never published art (Inspired only, owner decision 10), never a Library look on its own.
 */
export const youngExactOps = (doc: ComicDoc, caps: Pick<StudioCaps, 'youngCreator'> | null | undefined): DocOp[] =>
  youngCreatorOf(caps) &&
  doc.style.lead === 'samples' &&
  doc.style.strength === 'inspired' &&
  !doc.style.profile?.published &&
  (doc.style.refs ?? []).some((r) => !!r.path && !isLibraryLook(r))
    ? [{ op: 'style_lead', lead: 'samples', strength: 'exact' }]
    : [];
