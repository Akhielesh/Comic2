// @vitest-environment node
// Planning states its cost (docs/features/cost-optimization.md § Planning states its cost): the pages a draft plans,
// priced at the person's book, in the person's words. Synthetic ideas only.
import { describe, expect, it } from 'vitest';
import { draftShape } from '../../../shared/comic/bookShape';
import { DEFAULT_FORMAT, createEmptyDoc } from '../../../shared/comic/doc';
import { draftPageCount } from '../../../shared/comic/draftLength';
import { formatUsd } from '../../../shared/comic/models';
import { PLAN_WRITER_PASSES, planUsd } from '../../../shared/comic/priceBook';
import { DOLLAR_CONTEXT } from '../../../services/costDisplay';
import { PRICE_TEXT } from '../../../tests/config/priceDetect';
import { costFormat } from './cost';
import { planningCostText, planningOnOwnKey, planningQuote } from './planningQuote';

const IDEA = 'A lighthouse keeper finds a letter from a ship that vanished years ago.';
const ownKey = costFormat(DOLLAR_CONTEXT);
/** A governed person whose share is known: 1% of the usage per provider dollar × 100. */
const governed = costFormat({ governed: true, pctPerUsd: 100 });
const governedUnknown = costFormat({ governed: true, pctPerUsd: null });

describe('planningQuote', () => {
  it('quotes the pages the draft plans: the comic’s own count, a stated length, or the last format line', () => {
    expect(planningQuote(IDEA, { byok: true }).pages).toBe(DEFAULT_FORMAT.pageCount);
    expect(planningQuote(IDEA, { byok: true, pageCount: 10 }).pages).toBe(10);
    expect(planningQuote('An 8 page comic about a tidal clock.', { byok: true }).pages).toBe(8);
    expect(planningQuote('A tidal clock.\nFormat: 12-page manga, portrait, right to left.', { byok: true }).pages).toBe(12);
    // Never past the person's page limit, as the draft itself.
    expect(planningQuote('A 30 page comic about a tidal clock.', { byok: true, maxPages: 20 }).pages).toBe(20);
    // The same reading the server's draft runs (shared/comic/draftLength.ts).
    const idea = 'Make it 9 pages: a lantern festival.';
    expect(planningQuote(idea, { byok: false }).pages).toBe(draftPageCount({ format: DEFAULT_FORMAT }, idea, 40));
  });

  it('prices one planning pass at the person’s book (markup unless their own key pays)', () => {
    expect(planningQuote(IDEA, { byok: true }).usd).toBe(planUsd(6, true));
    expect(planningQuote(IDEA, { byok: false }).usd).toBe(planUsd(6, false));
    expect(planningQuote(IDEA, { byok: false }).usd).toBeGreaterThan(planningQuote(IDEA, { byok: true }).usd);
    // An observed planning rate above the floor is what the person is quoted.
    const book = { text: { planPerPageUsd: 0.05, styleDirectionsUsd: 0.01, translateFactor: 1 } };
    expect(planningQuote(IDEA, { byok: true, prices: book }).usd).toBeCloseTo(0.3, 6);
  });

  it('a kids book quotes the pages its draft plans (KID-3 draftShape): a bedtime story 4, a young creator’s big ask 12', () => {
    const fresh = createEmptyDoc('quote_shape', 'Untitled comic', 0);
    const bedtime = 'A bedtime story for my 5-year-old about a sleepy owl';
    expect(planningQuote(bedtime, { byok: true, shape: draftShape(fresh, undefined, bedtime) }).pages).toBe(4);
    // The same pages the server's draft plans (server/src/comic/directorDraft.ts draftShapeOf reads draftShape too).
    expect(planningQuote(bedtime, { byok: true, shape: draftShape(fresh, undefined, bedtime) }).pages).toBe(
      draftPageCount(fresh, bedtime, 40, draftShape(fresh, undefined, bedtime))
    );
    const big = 'I want 100 pages about my cat in space';
    expect(planningQuote(big, { byok: true, format: fresh.format, shape: draftShape(fresh, 'young', big, { young: true }) }).pages).toBe(12);
    // With no length word, a fresh comic takes the shape's own length and a comic the person already shaped keeps its
    // own count ("bedtime" itself reads as short); a Library format line wins over any shape.
    const owl = 'A story for my 5-year-old about a sleepy owl';
    expect(planningQuote(owl, { byok: true, format: fresh.format, shape: draftShape(fresh, undefined, owl) }).pages).toBe(4);
    const shaped = { ...fresh.format, pageCount: 10 };
    expect(planningQuote(owl, { byok: true, format: shaped, shape: draftShape({ ...fresh, format: shaped }, undefined, owl) }).pages).toBe(10);
    const library = 'A sleepy owl for my 5-year-old.\nFormat: 8-page comic, portrait, left to right.';
    expect(draftShape(fresh, undefined, library)).toBeNull();
    expect(planningQuote(library, { byok: true, shape: draftShape(fresh, undefined, library) }).pages).toBe(8);
    // A grown-up idea has no shape: today's quote.
    expect(draftShape(fresh, undefined, IDEA)).toBeNull();
    expect(planningQuote(IDEA, { byok: true, shape: null }).pages).toBe(DEFAULT_FORMAT.pageCount);
  });

  it('states the bound the server checks the balance against: the pass and its repairs (PLAN_WRITER_PASSES)', () => {
    const quote = planningQuote(IDEA, { byok: false });
    expect(PLAN_WRITER_PASSES).toBe(3);
    expect(quote.maxUsd).toBeCloseTo(PLAN_WRITER_PASSES * quote.usd, 4);
  });
});

