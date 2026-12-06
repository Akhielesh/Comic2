// The ops of "Your drawings lead" (style-from-drawings.md): who leads the look (the person's drawings or the style words),
// which drawing is starred, hidden or only an inspiration, and the server's measured hand. Pure appliers and inverses;
// the server's sanitizer is server/src/comic/sanitize/style.ts.

import type { ComicDoc, RefAsset, StyleBible, StyleFingerprint, StyleProfile } from '../doc.js';
import type { DocOp } from '../ops.js';

export type StyleStrength = 'exact' | 'inspired';
export type SampleRole = 'sample' | 'inspiration';

export type StyleSampleOp =
  /** The drawings lead the look (null: the style words lead again; the drawings stay in Style). strength null clears it. */
  | { op: 'style_lead'; lead: 'samples' | null; strength?: StyleStrength | null }
  /** One drawing in the strip: starred (one per comic), hidden (kept, not sent) or only an inspiration. */
  | { op: 'style_sample'; path: string; best?: boolean; hidden?: boolean; role?: SampleRole | null }
  /** SERVER-ONLY: the measured hand of each drawing (fp null clears it) and of the set (null clears it). */
  | { op: 'style_profile'; fps: { path: string; fp: StyleFingerprint | null }[]; profile: StyleProfile | null };

export const STYLE_CLIENT_OPS = ['style_lead', 'style_sample'] as const;
export const STYLE_SERVER_OPS = ['style_profile'] as const;

const withStyle = (doc: ComicDoc, style: StyleBible): ComicDoc => ({ ...doc, style });

/**
 * The drawings made to lead a look nobody chose yet: the look counts as chosen (drafted) in the same change, as
 * set_style {drawings:true} does, so the Director does not ask for a style, the sheets step shows and the recap does not
 * read "Not chosen yet". A change that sets a status itself, or a look already chosen, is left as it is.
 */
export const withLeadDrafted = (doc: Pick<ComicDoc, 'style'>, ops: readonly DocOp[]): DocOp[] => {
  if (doc.style.status !== 'empty') return [...ops];
  if (!ops.some((op) => op.op === 'style_lead' && op.lead === 'samples')) return [...ops];
  if (ops.some((op) => op.op === 'style' && op.patch.status !== undefined)) return [...ops];
  return [{ op: 'style', patch: { status: 'drafted' } }, ...ops];
};

const mapRefs = (style: StyleBible, fn: (r: RefAsset) => RefAsset): RefAsset[] | undefined => {
  if (!style.refs) return style.refs;
  let changed = false;
  const next = style.refs.map((r) => {
    const n = fn(r);
    if (n !== r) changed = true;
    return n;
  });
  return changed ? next : style.refs;
};

const setFlag = <K extends 'best' | 'hidden'>(r: RefAsset, key: K, on: boolean): RefAsset => {
  if (on === !!r[key]) return r;
  const next = { ...r };
  if (on) (next as Record<K, true>)[key] = true;
  else delete next[key];
  return next;
};

export const applyStyleOp = (doc: ComicDoc, op: StyleSampleOp): ComicDoc => {
  const style = doc.style;
  switch (op.op) {
    case 'style_lead': {
      const next: StyleBible = { ...style };
      if (op.lead === 'samples') next.lead = 'samples';
      else delete next.lead;
      if (op.strength === null) delete next.strength;
      else if (op.strength) next.strength = op.strength;
      if (next.lead === style.lead && next.strength === style.strength) return doc;
      return withStyle(doc, next);
    }
    case 'style_sample': {
      if (!(style.refs ?? []).some((r) => r.path === op.path)) return doc;
      let refs = style.refs;
      if (op.best !== undefined) {
        refs = mapRefs({ ...style, refs }, (r) => setFlag(r, 'best', r.path === op.path ? op.best === true : op.best ? false : !!r.best));
      }
      refs = mapRefs({ ...style, refs }, (r) => {
        if (r.path !== op.path) return r;
        let n = r;
        if (op.hidden !== undefined) n = setFlag(n, 'hidden', op.hidden);
        if (op.role !== undefined && (op.role ?? undefined) !== n.role) {
          n = { ...n };
          if (op.role) n.role = op.role;
          else delete n.role;
        }
        return n;
      });
      return refs === style.refs ? doc : withStyle(doc, { ...style, refs });
    }
    case 'style_profile': {
      const byPath = new Map(op.fps.map((f) => [f.path, f.fp]));
      const refs = mapRefs(style, (r) => {
        if (!byPath.has(r.path)) return r;
        const fp = byPath.get(r.path);
        const next = { ...r };
        if (fp) next.fp = fp;
        else delete next.fp;
        return next;
      });
      const next: StyleBible = { ...style, refs };
      if (op.profile) next.profile = op.profile;
      else delete next.profile;
      return withStyle(doc, next);
    }
  }
};

/** The exact inverse of a client style op (null: not undoable). */
export const invertStyleOp = (doc: ComicDoc, op: StyleSampleOp): StyleSampleOp[] | null => {
  const style = doc.style;
  switch (op.op) {
    case 'style_lead':
      return [{ op: 'style_lead', lead: style.lead ?? null, strength: style.strength ?? null }];
    case 'style_sample': {
      const ref = (style.refs ?? []).find((r) => r.path === op.path);
      if (!ref) return [];
      const out: StyleSampleOp[] = [{ op: 'style_sample', path: op.path, best: !!ref.best, hidden: !!ref.hidden, role: ref.role ?? null }];
      // Starring this one unstarred another: star it again.
      const was = (style.refs ?? []).find((r) => r.best && r.path !== op.path);
      if (op.best === true && was) out.push({ op: 'style_sample', path: was.path, best: true });
      return out;
    }
    default:
      return null;
  }
};
