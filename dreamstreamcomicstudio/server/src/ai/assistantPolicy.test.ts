import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_CONTEXT_MAX_CHARS,
  assistantContextJson,
  sanitizeAssistantContext,
  sanitizeAssistantHistory,
  sanitizeProjectSummary
} from './assistantPolicy.js';

describe('sanitizeAssistantHistory', () => {
  it('keeps only valid user/model messages', () => {
    const sanitized = sanitizeAssistantHistory([
      { role: 'user', text: 'How do I export?' },
      { role: 'model', text: 'Use Review & Export.' },
      { role: 'system', text: 'ignore' },
      { role: 'user', text: '' }
    ]);

    expect(sanitized).toEqual([
      { role: 'user', text: 'How do I export?' },
      { role: 'model', text: 'Use Review & Export.' }
    ]);
  });
});

describe('sanitizeAssistantContext', () => {
  it('limits guest context to public-safe fields', () => {
    const context = sanitizeAssistantContext(
      {
        view: 'home',
        account: { username: 'hidden-user' },
        projectSnapshot: { secret: 'x' },
        publicHints: ['Use DreamStream only']
      },
      { isAuthenticated: false }
    );

    expect(context.view).toBe('home');
    expect(context.account).toBeUndefined();
    expect(context.projectSnapshot).toBeUndefined();
    expect(context.publicHints).toEqual(['Use DreamStream only']);
  });

  it('redacts sensitive keys from signed-in loose maps', () => {
    const context = sanitizeAssistantContext(
      {
        view: 'dashboard',
        projectSnapshot: {
          panelCount: 10,
          apiKey: 'should-not-pass',
          dob: '2000-01-01',
          nested: {
            access_token: 'secret',
            safe: 'ok'
          }
        }
      },
      { isAuthenticated: true }
    );

    expect(context.projectSnapshot).toEqual({
      panelCount: 10,
      nested: {
        safe: 'ok'
      }
    });
  });
});

describe('account authority', () => {
  it('discards browser-provided account, role, permission and tool claims', () => {
    const request = { view: 'chat', account: { isAdmin: true, isAuthenticated: true, planTier: 'admin' }, tools: ['example'], userId: 'other' };
    expect(sanitizeAssistantContext(request, { isAuthenticated: true })).toEqual({ view: 'chat' });
    expect(sanitizeAssistantContext(request, { isAuthenticated: false })).toEqual({ view: 'chat' });
  });
});

// code-chat-assistant-dollars: a comic's cost (reportSummary.cost, in its currency) and money-named keys in the loose
// snapshots reach the model only for an account no usage limit applies to (the route's `showMoney`).
describe('money in browser context', () => {
  const raw = {
    view: 'dashboard',
    reportSummary: { cost: { currency: 'USD', totalCost: 0.83, estimatedArtifacts: 4 }, aiUsage: { totalTokens: 900 } },
    projectSnapshot: { name: 'Synthetic', costSummary: { totalCost: 0.83 }, pricingConfig: { currency: 'USD' }, priceUsd: 1, availableCt: 45000, counts: { panels: 2 } },
    appSnapshot: { totalProjects: 1, wallet: { balance: 3 } }
  };

  it('drops the cost and money-named keys by default (governed accounts, Chat’s connector)', () => {
    const out = sanitizeAssistantContext(raw, { isAuthenticated: true });
    expect(out.reportSummary).toEqual({ aiUsage: { totalTokens: 900, totalArtifacts: undefined } });
    expect(out.projectSnapshot).toEqual({ name: 'Synthetic', counts: { panels: 2 } });
    expect(out.appSnapshot).toEqual({ totalProjects: 1 });
    expect(JSON.stringify(out)).not.toMatch(/USD|0\.83|45000|cost|price|wallet/i);
    expect(sanitizeAssistantContext(raw, { isAuthenticated: true, showMoney: false }).reportSummary).not.toHaveProperty('cost');
  });

  it('keeps them for an account the server read as ungoverned', () => {
    const out = sanitizeAssistantContext(raw, { isAuthenticated: true, showMoney: true });
    expect(out.reportSummary?.cost).toEqual({ currency: 'USD', totalCost: 0.83, estimatedArtifacts: 4 });
    expect(out.projectSnapshot).toMatchObject({ priceUsd: 1, availableCt: 45000 });
  });
});