describe('planningOnOwnKey: who pays for a new comic’s planning (a writer call, OpenRouter-first)', () => {
  const status = (over: Partial<{ usePlatformAllowance: boolean; exhausted: boolean; byokFallbackMode: 'ask' | 'auto' | 'never' }> = {}) => ({
    usePlatformAllowance: true,
    exhausted: false,
    byokFallbackMode: 'ask' as const,
    ...over
  });

  it('the person’s own key only when their OpenRouter key is on file and the allowance does not cover the call', () => {
    expect(planningOnOwnKey(status({ usePlatformAllowance: false }), true)).toBe(true);
    expect(planningOnOwnKey(status({ exhausted: true, byokFallbackMode: 'auto' }), true)).toBe(true);
  });

  it('otherwise the allowance: a Gemini-only key (no OpenRouter key), the allowance on, a manual fallback, no status yet', () => {
    expect(planningOnOwnKey(status({ usePlatformAllowance: false }), false)).toBe(false);
    expect(planningOnOwnKey(status(), true)).toBe(false);
    expect(planningOnOwnKey(status({ exhausted: true, byokFallbackMode: 'ask' }), true)).toBe(false);
    expect(planningOnOwnKey(status({ exhausted: true, byokFallbackMode: 'never' }), true)).toBe(false);
    expect(planningOnOwnKey(null, true)).toBe(false);
  });
});

describe('planningCostText', () => {
  it('own key: a price and the bound its repairs can reach (the Director offer’s own bound)', () => {
    const quote = planningQuote(IDEA, { byok: true });
    expect(planningCostText(quote, ownKey)).toBe(`Planning 6 pages uses about ${formatUsd(quote.usd)}, up to ${formatUsd(quote.maxUsd)} if the plan needs a repair.`);
    expect(planningCostText({ pages: 1, usd: quote.usd / 6, maxUsd: quote.maxUsd / 6 }, ownKey)).toMatch(/^Planning 1 page uses about \$[\d.]+, up to \$[\d.]+ if the plan needs a repair\.$/);
  });

  it('governed: a share of the usage, never dollars, and the colour guards read it as a price (priceDetect)', () => {
    const quote = planningQuote(IDEA, { byok: false });
    const text = planningCostText(quote, governed);
    expect(text).toMatch(/^Planning 6 pages uses (?:about|less than) [\d.]+% of your usage(?:, up to [\d.]+% if the plan needs a repair)?\.$/);
    // A known share states its bound as a share too.
    expect(planningCostText({ pages: 6, usd: 0.026, maxUsd: 0.078 }, governed)).toBe('Planning 6 pages uses about 2% of your usage, up to 6% if the plan needs a repair.');
    expect(text).not.toMatch(/\$|¢|cent/i);
    expect(text).toMatch(PRICE_TEXT);
    // While the share is unknown it still never shows dollars.
    const unknown = planningCostText(quote, governedUnknown);
    expect(unknown).toBe('Planning 6 pages uses a little of your usage, more if the plan needs a repair.');
    expect(unknown).toMatch(PRICE_TEXT);
  });

  it('free planning says so plainly', () => {
    expect(planningCostText({ pages: 6, usd: 0, maxUsd: 0 }, ownKey)).toBe('Planning is free.');
    expect(planningCostText({ pages: 6, usd: 0, maxUsd: 0 }, governed)).toBe('Planning is free.');
  });
});
