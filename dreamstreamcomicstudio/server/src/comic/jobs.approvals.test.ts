// Approvals that "Never ask" cannot skip, and the writer's holds (ag-plan bug fixes):
//   code-studio-never-ask-bypasses-approve: a governed person cannot turn approvals off (patch refused; a stored 'never'
//     reads as 'big'); under 'never' the plan review, the first drawing and a per-turn ceiling still ask; style tests
//     still start at once (the daily house runner).
//   code-server-draft-hold-parallel: parallel writer calls each hold their own bound; the holds add up.
//   code-server-nokey-copy: the no-key notice is worded from what was asked.
// Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import type { SpendEstimate } from '../../../shared/comic/models.js';
import {
  NEVER_ASK_GOVERNED_TEXT,
  NEVER_ASK_TURN_CEILING_USD,
  confirmPolicyFor,
  directAskWaits,
  gateDecision,
  neverAskOffFor,
  noKeyText,
  pendingUsdOf,
  sanitizePatchOps,
  writerHolds
} from './jobs.js';
import { lakeDoc, newSession, plannedDoc } from './orchestrator.fakes.js';
import { createDirectorTurn, forcedGateReason } from './tools.js';
import { StudioError } from './types.js';

const estimate = (usd: number): SpendEstimate => ({ usd, imageCount: 1, model: 'Nano Banana 2.1', lines: [] });
const GOVERNED: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 80, exhausted: false, pctPerStandardPage: 1 } };
const OWN_KEY: StudioCaps = { ...DEFAULT_CAPS, byok: true };
const sanitizeCtx = (caps: StudioCaps) => ({ userId: 'u_test', caps, rating: 'PG-13' as const, now: 1 });
const withConfirm = (doc: ComicDoc, confirm: ComicDoc['settings']['confirm']): ComicDoc => ({ ...doc, settings: { ...doc.settings, confirm } });

describe('never ask for governed people', () => {
  it('a governed settings patch to "never" is refused; an own-key one is kept', () => {
    const doc = plannedDoc();
    const ops = [{ op: 'settings', patch: { confirm: 'never' } }];
    let thrown: unknown;
    try {
      sanitizePatchOps(doc, ops, sanitizeCtx(GOVERNED));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(StudioError);
    expect((thrown as StudioError).code).toBe('FORBIDDEN');
    expect((thrown as StudioError).userMessage).toBe(NEVER_ASK_GOVERNED_TEXT);
    expect(NEVER_ASK_GOVERNED_TEXT).not.toMatch(/\$/);
    expect(sanitizePatchOps(doc, ops, sanitizeCtx(OWN_KEY))).toEqual([{ op: 'settings', patch: { confirm: 'never' } }]);
    // Asking for more approvals stays open to everyone.
    expect(sanitizePatchOps(doc, [{ op: 'settings', patch: { confirm: 'always' } }], sanitizeCtx(GOVERNED))).toEqual([{ op: 'settings', patch: { confirm: 'always' } }]);
  });

  it('a stored "never" reads as "big" for a governed person', () => {
    expect(confirmPolicyFor({ confirm: 'never' }, true)).toBe('big');
    expect(confirmPolicyFor({ confirm: 'never' }, false)).toBe('never');
    expect(confirmPolicyFor({ confirm: 'always' }, true)).toBe('always');
    const doc = withConfirm(plannedDoc(), 'never');
    doc.settings.bigSpendUsd = 0.5;
    doc.planStatus = 'approved';
    // A director spend over the big line asks a governed person, not an own-key one.
    expect(gateDecision(doc, estimate(0.8), false, { governed: true })).toBe('policy');
    expect(gateDecision(doc, estimate(0.8), false, { governed: false })).toBeNull();
    // A small direct ask over the line waits for Approve only for the governed person.
    expect(directAskWaits(doc, estimate(0.8), 0, true)).toBe(true);
    expect(directAskWaits(doc, estimate(0.8), 0, false)).toBe(false);
  });

  it('under "never", the plan review, the first drawing and a per-turn ceiling still ask', () => {
    const doc = withConfirm(lakeDoc(), 'never');
    const pages = { type: 'render_pages' as const };
    // The director's guard carries them (forcedGateReason → forceGate); "no draw intent" alone is skipped.
    expect(gateDecision(doc, estimate(0.07), false, { action: pages, forceGate: 'first_render' })).toBe('first_render');
    expect(gateDecision(doc, estimate(0.07), false, { action: pages, forceGate: 'plan_review' })).toBe('plan_review');
    expect(gateDecision(doc, estimate(0.07), false, { action: pages, forceGate: 'no_intent' })).toBeNull();
    // The person's own click still starts at once.
    expect(gateDecision(doc, estimate(0.07), true, { action: pages, forceGate: 'first_render' })).toBeNull();
    // A turn that already started most of the ceiling asks for the rest.
    expect(gateDecision(doc, estimate(1), false, { priorUsd: NEVER_ASK_TURN_CEILING_USD - 0.5 })).toBe('policy');
    expect(gateDecision(doc, estimate(0.4), false, { priorUsd: NEVER_ASK_TURN_CEILING_USD - 0.5 })).toBeNull();
  });

  it('the director guard: pages still wait under "never" (unless the person said to skip review); style tests do not', () => {
    const doc = withConfirm(lakeDoc(), 'never');
    const draw = createDirectorTurn({ userText: 'draw it', drawIntent: 'explicit' });
    expect(forcedGateReason(doc, draw, 'pages')).toBe('plan_review');
    doc.planStatus = 'approved';
    expect(forcedGateReason(doc, draw, 'pages')).toBe('first_render');
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'just draw it now', drawIntent: 'explicit' }), 'pages')).toBeUndefined();
    // The daily house runner: style tests under "never" start at once, ask or not.
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'ok', drawIntent: 'none' }), 'style')).toBeUndefined();
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'ok', drawIntent: 'none' }), 'sheets')).toBeUndefined();
    // A governed person's stored "never" is 'big': no intent asks, and a style test asks.
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'ok', drawIntent: 'none' }), 'sheets', { governed: true })).toBe('no_intent');
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'ok', drawIntent: 'none' }), 'style', { governed: true })).toBe('no_intent');
  });
});

