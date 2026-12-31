// The ops of "Your drawings lead" (style-from-drawings.md): who leads the look (the person's drawings or the style words),
// which drawing is starred, hidden or only an inspiration, and the server's measured hand. Pure appliers and inverses;
// the server's sanitizer is server/src/comic/sanitize/style.ts.

import type { ComicDoc, RefAsset, StyleBible, StyleFingerprint, StylePilot, StyleProfile, StyleTrait, StyleTune, TraitAxis, TraitSource } from '../doc.js';
import { looksWaiting } from '../keptLook.js';
import type { DocOp } from '../ops.js';

export type StyleStrength = 'exact' | 'inspired';
export type SampleRole = 'sample' | 'inspiration';

export type StyleSampleOp =
  /** The drawings lead the look (null: the style words lead again; the drawings stay in Style). strength null clears it. */
  | { op: 'style_lead'; lead: 'samples' | null; strength?: StyleStrength | null }
  /** One drawing in the strip: starred (one per comic), hidden (kept, not sent) or only an inspiration. */
  | { op: 'style_sample'; path: string; best?: boolean; hidden?: boolean; role?: SampleRole | null }
  /** SERVER-ONLY: the measured hand of each drawing (fp null clears it) and of the set (null clears it). */
  | { op: 'style_profile'; fps: { path: string; fp: StyleFingerprint | null }[]; profile: StyleProfile | null }
  /** SERVER-ONLY: page 1's check against the drawings and the person's choice after a miss (null clears it). */
  | { op: 'style_pilot'; pilot: StylePilot | null }
  /** One trait of the read, as the person corrected it: an alternative picked (null: as drawn), their own words (null
   *  clears them), or struck ("Not this"; false brings it back). Free, undoable. */
  | { op: 'style_trait'; id: string; choice?: number | null; custom?: string | null; off?: boolean }
  /** The Look's measured steps (Lines, Colour, Detail…): each key set to -2..2 (0 or null clears it). */
  | { op: 'style_tune'; tune: { [K in keyof StyleTune]?: number | null } }
  /** The Look's name (null: the read's own) and "Looks right" (false clears it; `at` is stamped by the server). */
  | { op: 'style_look'; name?: string | null; confirmed?: boolean; at?: number }
  /** STY-5: the person's drawings and a Studio Original's look both lead. One axis follows the other source (`from`
   *  null: back to the default, style/mix.ts MIX_DEFAULT), and/or "Mix them" answered (false clears it; `at` is stamped
   *  by the server). Free, undoable. */
  | { op: 'style_mix'; axis?: TraitAxis; from?: TraitSource | null; confirmed?: boolean; at?: number };

export const STYLE_CLIENT_OPS = ['style_lead', 'style_sample', 'style_trait', 'style_tune', 'style_look', 'style_mix'] as const;

/** Where a trait id lives: the drawings' read, or a Studio Original's look (STY-5). */
export const findTrait = (profile: StyleProfile | undefined, id: string): { in: 'read' | 'original'; at: number; trait: StyleTrait } | undefined => {
  const read = profile?.traits?.findIndex((t) => t.id === id) ?? -1;
  if (profile?.traits && read >= 0) return { in: 'read', at: read, trait: profile.traits[read] };
  const kit = profile?.original?.traits.findIndex((t) => t.id === id) ?? -1;
  if (profile?.original && kit >= 0) return { in: 'original', at: kit, trait: profile.original.traits[kit] };
  return undefined;
};
export const STYLE_SERVER_OPS = ['style_profile', 'style_pilot'] as const;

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

/** The looks offered in the chat since the person's last message, answered: their card stops asking (message_patch). */
export const offeredLooksAnswered = (doc: Pick<ComicDoc, 'conversation'>, picked: string): DocOp[] => {
  const said = Array.isArray(doc.conversation) ? doc.conversation : [];
  for (let i = said.length - 1; i >= 0 && said[i]?.role !== 'user'; i -= 1) {
    const m = said[i];
    if (!m?.cards?.some((c) => c?.type === 'style_presets' && !c.picked)) continue;
    return [{ op: 'message_patch', id: m.id, patch: { cards: m.cards.map((c) => (c?.type === 'style_presets' && !c.picked ? { ...c, picked } : c)) } }];
  }
  return [];
};

/**
 * A look set anywhere (the Look tab, a Library look, the person's drawings made to lead) is their answer to the looks the
 * chat holds: the card that offers looks stops asking and drawn looks stop waiting, in the same change, so the Book card
 * that waited for a look (workPlan.ts offerWaits) comes back by itself. A change that says `chosen` itself (an Undo) keeps it.
 */
export const withLookAnswered = (doc: Pick<ComicDoc, 'style' | 'conversation'>, ops: readonly DocOp[]): DocOp[] => {
  const words = ops.flatMap((op) => (op.op === 'style' ? [op.patch] : [])).find((p) => !!p.presetId || !!p.spec);
  const leads = ops.some((op) => op.op === 'style_lead' && op.lead === 'samples');
  if (!words && !leads) return [...ops];
  const says = ops.some((op) => op.op === 'style' && op.patch.chosen !== undefined);
  return [...ops, ...(looksWaiting(doc) && !says ? [{ op: 'style', patch: { chosen: true } } as DocOp] : []), ...offeredLooksAnswered(doc, words?.presetId || 'own')];
};