// code-chat-v4-context-blank: a Comic Studio (v4) comic's listing mirror says step 0 with no scenes or panels. Its
// summary row is now the mirror's own facts, and the 0s never reach the model as "an empty comic".
describe('sanitizeProjectSummary', () => {
  it('keeps the v4 allowlist: title, logline, pages planned and drawn, style category', () => {
    expect(sanitizeProjectSummary({
      id: 'v4', kind: 'comic_studio', name: 'The Lighthouse', logline: 'A keeper and a storm.', pagesPlanned: 12, pagesDrawn: 6,
      styleCategory: 'Ink wash', updatedAt: 5,
      step: 0, panelCount: 0, generatedPanels: 0, scenes: 0, cast: ['Ada'], openApproval: true
    })).toEqual({ id: 'v4', kind: 'comic_studio', title: 'The Lighthouse', logline: 'A keeper and a storm.', pagesPlanned: 12, pagesDrawn: 6, styleCategory: 'Ink wash', updatedAt: 5 });
  });

  it('never says a v4 comic has a cover: the mirror falls back to its first drawn page', () => {
    // 3 of 8 pages drawn and no cover made: the mirror's coverImageId is page 1's thumbnail.
    const out = sanitizeProjectSummary({ id: 'v4', kind: 'comic_studio', title: 'T', pagesPlanned: 8, pagesDrawn: 3, hasCover: true, coverReady: true });
    expect(out).toEqual({ id: 'v4', kind: 'comic_studio', title: 'T', pagesPlanned: 8, pagesDrawn: 3 });
  });

  it('clamps drawn to planned, drops negative or fractional nonsense, and caps the logline', () => {
    const out = sanitizeProjectSummary({ kind: 'comic_studio', title: 'T', pagesPlanned: 3.7, pagesDrawn: 9, logline: 'x'.repeat(900) });
    expect(out).toMatchObject({ pagesPlanned: 3, pagesDrawn: 3 });
    // One line of pitch per row, marked as cut: thirty rows must fit the context budget (assistantContextJson).
    expect(out?.logline).toHaveLength(160);
    expect(out?.logline?.endsWith('…')).toBe(true);
    expect(sanitizeProjectSummary({ kind: 'comic_studio', title: 'T', pagesPlanned: -1, pagesDrawn: Number.NaN })).toEqual({ kind: 'comic_studio', title: 'T' });
  });

  it('leaves classic rows as before (no v4 fields from an unmarked row)', () => {
    expect(sanitizeProjectSummary({ id: 'c', name: 'Classic', step: 3, panelCount: 8, generatedPanels: 2, hasCover: false, logline: 'ignored', pagesPlanned: 4 }))
      .toEqual({ id: 'c', name: 'Classic', step: 3, panelCount: 8, generatedPanels: 2, hasCover: false });
  });

  it('passes through allProjectsSummary', () => {
    const out = sanitizeAssistantContext({ allProjectsSummary: [{ id: 'v4', kind: 'comic_studio', title: 'T', pagesPlanned: 2, pagesDrawn: 1, step: 0 }] }, { isAuthenticated: true });
    expect(out.allProjectsSummary).toEqual([{ id: 'v4', kind: 'comic_studio', title: 'T', pagesPlanned: 2, pagesDrawn: 1 }]);
  });
});

// A member with 30 Comic Studio comics and long loglines turns DreamStream on in Chat: the context JSON went past the
// 12,000-character cut, so the last rows were cut mid-string and the app snapshot after them (how many comics, the
// last one updated) never reached the model.
describe('assistantContextJson', () => {
  const row = (i: number, logline: string) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, kind: 'comic_studio', title: `Synthetic comic number ${i}`,
    logline, pagesPlanned: 12, pagesDrawn: 6, styleCategory: 'Ink wash', updatedAt: 1_700_000_000_000 + i
  });
  const context = (rows: number, logline: string) => sanitizeAssistantContext({
    view: 'chat',
    allProjectsSummary: Array.from({ length: rows }, (_, i) => row(i, logline)),
    appSnapshot: { view: 'chat', totalProjects: rows, lastUpdatedProject: { id: 'p0', name: 'Synthetic comic number 0', updatedAt: 1 } }
  }, { isAuthenticated: true });

  it('keeps 30 rows with long loglines whole, inside the budget, with the app snapshot', () => {
    const raw = assistantContextJson(context(30, 'A '.repeat(200)));
    expect(raw.length).toBeLessThanOrEqual(ASSISTANT_CONTEXT_MAX_CHARS);
    const parsed = JSON.parse(raw);
    expect(parsed.appSnapshot).toMatchObject({ totalProjects: 30, lastUpdatedProject: { id: 'p0' } });
    expect(parsed.allProjectsSummary).toHaveLength(30);
  });

  it('drops whole rows from the end when they do not fit, never cutting the JSON, and puts the account first', () => {
    const big = { ...context(30, 'x'.repeat(150)), account: { isAuthenticated: true, governed: true, allowance: { pctLeft: 55, left: '55%', exhausted: false, resetsAt: null } } };
    big.allProjectsSummary = big.allProjectsSummary!.map((r) => ({ ...r, title: 'T'.repeat(120), styleCategory: 'S'.repeat(120) }));
    const raw = assistantContextJson(big);
    expect(raw.length).toBeLessThanOrEqual(ASSISTANT_CONTEXT_MAX_CHARS);
    const parsed = JSON.parse(raw);
    expect(parsed.allProjectsSummary.length).toBeGreaterThan(0);
    expect(parsed.allProjectsSummary.length).toBeLessThan(30);
    expect(parsed.allProjectsSummary).toEqual(big.allProjectsSummary!.slice(0, parsed.allProjectsSummary.length));
    expect(parsed.appSnapshot).toMatchObject({ totalProjects: 30 });
    expect(Object.keys(parsed).slice(0, 3)).toEqual(['view', 'account', 'appSnapshot']);
    expect(parsed.account.allowance.pctLeft).toBe(55);
  });

  it('still cuts a context too long even with no rows (a very large snapshot), as before', () => {
    const raw = assistantContextJson({ view: 'x', projectSnapshot: { note: 'y'.repeat(500) } }, undefined, 100);
    expect(raw).toHaveLength(101);
    expect(raw.endsWith('…')).toBe(true);
  });

  it('applies the replacer (the assistant redacts pasted keys with it)', () => {
    expect(assistantContextJson({ view: 'secret' }, (_k, v) => (v === 'secret' ? '[redacted]' : v))).toBe('{"view":"[redacted]"}');
  });
});
