// @vitest-environment node
// The same-hand eval's guard (STY-3, docs/features/style-from-drawings.md § Same hand). The eval itself spends on the
// owner's own key and is never run here: these checks only import the file (main() runs only as the entry point) and
// read its pure parts. Synthetic numbers only.
import { describe, expect, it } from 'vitest';
import { STYLE_PASS } from '../../shared/comic/style/thresholds.js';
import { EVAL_GEMINI_KEY_ENV, EVAL_KEY_ENV, evalGuard, evalPasses } from './styleEval.js';

const KEY = 'test-owner-key';

describe('the same-hand eval refuses unless the owner asked for it', () => {
  it('without --spend it refuses, whatever else is set', () => {
    const r = evalGuard([], { [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/--spend/);
    expect(evalGuard(['--pages', '4'], { [EVAL_KEY_ENV]: KEY }).ok).toBe(false);
    expect(evalGuard(['--spend=yes'], { [EVAL_GEMINI_KEY_ENV]: KEY }).ok).toBe(false);
  });

  it('in CI it refuses, even with --spend and a key', () => {
    const r = evalGuard(['--spend'], { CI: 'true', [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/CI/);
  });

  it('without the owner’s own key it refuses (a platform key is never read)', () => {
    for (const env of [{}, { [EVAL_KEY_ENV]: '   ' }, { OPENROUTER_API_KEY: KEY }, { GEMINI_API_KEY: KEY }]) {
      const r = evalGuard(['--spend'], env);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.reason).toContain(EVAL_KEY_ENV);
    }
  });

  it('with --spend and the owner’s key, outside CI, it may start (either route)', () => {
    expect(evalGuard(['--spend'], { [EVAL_KEY_ENV]: ` ${KEY} ` })).toEqual({ ok: true, keys: { openrouter: KEY } });
    expect(evalGuard(['--spend', '--pages', '2'], { [EVAL_GEMINI_KEY_ENV]: KEY })).toEqual({ ok: true, keys: { gemini: KEY } });
  });
});

describe('the eval judges by the studio’s own rule', () => {
  it('fit and sameHand both at their lines pass; either short misses; no answer judges the fit alone', () => {
    expect(evalPasses({ fit: { score: STYLE_PASS.fit, flags: [] }, sameHand: STYLE_PASS.sameHand })).toBe(true);
    expect(evalPasses({ fit: { score: STYLE_PASS.fit, flags: [] }, sameHand: STYLE_PASS.sameHand - 0.01 })).toBe(false);
    expect(evalPasses({ fit: { score: STYLE_PASS.fit - 0.01, flags: [] }, sameHand: 1 })).toBe(false);
    expect(evalPasses({ fit: { score: 0.9, flags: [] } })).toBe(true);
    expect(evalPasses({ fit: { score: 0.5, flags: ['too_polished'] } })).toBe(false);
  });
});