const mapRefs = (style: StyleBible, fn: (r: RefAsset) => RefAsset): RefAsset[] => {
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
    case 'style_pilot': {
      const pilot = op.pilot;
      if (!pilot) {
        if (!style.pilot) return doc;
        const next: StyleBible = { ...style };
        delete next.pilot;
        return withStyle(doc, next);
      }
      if (typeof pilot.pageId !== 'string' || !pilot.pageId || !['pass', 'miss', 'kept'].includes(pilot.verdict) || !Number.isFinite(pilot.at)) return doc;
      const clean: StylePilot = { pageId: pilot.pageId, verdict: pilot.verdict, at: pilot.at, ...(typeof pilot.key === 'string' && pilot.key ? { key: pilot.key } : {}) };
      if (JSON.stringify(clean) === JSON.stringify(style.pilot ?? null)) return doc;
      return withStyle(doc, { ...style, pilot: clean });
    }
    case 'style_trait': {
      const profile = style.profile;
      const found = findTrait(profile, op.id);
      if (!profile || !found) return doc;
      const was = found.trait;
      const t: StyleTrait = { ...was };
      if (op.choice !== undefined) {
        if (op.choice === null || !(Number.isInteger(op.choice) && op.choice >= 0 && op.choice < t.alts.length)) delete t.choice;
        else t.choice = op.choice;
      }
      if (op.custom !== undefined) {
        const words = (op.custom ?? '').trim();
        if (words) t.custom = words;
        else delete t.custom;
      }
      if (op.off !== undefined) {
        if (op.off) t.off = true;
        else delete t.off;
      }
      if (JSON.stringify(t) === JSON.stringify(was)) return doc;
      if (found.in === 'original' && profile.original) {
        const kitTraits = profile.original.traits.slice();
        kitTraits[found.at] = t;
        return withStyle(doc, { ...style, profile: { ...profile, original: { ...profile.original, traits: kitTraits } } });
      }
      const nextTraits = (profile.traits ?? []).slice();
      nextTraits[found.at] = t;
      return withStyle(doc, { ...style, profile: { ...profile, traits: nextTraits } });
    }
    case 'style_mix': {
      const profile = style.profile;
      const kit = profile?.original;
      if (!profile || !kit) return doc;
      const next = { ...kit };
      if (op.axis) {
        const mix = { ...(kit.mix ?? {}) };
        if (op.from === 'samples' || op.from === 'original') mix[op.axis] = op.from;
        else if (op.from === null) delete mix[op.axis];
        if (Object.keys(mix).length) next.mix = mix;
        else delete next.mix;
      }
      if (op.confirmed !== undefined) {
        if (op.confirmed) next.mixedAt = kit.mixedAt ?? op.at ?? profile.at;
        else delete next.mixedAt;
      }
      if (JSON.stringify(next) === JSON.stringify(kit)) return doc;
      return withStyle(doc, { ...style, profile: { ...profile, original: next } });
    }
    case 'style_tune': {
      const tune: StyleTune = { ...(style.tune ?? {}) };
      for (const key of TUNE_KEYS) {
        if (!(key in op.tune)) continue;
        const v = op.tune[key];
        if (v === null || v === undefined || v === 0 || !Number.isFinite(v)) delete tune[key];
        else tune[key] = Math.max(-2, Math.min(2, Math.round(v)));
      }
      const same = JSON.stringify(tune) === JSON.stringify(style.tune ?? {});
      if (same) return doc;
      const next: StyleBible = { ...style };
      if (Object.keys(tune).length) next.tune = tune;
      else delete next.tune;
      return withStyle(doc, next);
    }
    case 'style_look': {
      const profile = style.profile;
      if (!profile) return doc;
      const next: StyleProfile = { ...profile };
      if (op.name !== undefined) {
        const name = (op.name ?? '').trim();
        if (name) next.name = name;
        else delete next.name;
      }
      if (op.confirmed !== undefined) {
        if (op.confirmed) next.confirmedAt = profile.confirmedAt ?? op.at ?? profile.readAt ?? profile.at;
        else delete next.confirmedAt;
      }
      if (next.name === profile.name && next.confirmedAt === profile.confirmedAt) return doc;
      return withStyle(doc, { ...style, profile: next });
    }
  }
};

/** The tune's keys, in the order the card shows them. */
export const TUNE_KEYS: readonly (keyof StyleTune)[] = ['lines', 'colour', 'shading', 'detail', 'texture'];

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
    case 'style_trait': {
      const t = findTrait(style.profile, op.id)?.trait;
      if (!t) return [];
      return [{ op: 'style_trait', id: op.id, choice: t.choice ?? null, custom: t.custom ?? null, off: !!t.off }];
    }
    case 'style_tune': {
      const tune: { [K in keyof StyleTune]?: number | null } = {};
      for (const key of TUNE_KEYS) if (key in op.tune) tune[key] = style.tune?.[key] ?? null;
      return [{ op: 'style_tune', tune }];
    }
    case 'style_look': {
      const p = style.profile;
      if (!p) return [];
      // Confirmed again: back to the very stamp it had (`at`), so Undo is exact.
      const confirmed = op.confirmed !== undefined ? (p.confirmedAt !== undefined ? { confirmed: true, at: p.confirmedAt } : { confirmed: false }) : {};
      return [{ op: 'style_look', ...(op.name !== undefined ? { name: p.name ?? null } : {}), ...confirmed }];
    }
    case 'style_mix': {
      const kit = style.profile?.original;
      if (!kit) return [];
      const axis = op.axis ? { axis: op.axis, from: kit.mix?.[op.axis] ?? null } : {};
      const confirmed = op.confirmed !== undefined ? (kit.mixedAt !== undefined ? { confirmed: true, at: kit.mixedAt } : { confirmed: false }) : {};
      return [{ op: 'style_mix', ...axis, ...confirmed }];
    }
    default:
      return null;
  }
};
