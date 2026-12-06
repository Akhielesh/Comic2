// style_mix through the sanitizer (STY-5; style-from-drawings.md § Mix with my drawings): only with a Studio Original's
// look on the comic, a known axis, a known source (or null back to the default), and "Mix them" stamped with the
// server's time. Kit traits are corrected with style_trait like the read's own. Synthetic drawings.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { createEmptyDoc, type ComicDoc, type StyleProfile } from '../../../../shared/comic/doc.js';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../../../../shared/comic/originalStyles.js';
import { centreOf, STYLE_MEASURES } from '../../../../shared/comic/style/fingerprint.js';
import type { SanitizeCtx } from '../extensions.js';
import { sanitizePatchOps } from '../jobs.js';
import { OP_SANITIZERS } from './index.js';

const NOW = 5_000;
const ctx: SanitizeCtx = { userId: 'user-1', caps: { ...DEFAULT_CAPS, styleSamples: true }, rating: 'PG-13', now: NOW };
const docOf = (withKit: boolean): ComicDoc => {
  const d = createEmptyDoc('doc_mix', 'Mix', 1);
  const fp = ORIGINAL_STYLE_KITS.fox.fp;
  const profile: StyleProfile = {
    v: 1, key: 'k1', status: 'measured', at: 100, samples: ['d1.png'], palette: [], centre: centreOf([fp]),
    bands: Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0, 1]])) as StyleProfile['bands'],
    ...(withKit ? { original: originalLookOf(ORIGINAL_STYLE_KITS.fox) } : {})
  };
  d.style = { ...d.style, lead: 'samples', strength: 'inspired', profile };
  return d;
};

describe('style_mix sanitizer', () => {
  it('is registered', () => {
    expect(OP_SANITIZERS.style_mix?.op).toBe('style_mix');
  });

  it('swaps a known axis to a known source, or back to the default', () => {
    const doc = docOf(true);
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', axis: 'colour', from: 'samples' }], ctx)).toEqual([{ op: 'style_mix', axis: 'colour', from: 'samples' }]);
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', axis: 'lines', from: null }], ctx)).toEqual([{ op: 'style_mix', axis: 'lines', from: null }]);
    expect(() => sanitizePatchOps(doc, [{ op: 'style_mix', axis: 'hair', from: 'samples' }], ctx)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'style_mix', axis: 'colour', from: 'web' }], ctx)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'style_mix', from: 'samples' }], ctx)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'style_mix' }], ctx)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'style_mix', axis: 'colour', from: 'samples', path: 'x' }], ctx)).toThrow();
  });

  it('"Mix them" takes the server’s time; an Undo may put back an earlier stamp, never a future one', () => {
    const doc = docOf(true);
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', confirmed: true }], ctx)[0]).toEqual({ op: 'style_mix', confirmed: true, at: NOW });
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', confirmed: true, at: 200 }], ctx)[0]).toMatchObject({ at: 200 });
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', confirmed: true, at: NOW + 1 }], ctx)[0]).toMatchObject({ at: NOW });
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', confirmed: true, at: 50 }], ctx)[0]).toMatchObject({ at: NOW });
    expect(sanitizePatchOps(doc, [{ op: 'style_mix', confirmed: false }], ctx)[0]).toEqual({ op: 'style_mix', confirmed: false });
  });

  it('is refused with no Studio Original’s look on the comic', () => {
    expect(() => sanitizePatchOps(docOf(false), [{ op: 'style_mix', axis: 'colour', from: 'samples' }], ctx)).toThrow(/Studio Original/);
  });

  it('a kit trait is corrected like the read’s own; names are still refused', () => {
    const doc = docOf(true);
    expect(sanitizePatchOps(doc, [{ op: 'style_trait', id: 'o-fox-colour', choice: 0 }], ctx)).toHaveLength(1);
    expect(sanitizePatchOps(doc, [{ op: 'style_trait', id: 'o-fox-colour', off: true }], ctx)).toHaveLength(1);
    expect(() => sanitizePatchOps(doc, [{ op: 'style_trait', id: 'o-fox-colour', custom: 'drawn like Disney' }], ctx)).toThrow();
    expect(() => sanitizePatchOps(doc, [{ op: 'style_trait', id: 'o-harbor-colour', off: true }], ctx)).toThrow();
  });
});
