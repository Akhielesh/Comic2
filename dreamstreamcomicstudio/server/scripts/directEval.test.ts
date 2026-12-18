// @vitest-environment node
// The direct eval's guard and its thresholds (VIS-4, docs/features/direct.md § Show it with a drawing). The eval itself
// spends on the owner's own key and is never run here: these checks only import the file (main() runs only as the entry
// point) and read its pure parts. Synthetic numbers only.
import { describe, expect, it } from 'vitest';
import { EVAL_GEMINI_KEY_ENV, EVAL_KEY_ENV, POSE_MATCH_BAR, STRAY_BAR, STRAY_RE, evalGuard, thresholdsOf, type PickRow } from './directEval.js';

const KEY = 'test-owner-key';

describe('the direct eval refuses unless the owner asked for it', () => {
  it('without --spend it refuses, whatever else is set', () => {
    const r = evalGuard([], { [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/--spend/);
    expect(evalGuard(['--takes', '3'], { [EVAL_KEY_ENV]: KEY }).ok).toBe(false);
    expect(evalGuard(['--spend=yes'], { [EVAL_GEMINI_KEY_ENV]: KEY }).ok).toBe(false);
  });

  it('in CI it refuses, even with --spend and a key', () => {
    const r = evalGuard(['--spend'], { CI: 'true', [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/CI/);
  });

  it('without the owner’s own key it refuses (a platform key is never read)', () => {
    for (const env of [{}, { [EVAL_KEY_ENV]: '   ' }, { OPENROUTER_API_KEY: KEY }, { GEMINI_API_KEY: KEY }, { LAYOUT_EVAL_OPENROUTER_KEY: KEY }]) {
      const r = evalGuard(['--spend'], env);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.reason).toContain(EVAL_KEY_ENV);
    }
  });

  it('with --spend and the owner’s key, outside CI, it may start (either route)', () => {
    expect(evalGuard(['--spend'], { [EVAL_KEY_ENV]: ` ${KEY} ` })).toEqual({ ok: true, keys: { openrouter: KEY } });
    expect(evalGuard(['--spend', '--write'], { [EVAL_GEMINI_KEY_ENV]: KEY })).toEqual({ ok: true, keys: { gemini: KEY } });
  });
});

describe('what the eval records', () => {
  const row = (pick: string, yes: number, close: number, missed: number, extra: Partial<PickRow> = {}): PickRow => ({
    model: 'Synthetic', pick, takes: yes + close + missed, yes, close, missed, unread: 0, stray: 0, refused: 0, failed: 0, usd: 0, ...extra
  });

  it('the flag waits on both bars: pose match at least 70% and stray guide lines on 2% of pages or fewer', () => {
    expect(POSE_MATCH_BAR).toBe(0.7);
    expect(STRAY_BAR).toBe(0.02);
    const ready = thresholdsOf([row('pose:figure', 8, 1, 1), row('doodle', 0, 0, 0, { takes: 40 }), row('shot:close_up', 3, 0, 0)]);
    expect(ready).toMatchObject({ poseMatch: 0.8, stray: 0, ready: true });
    expect(thresholdsOf([row('pose:figure', 6, 2, 2)]).ready).toBe(false);
    expect(thresholdsOf([row('pose:figure', 9, 0, 1, { stray: 1 })]).stray).toBe(0.1);
    // Refusals and failures are never counted as drawn pages; nothing read is no rate at all.
    expect(thresholdsOf([row('pose:figure', 0, 0, 0, { takes: 3, refused: 3 })])).toMatchObject({ poseMatch: null, stray: null, ready: false });
  });

  it('reads the page check’s guide-marks words as stray lines', () => {
    for (const issue of ['Panel 1: stray guide lines', 'A stick figure is visible in panel 1', 'scribbles left in the sky']) expect(STRAY_RE.test(issue)).toBe(true);
    expect(STRAY_RE.test('The fox’s scarf changes colour')).toBe(false);
  });
});