describe('never ask for young creators (on any plan)', () => {
  const YOUNG_OWN_KEY: StudioCaps = { ...OWN_KEY, youngCreator: true };

  it('"Never ask" is off for a young creator even on an own key, and for the allowance; an older own-key person keeps it', () => {
    expect(neverAskOffFor({ caps: YOUNG_OWN_KEY })).toBe(true);
    expect(neverAskOffFor({ caps: GOVERNED })).toBe(true);
    expect(neverAskOffFor({ caps: OWN_KEY })).toBe(false);
    // The request's own caps win over the context's.
    expect(neverAskOffFor({ caps: OWN_KEY }, { caps: YOUNG_OWN_KEY })).toBe(true);
  });

  it('a young creator’s stored "never" (set before the account was theirs) reads as "big": a big spend waits for Approve', () => {
    const doc = withConfirm(plannedDoc(), 'never');
    doc.settings.bigSpendUsd = 0.5;
    doc.planStatus = 'approved';
    const off = neverAskOffFor({ caps: YOUNG_OWN_KEY });
    expect(gateDecision(doc, estimate(0.8), false, { governed: off })).toBe('policy');
    expect(directAskWaits(doc, estimate(0.8), 0, off)).toBe(true);
    expect(forcedGateReason(doc, createDirectorTurn({ userText: 'ok', drawIntent: 'none' }), 'style', { governed: off })).toBe('no_intent');
  });
});

describe('writer holds (parallel calls add up)', () => {
  it('two calls in flight hold both bounds; each releases only its own; settled spend replaces the bound', () => {
    const session = newSession(plannedDoc());
    const tracker = { usd: 0 };
    const holds = writerHolds(session, tracker);
    const a = holds.hold(0.03);
    const b = holds.hold(0.05);
    expect(pendingUsdOf(session)).toBeCloseTo(0.08, 6);
    // Call a settles at 0.01: the tracker carries it, its bound goes.
    tracker.usd = 0.01;
    a();
    expect(pendingUsdOf(session)).toBeCloseTo(0.06, 6);
    a();
    expect(pendingUsdOf(session)).toBeCloseTo(0.06, 6);
    tracker.usd = 0.03;
    b();
    expect(pendingUsdOf(session)).toBeCloseTo(0.03, 6);
    holds.close();
    expect(pendingUsdOf(session)).toBe(0);
  });

  it('a call the budget cannot cover (with the calls already in flight) is refused before it holds', () => {
    const doc = plannedDoc();
    doc.settings = { ...doc.settings, budgetUsd: 0.1 };
    doc.spend = { ...doc.spend, totalUsd: 0.02 };
    const session = newSession(doc);
    const holds = writerHolds(session, { usd: 0 });
    holds.hold(0.04);
    holds.hold(0.03);
    // 0.02 spent + 0.07 in flight: one more 0.02 call would cross the 0.10 cap.
    expect(() => holds.hold(0.02)).toThrow(/budget/i);
    expect(pendingUsdOf(session)).toBeCloseTo(0.07, 6);
    holds.close();
    expect(pendingUsdOf(session)).toBe(0);
  });
});

describe('no-key notice', () => {
  it('names what was asked, and the saved plan only when pages exist', () => {
    expect(noKeyText({ pages: [] }, 'the cover')).toBe('For the cover, connect a Gemini or OpenRouter key in Settings.');
    expect(noKeyText(plannedDoc(), 'page 3')).toBe('Your plan is saved. For page 3, connect a Gemini or OpenRouter key in Settings.');
    expect(noKeyText({ pages: [] }, '  ')).toBe('For this, connect a Gemini or OpenRouter key in Settings.');
  });
});
