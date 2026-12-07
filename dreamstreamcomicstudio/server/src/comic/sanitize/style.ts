// Client-patch sanitizers of "Your drawings lead" (style-from-drawings.md):
//
//   style_lead    the drawings lead the look (Exactly like mine | Inspired by them), or the style words lead again; only
//                 with COMIC_STYLE_SAMPLES on for this person and at least one drawing in Style. Handing the look back
//                 (null) is always allowed, flag or not, so an Undo never sticks.
//   style_sample  one drawing in Style starred (one per comic), hidden (kept, not sent) or only an inspiration.
//   style_trait   one trait of the read corrected: an alternative picked (an index the trait has), "Say it your way"
//                 (plain words, ≤ 90, no artist, brand, age or person word; the person's own capitals stay) or struck.
//   style_tune    the Look's measured steps (Lines, Colour, Detail…): integers -2..2, null clears one.
//   style_look    the Look's name (plain words, ≤ 40, the same rules as a trait) and "Looks right"; the confirmation's
//                 time is the server's (an Undo may put back the exact earlier stamp, never one in the future).
//   style_mix     STY-5: with a Studio Original's look beside the drawings, one trait axis follows the other source (a
//                 known axis; null back to the default) and/or "Mix them" answered (its time is the server's, as above).
//
// Published art (the read says so) is inspiration only (owner decision 10): style_lead refuses 'exact' while it does.
// A young creator's own drawings are drawn Exactly (§ Kids: "Exactly only"): their 'inspired' is set to 'exact', unless
// the art is published (Inspired only) or only a Library look leads (its pictures are STYLE SOURCES, Inspired by default).
//
// Each op is rebuilt from known keys only. A client never writes a drawing's measured hand, the set's profile, what the
// read learned or where a drawing came from: style_profile is a server op (style/measure.ts, style/readRun.ts).

import type { DocOp } from '../../../../shared/comic/ops.js';
import { styleSamplesOn, youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { isLibraryLook } from '../../../../shared/comic/style/mix.js';
import { styleSamplesOf } from '../../../../shared/comic/style/sampleSet.js';
import { findTrait, TUNE_KEYS } from '../../../../shared/comic/style/ops.js';
import { TRAIT_AXES } from '../../../../shared/comic/style/traits.js';
import { LOOK_NAME_MAX, TRAIT_CUSTOM_MAX } from '../../../../shared/comic/style/traits.js';
import type { OpSanitizer } from '../extensions.js';
import { personWords } from '../style/read.js';
import { StudioError } from '../types.js';

type Op<K extends DocOp['op']> = Extract<DocOp, { op: K }>;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });

const onlyKeys = (o: Record<string, unknown>, keys: readonly string[], what: string) => {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) throw bad(`Only ${what} can be changed here.`);
};

/** Only a Library look's pictures in Style (a Studio Original's crops, a preset's preview), hidden ones too. */
const libraryOnly = (doc: Pick<ComicDoc, 'style'>): boolean => {
  const refs = doc.style.refs ?? [];
  return refs.length > 0 && refs.every(isLibraryLook);
};

const lead: OpSanitizer<Op<'style_lead'>> = {
  op: 'style_lead',
  sanitize(doc, op, ctx) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'lead', 'strength'], 'whether your drawings lead the look');
    if (op.lead !== 'samples' && op.lead !== null) throw bad('Should your drawings lead the look?');
    let strength = op.strength;
    if (strength !== undefined && strength !== null && strength !== 'exact' && strength !== 'inspired') throw bad('Exactly like your drawings, or inspired by them?');
    if (op.lead === 'samples') {
      if (!styleSamplesOn(ctx.caps)) throw new StudioError('NOT_AVAILABLE', "Drawing a comic from your drawings isn't available yet.", { status: 403 });
      if (!styleSamplesOf(doc).length) throw bad('Add a drawing to Style first.');
    }
    // Published art is inspiration only: "Exactly like mine" stays off while the read says so. No strength (an Undo's
    // null, or none set yet) draws exactly, so a samples lead on published art is set to Inspired instead.
    if (doc.style.profile?.published) {
      if (strength === 'exact') throw bad('These look like published art, so I can only use them as inspiration.');
      if (op.lead === 'samples' && (strength === undefined ? doc.style.strength : strength) !== 'inspired') strength = 'inspired';
    }
    // Exactly only for a young creator's own drawings (never published art, never a Library look on its own).
    if (op.lead === 'samples' && strength === 'inspired' && youngCreatorOf(ctx.caps) && !doc.style.profile?.published && !libraryOnly(doc)) strength = 'exact';
    return { op: 'style_lead', lead: op.lead, ...(strength !== undefined ? { strength } : {}) };
  }
};

const sample: OpSanitizer<Op<'style_sample'>> = {
  op: 'style_sample',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'path', 'best', 'hidden', 'role'], 'whether a drawing is starred, hidden or only an inspiration');
    if (typeof op.path !== 'string' || !(doc.style.refs ?? []).some((r) => r.path === op.path)) throw bad('That drawing is no longer in Style.');
    const out: Op<'style_sample'> = { op: 'style_sample', path: op.path };
    if (op.best !== undefined) {
      if (typeof op.best !== 'boolean') throw bad('Star this drawing?');
      out.best = op.best;
    }
    if (op.hidden !== undefined) {
      if (typeof op.hidden !== 'boolean') throw bad('Hide this drawing?');
      out.hidden = op.hidden;
    }
    if (op.role !== undefined) {
      if (op.role !== null && op.role !== 'sample' && op.role !== 'inspiration') throw bad('Is this drawing how you draw, or only an inspiration?');
      out.role = op.role;
    }
    if (out.best === undefined && out.hidden === undefined && out.role === undefined) throw bad('Nothing to change.');
    return out;
  }
};

