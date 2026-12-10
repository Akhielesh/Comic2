// @vitest-environment node
// The drawn-to-the-layout eval's guard (LAY-2, docs/features/page-compositions.md § LAY-2). The eval itself spends on
// the owner's own key and is never run here: these checks only import the file (main() runs only as the entry point)
// and read its pure parts. Synthetic numbers only.
import { describe, expect, it } from 'vitest';
import { EVAL_GEMINI_KEY_ENV, EVAL_KEY_ENV, MIN_PAGES, evalGuard, withdrawAdvice, type FamilyRow } from './layoutEval.js';

const KEY = 'test-owner-key';

describe('the layout eval refuses unless the owner asked for it', () => {
  it('without --spend it refuses, whatever else is set', () => {
    const r = evalGuard([], { [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/--spend/);
    expect(evalGuard(['--pages', '3'], { [EVAL_KEY_ENV]: KEY }).ok).toBe(false);
    expect(evalGuard(['--spend=yes'], { [EVAL_GEMINI_KEY_ENV]: KEY }).ok).toBe(false);
  });

  it('in CI it refuses, even with --spend and a key', () => {
    const r = evalGuard(['--spend'], { CI: 'true', [EVAL_KEY_ENV]: KEY });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/CI/);
  });

  it('without the owner’s own key it refuses (a platform key is never read)', () => {
    for (const env of [{}, { [EVAL_KEY_ENV]: '   ' }, { OPENROUTER_API_KEY: KEY }, { GEMINI_API_KEY: KEY }, { STYLE_EVAL_OPENROUTER_KEY: KEY }]) {
      const r = evalGuard(['--spend'], env);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.reason).toContain(EVAL_KEY_ENV);
    }
  });

  it('with --spend and the owner’s key, outside CI, it may start (either route)', () => {
    expect(evalGuard(['--spend'], { [EVAL_KEY_ENV]: ` ${KEY} ` })).toEqual({ ok: true, keys: { openrouter: KEY } });
    expect(evalGuard(['--spend', '--families', 'action'], { [EVAL_GEMINI_KEY_ENV]: KEY })).toEqual({ ok: true, keys: { gemini: KEY } });
  });
});

describe('what the eval advises', () => {
  const row = (family: string, ok: number, loose: number, off: number, extra: Partial<FamilyRow> = {}): FamilyRow => ({
    model: 'Synthetic',
    family,
    pages: ok + loose + off,
    ok,
    loose,
    off,
    refused: 0,
    failed: 0,
    scores: [],
    usd: 0,
    ...extra
  });

  it('withdraws a family whose pages too often came out off, on any model; never on too few pages or refusals alone', () => {
    expect(withdrawAdvice([row('action', 6, 1, 1), row('manga', 2, 1, 3)])).toEqual(['manga']);
    expect(withdrawAdvice([row('action', 1, 0, 2)])).toEqual([]);
    expect(MIN_PAGES).toBeGreaterThan(3);
    expect(withdrawAdvice([row('editorial', 4, 0, 0, { refused: 6, pages: 10 })])).toEqual([]);
    expect(withdrawAdvice([row('action', 3, 0, 3), { ...row('action', 6, 0, 0), model: 'Other' }])).toEqual(['action']);
  });
});
