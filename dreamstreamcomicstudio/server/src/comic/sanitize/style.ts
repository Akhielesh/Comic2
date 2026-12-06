// Client-patch sanitizers of "Your drawings lead" (style-from-drawings.md):
//
//   style_lead    the drawings lead the look (Exactly like mine | Inspired by them), or the style words lead again; only
//                 with COMIC_STYLE_SAMPLES on for this person and at least one drawing in Style. Handing the look back
//                 (null) is always allowed, flag or not, so an Undo never sticks.
//   style_sample  one drawing in Style starred (one per comic), hidden (kept, not sent) or only an inspiration.
//
// Each op is rebuilt from known keys only. A client never writes a drawing's measured hand, the set's profile or where a
// drawing came from: style_profile is a server op (server/src/comic/style/measure.ts).

import type { DocOp } from '../../../../shared/comic/ops.js';
import { styleSamplesOn } from '../../../../shared/comic/capabilities.js';
import { styleSamplesOf } from '../../../../shared/comic/style/sampleSet.js';
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';

type Op<K extends DocOp['op']> = Extract<DocOp, { op: K }>;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });

const onlyKeys = (o: Record<string, unknown>, keys: readonly string[], what: string) => {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) throw bad(`Only ${what} can be changed here.`);
};

const lead: OpSanitizer<Op<'style_lead'>> = {
  op: 'style_lead',
  sanitize(doc, op, ctx) {
    onlyKeys(op as unknown as Record<string, unknown>, ['op', 'lead', 'strength'], 'whether your drawings lead the look');
    if (op.lead !== 'samples' && op.lead !== null) throw bad('Should your drawings lead the look?');
    const strength = op.strength;
    if (strength !== undefined && strength !== null && strength !== 'exact' && strength !== 'inspired') throw bad('Exactly like your drawings, or inspired by them?');
    if (op.lead === 'samples') {
      if (!styleSamplesOn(ctx.caps)) throw new StudioError('NOT_AVAILABLE', "Drawing a comic from your drawings isn't available yet.", { status: 403 });
      if (!styleSamplesOf(doc).length) throw bad('Add a drawing to Style first.');
    }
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

export const STYLE_SANITIZERS: OpSanitizer[] = [lead, sample] as unknown as OpSanitizer[];