/** Words the person typed for a trait or the Look's name: plain, bounded and allowed, else a 400 that says why. */
const ownWords = (raw: unknown, max: number, what: string): string => {
  if (typeof raw !== 'string') throw bad(`What should ${what} say?`);
  const words = personWords(raw, max);
  if (raw.trim() && !words) throw bad(`Describe ${what} in plain words about the drawing (no names of artists, brands or people).`);
  return words;
};

const trait: OpSanitizer<Op<'style_trait'>> = {
  op: 'style_trait',
  sanitize(doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'id', 'choice', 'custom', 'off'], 'what the drawings do');
    const t = typeof op.id === 'string' ? findTrait(doc.style.profile, op.id)?.trait : undefined;
    if (!t) throw bad('That line of the Look is no longer there.');
    const out: Op<'style_trait'> = { op: 'style_trait', id: t.id };
    if (op.choice !== undefined) {
      if (op.choice !== null && !(Number.isInteger(op.choice) && op.choice >= 0 && op.choice < t.alts.length)) throw bad('Pick one of the choices shown.');
      out.choice = op.choice;
    }
    if (op.custom !== undefined) {
      out.custom = op.custom === null ? null : ownWords(op.custom, TRAIT_CUSTOM_MAX, 'this line') || null;
    }
    if (op.off !== undefined) {
      if (typeof op.off !== 'boolean') throw bad('Keep this, or leave it out?');
      out.off = op.off;
    }
    if (out.choice === undefined && out.custom === undefined && out.off === undefined) throw bad('Nothing to change.');
    return out;
  }
};

const tune: OpSanitizer<Op<'style_tune'>> = {
  op: 'style_tune',
  sanitize(_doc, op) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'tune'], 'the Look’s steps');
    const raw = op.tune as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad('Which step should change?');
    const keys = Object.keys(raw);
    if (!keys.length || keys.some((k) => !(TUNE_KEYS as readonly string[]).includes(k))) throw bad('Only lines, colour, shading, detail and texture have steps.');
    const out: Op<'style_tune'>['tune'] = {};
    for (const k of keys as (keyof Op<'style_tune'>['tune'])[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (v === null) out[k] = null;
      else if (typeof v === 'number' && Number.isInteger(v) && v >= -2 && v <= 2) out[k] = v;
      else throw bad('Each step is a whole number from -2 to 2.');
    }
    return { op: 'style_tune', tune: out };
  }
};

const look: OpSanitizer<Op<'style_look'>> = {
  op: 'style_look',
  sanitize(doc, op, ctx) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'name', 'confirmed', 'at'], 'the Look’s name and whether it looks right');
    const profile = doc.style.profile;
    if (!profile) throw bad('Add a drawing to Style first.');
    const out: Op<'style_look'> = { op: 'style_look' };
    if (op.name !== undefined) out.name = op.name === null ? null : ownWords(op.name, LOOK_NAME_MAX, 'the Look’s name') || null;
    if (op.confirmed !== undefined) {
      if (typeof op.confirmed !== 'boolean') throw bad('Does it look right?');
      out.confirmed = op.confirmed;
      if (op.confirmed) {
        // The server's time; an Undo may put back the exact earlier stamp (never one in the future, never before the read).
        const floor = profile.readAt ?? profile.at ?? 0;
        out.at = typeof op.at === 'number' && Number.isFinite(op.at) && op.at >= floor && op.at <= ctx.now ? op.at : ctx.now;
      }
    }
    if (out.name === undefined && out.confirmed === undefined) throw bad('Nothing to change.');
    return out;
  }
};

const mix: OpSanitizer<Op<'style_mix'>> = {
  op: 'style_mix',
  sanitize(doc, op, ctx) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'axis', 'from', 'confirmed', 'at'], 'which look each line follows');
    const profile = doc.style.profile;
    if (!profile?.original) throw bad('Add a Studio Original’s look first.');
    const out: Op<'style_mix'> = { op: 'style_mix' };
    if (op.axis !== undefined) {
      if (!(TRAIT_AXES as readonly string[]).includes(op.axis as string)) throw bad('Which line of the Look?');
      if (op.from !== null && op.from !== 'samples' && op.from !== 'original') throw bad('Your drawings, or the Original?');
      out.axis = op.axis;
      out.from = op.from;
    } else if (op.from !== undefined) throw bad('Which line of the Look?');
    if (op.confirmed !== undefined) {
      if (typeof op.confirmed !== 'boolean') throw bad('Mix them?');
      out.confirmed = op.confirmed;
      if (op.confirmed) {
        const floor = profile.at ?? 0;
        out.at = typeof op.at === 'number' && Number.isFinite(op.at) && op.at >= floor && op.at <= ctx.now ? op.at : ctx.now;
      }
    }
    if (out.axis === undefined && out.confirmed === undefined) throw bad('Nothing to change.');
    return out;
  }
};

export const STYLE_SANITIZERS: OpSanitizer[] = [lead, sample, trait, tune, look, mix] as unknown as OpSanitizer[];
