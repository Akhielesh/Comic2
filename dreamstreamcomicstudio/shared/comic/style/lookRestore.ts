// A Library look put back as it was (style-from-drawings.md § Undo when one look replaced another): a comic holds one
// Studio Original's or preset's look at a time, so "Use this look" on another takes the first one's pictures away. Its
// Undo adopts the first look again through the server (library_use with `restore`), and this is what it carries: where
// each of the look's pictures sat in Style, which one was starred or hidden, and, for a Studio Original, the person's
// corrections on its Look card rows and which rows followed it. The pictures come back as new files, known by their
// bytes (dhash), so they are put back where they were and the pages drawn in that look read current again.
//
// Pure and light: the client reads the snapshot (lookRestoreOf) before the tap, the server places the new pictures
// (restorePlacementOps) and checks every field again (server/src/comic/actions/library.ts normalizeLookRestore). Where a
// picture came from is always the server's to write.

import type { ComicDoc, RefAsset, RefOwner, TraitAxis, TraitSource } from '../doc.js';
import type { DocOp } from '../ops.js';

/** At most this many pictures and corrected rows ride on one restore. */
export const LOOK_RESTORE_MAX = { pictures: 8, traits: 16 } as const;

/** One of the look's pictures as it sat in Style. */
export interface LookRestorePicture {
  /** Its bytes (the same kit crop or preview cuts to the same dhash every time). */
  dhash?: string;
  /** Its index among Style's pictures. */
  at: number;
  best?: true;
  hidden?: true;
}

/** One corrected row of a Studio Original's Look card: an alternative picked, the person's own words, or "Not this". */
export interface LookRestoreTrait {
  axis: TraitAxis;
  choice?: number;
  custom?: string;
  off?: true;
}

export interface LookRestore {
  pictures: LookRestorePicture[];
  traits?: LookRestoreTrait[];
  /** Which rows follow which source (absent rows follow the default). */
  mix?: Partial<Record<TraitAxis, TraitSource>>;
  /** "Mix them" answered, the server's own stamp from before. */
  mixedAt?: number;
}

const STYLE: RefOwner = { kind: 'style' };

/** A Library look's item id from a picture (`original:<key>`, `preset:<id>`), or undefined for the person's own. */
const lookItemOf = (r: Pick<RefAsset, 'provenance'>): string | undefined => {
  const p = r.provenance;
  if (p?.kind === 'original') return p.item ?? `original:${p.key}`;
  if (p?.kind === 'preset') return p.item ?? `preset:${p.presetId}`;
  return undefined;
};

/**
 * How the Library look `itemId` sits in this comic now, for its Undo to put back (undefined when none of its pictures is
 * in Style). Read on the doc before the tap that replaces it.
 */
export const lookRestoreOf = (doc: Pick<ComicDoc, 'style'>, itemId: string): LookRestore | undefined => {
  const pictures: LookRestorePicture[] = [];
  (doc.style.refs ?? []).forEach((r, at) => {
    if (lookItemOf(r) !== itemId || pictures.length >= LOOK_RESTORE_MAX.pictures) return;
    pictures.push({ ...(r.dhash ? { dhash: r.dhash } : {}), at, ...(r.best ? { best: true as const } : {}), ...(r.hidden ? { hidden: true as const } : {}) });
  });
  if (!pictures.length) return undefined;
  const original = doc.style.profile?.original;
  const own = itemId.startsWith('original:') && original?.key === itemId.slice('original:'.length) ? original : undefined;
  const traits: LookRestoreTrait[] = (own?.traits ?? [])
    .filter((t) => typeof t.choice === 'number' || !!t.custom?.trim() || t.off)
    .slice(0, LOOK_RESTORE_MAX.traits)
    .map((t) => ({ axis: t.axis, ...(typeof t.choice === 'number' ? { choice: t.choice } : {}), ...(t.custom?.trim() ? { custom: t.custom.trim() } : {}), ...(t.off ? { off: true as const } : {}) }));
  const mix = own?.mix && Object.keys(own.mix).length ? { ...own.mix } : undefined;
  return {
    pictures,
    ...(traits.length ? { traits } : {}),
    ...(mix ? { mix } : {}),
    ...(typeof own?.mixedAt === 'number' ? { mixedAt: own.mixedAt } : {})
  };
};

/**
 * The ops that put a restored look's new pictures (`added`, already in Style on `doc`) where the old ones were: each one
 * matched by its bytes (then in order), moved back to its index, starred again when nothing else is starred now, and
 * hidden again. Pictures the person added since keep their order after them.
 */
export const restorePlacementOps = (doc: Pick<ComicDoc, 'style'>, restore: Pick<LookRestore, 'pictures'>, added: readonly Pick<RefAsset, 'path' | 'dhash'>[]): DocOp[] => {
  const free = added.filter((r) => (doc.style.refs ?? []).some((x) => x.path === r.path));
  const pairs: { path: string; was: LookRestorePicture }[] = [];
  const unmatched: LookRestorePicture[] = [];
  for (const was of restore.pictures) {
    const i = was.dhash ? free.findIndex((r) => r.dhash === was.dhash) : -1;
    if (i >= 0) pairs.push({ path: free.splice(i, 1)[0]!.path, was });
    else unmatched.push(was);
  }
  for (const was of unmatched) {
    const next = free.shift();
    if (next) pairs.push({ path: next.path, was });
  }
  pairs.sort((a, b) => a.was.at - b.was.at);
  const order = (doc.style.refs ?? []).map((r) => r.path);
  const ops: DocOp[] = [];
  for (const { path, was } of pairs) {
    const from = order.indexOf(path);
    const to = Math.max(0, Math.min(Math.floor(was.at), order.length - 1));
    if (from < 0 || from === to) continue;
    order.splice(from, 1);
    order.splice(to, 0, path);
    ops.push({ op: 'ref_move', owner: STYLE, path, to });
  }
  let starred = (doc.style.refs ?? []).some((r) => r.best);
  for (const { path, was } of pairs) {
    if (was.best && !starred) {
      ops.push({ op: 'style_sample', path, best: true });
      starred = true;
    }
    if (was.hidden) ops.push({ op: 'style_sample', path, hidden: true });
  }
  return ops;
};
