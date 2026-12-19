// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { ANCHOR_KINDS_OFF, ANCHORS_ENV, anchorKindsFromFlag } from '../../../shared/comic/anchors.js';
import { PAID_PLAN_IDS } from '../../../shared/comic/capabilities.js';
import { toEffectiveTier } from '../services/modelAccessPolicy.js';
import {
  __resetAccessCacheForTests,
  CEILING_ON_LOOKUP_FAILURE,
  checkQualityAccess,
  forgetFirstComic,
  PAID_PLAN_TIERS,
  PRO_QUALITY_DENIED_MESSAGE,
  PRO_QUALITY_USAGE_MESSAGE,
  qualityDeniedFromCaps,
  studioCapsFor
} from './access.js';

const req = (userId?: string) => ({ user: userId ? { id: userId } : undefined }) as unknown as Request;

beforeEach(() => __resetAccessCacheForTests());

describe('checkQualityAccess', () => {
  it('always allows draft and standard', async () => {
    const planFor = vi.fn(async () => 'free');
    expect(await checkQualityAccess(req('u'), 'draft', false, { planFor, billingEnabled: true })).toEqual({ ok: true });
    expect(await checkQualityAccess(req('u'), 'standard', false, { planFor, billingEnabled: true })).toEqual({ ok: true });
    expect(planFor).not.toHaveBeenCalled();
  });

  it('allows Pro with the user’s own key, whatever the plan', async () => {
    const planFor = vi.fn(async () => 'free');
    expect(await checkQualityAccess(req('u'), 'pro', true, { planFor, billingEnabled: true })).toEqual({ ok: true });
    expect(planFor).not.toHaveBeenCalled();
  });

  it.each(['creator', 'pro', 'studio', 'custom', 'admin', 'Creator '])('allows Pro on the paid plan %s', async (plan) => {
    expect(await checkQualityAccess(req(`u-${plan}`), 'pro', false, { planFor: async () => plan, billingEnabled: true })).toEqual({ ok: true });
  });

  it('denies Pro on the free plan with the friendly message', async () => {
    expect(await checkQualityAccess(req('u'), 'pro', false, { planFor: async () => 'free', billingEnabled: true })).toEqual({
      ok: false,
      message: PRO_QUALITY_DENIED_MESSAGE
    });
    expect(PRO_QUALITY_DENIED_MESSAGE).toBe('Pro quality uses Nano Banana Pro and needs a paid plan or your own Gemini/OpenRouter key.');
  });

  it('fails open when the billing lookup errors', async () => {
    const planFor = vi.fn(async () => {
      throw new Error('billing backend unavailable');
    });
    expect(await checkQualityAccess(req('u'), 'pro', false, { planFor, billingEnabled: true })).toEqual({ ok: true });
  });

  it('denies Pro without a signed-in user (billing on or off)', async () => {
    expect((await checkQualityAccess(req(), 'pro', false, { planFor: async () => 'pro', billingEnabled: true })).ok).toBe(false);
    expect((await checkQualityAccess(req(), 'pro', false, { billingEnabled: false, meteringEnabled: true })).ok).toBe(false);
  });

  it('billing off: the usage budget decides Pro (admin, exempt or allow_pro only; lookups fail closed)', async () => {
    const off = { billingEnabled: false, meteringEnabled: true, isAdminFor: async () => false };
    const governed = vi.fn(async () => ({ governed: true, allowPro: false }));
    expect(await checkQualityAccess(req('g'), 'pro', false, { ...off, budgetFlagsFor: governed })).toEqual({ ok: false, message: PRO_QUALITY_USAGE_MESSAGE });
    expect(PRO_QUALITY_USAGE_MESSAGE).not.toMatch(/\$|paid plan/);
    expect(await checkQualityAccess(req('g'), 'standard', false, { ...off, budgetFlagsFor: governed })).toEqual({ ok: true });
    expect(await checkQualityAccess(req('g'), 'pro', true, { ...off, budgetFlagsFor: governed })).toEqual({ ok: true });
    expect(await checkQualityAccess(req('p'), 'pro', false, { ...off, budgetFlagsFor: async () => ({ governed: true, allowPro: true }) })).toEqual({ ok: true });
    expect(await checkQualityAccess(req('e'), 'pro', false, { ...off, budgetFlagsFor: async () => ({ governed: false, allowPro: false }) })).toEqual({ ok: true });
    expect(await checkQualityAccess(req('a'), 'pro', false, { ...off, isAdminFor: async () => true, budgetFlagsFor: governed })).toEqual({ ok: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await checkQualityAccess(req('x'), 'pro', false, { ...off, budgetFlagsFor: async () => { throw new Error('db down'); } })).ok).toBe(false);
    warn.mockRestore();
    // Metering switched off entirely: nothing is metered, the legacy open gate applies.
    expect(await checkQualityAccess(req('y'), 'pro', false, { billingEnabled: false, meteringEnabled: false })).toEqual({ ok: true });
  });

  it('caches the plan lookup briefly per user', async () => {
    const planFor = vi.fn(async () => 'creator');
    await checkQualityAccess(req('same'), 'pro', false, { planFor, billingEnabled: true });
    await checkQualityAccess(req('same'), 'pro', false, { planFor, billingEnabled: true });
    expect(planFor).toHaveBeenCalledTimes(1);
  });
});

describe('studioCapsFor', () => {
  const deps = (over: Partial<Parameters<typeof studioCapsFor>[2]> = {}) => ({
    billingEnabled: true,
    planFor: async () => 'free',
    isAdminFor: async () => false,
    accountCeilingFor: async () => 'PG-13' as const,
    ...over
  });

  it('free with no key → draft + standard, no model picker, Pro editor still on, 40 pages', async () => {
    const caps = await studioCapsFor(req('u1'), { byok: false }, deps());
    expect(caps).toMatchObject({ plan: 'free', byok: false, qualityTiers: ['draft', 'standard'], modelOverride: false, maxPages: 40, defaultMode: 'easy', proEditor: true, customFonts: false, ratingCeiling: 'PG-13', admin: false });
    expect(qualityDeniedFromCaps(caps)).toBe(PRO_QUALITY_DENIED_MESSAGE);
  });

  it('own key → Pro tier and the model picker; paid plan → paid + pro default mode; admin → admin', async () => {
    expect(await studioCapsFor(req('u2'), { byok: true }, deps())).toMatchObject({ plan: 'free', byok: true, qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true });
    const paid = await studioCapsFor(req('u3'), { byok: false }, deps({ planFor: async () => 'Studio' }));
    expect(paid).toMatchObject({ plan: 'paid', qualityTiers: ['draft', 'standard', 'pro'], defaultMode: 'pro' });
    expect(qualityDeniedFromCaps(paid)).toBeUndefined();
    expect(await studioCapsFor(req('u4'), { byok: false }, deps({ isAdminFor: async () => true }))).toMatchObject({ plan: 'admin', admin: true, modelOverride: true });
  });

  it('applies the account-age ceiling; a failed ceiling lookup never lifts it (PG)', async () => {
    expect((await studioCapsFor(req('u5'), { byok: false }, deps({ accountCeilingFor: async () => 'PG' }))).ratingCeiling).toBe('PG');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failed = await studioCapsFor(req('u6'), { byok: false }, deps({ accountCeilingFor: async () => { throw new Error('db down'); } }));
    expect(failed.ratingCeiling).toBe(CEILING_ON_LOOKUP_FAILURE);
    expect(CEILING_ON_LOOKUP_FAILURE).toBe('PG');
    warn.mockRestore();
  });

  it('offers scheduled releases only once the release column is there (PUB-5); a failed probe keeps them off', async () => {
    expect((await studioCapsFor(req('r1'), { byok: false }, deps({ releaseColumnReady: async () => true }))).releaseScheduling).toBe(true);
    expect((await studioCapsFor(req('r2'), { byok: false }, deps({ releaseColumnReady: async () => false }))).releaseScheduling).toBeUndefined();
    expect((await studioCapsFor(req('r3'), { byok: false }, deps({ releaseColumnReady: async () => { throw new Error('db down'); } }))).releaseScheduling).toBeUndefined();
    // No service key (tests, a bare server): no probe, no scheduling.
    expect((await studioCapsFor(req('r4'), { byok: false }, deps())).releaseScheduling).toBeUndefined();
  });

  it('marks an under-13 account a young creator only when the age lookup answered PG (simple-creation.md)', async () => {
    expect((await studioCapsFor(req('k1'), { byok: false }, deps({ accountCeilingFor: async () => 'PG' }))).youngCreator).toBe(true);
    expect((await studioCapsFor(req('k2'), { byok: false }, deps({ accountCeilingFor: async () => 'PG-13' }))).youngCreator).toBeUndefined();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // A failed lookup is PG for safety, but it says nothing about the person's age.
    const failed = await studioCapsFor(req('k3'), { byok: false }, deps({ accountCeilingFor: async () => { throw new Error('db down'); } }));
    expect(failed.ratingCeiling).toBe('PG');
    expect(failed.youngCreator).toBeUndefined();
    warn.mockRestore();
  });

  it('marks a first comic when the person has no comic but the one asking (first-comic-coach.md)', async () => {
    const comics: Record<string, string[]> = { f0: [], f1: ['p1'], f2: ['p1', 'p2'] };
    const comicIdsFor = vi.fn(async (userId: string) => comics[userId] ?? ['x1', 'x2']);
    const caps = (user: string, projectId?: string, more: Partial<Parameters<typeof studioCapsFor>[2]> = {}) =>
      studioCapsFor(req(user), { byok: false, ...(projectId ? { projectId } : {}) }, deps({ comicIdsFor, ...more }));
    // None yet (New comic, before it exists): a first comic.
    expect((await caps('f0')).firstComic).toBe(true);
    // Their only comic, open: a first comic.
    expect((await caps('f1', 'p1')).firstComic).toBe(true);
    // Their second comic: its first is another comic, so it is not, whichever of the two is asking or being made.
    expect((await caps('f1', 'p9')).firstComic).toBeUndefined();
    expect((await caps('f2', 'p1')).firstComic).toBeUndefined();
    expect((await caps('f2', 'p2')).firstComic).toBeUndefined();
    // With a comic and none asking (GET /caps before New comic): the next one is not a first.
    expect((await caps('f1')).firstComic).toBeUndefined();
    // Read once a minute per person, not on every turn.
    expect(comicIdsFor.mock.calls.filter(([id]) => id === 'f1')).toHaveLength(1);
    // A failed read never makes anyone a first-time creator, and nobody signed in is never read.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await caps('f3', 'p1', { comicIdsFor: async () => { throw new Error('db down'); } })).firstComic).toBeUndefined();
    warn.mockRestore();
    const anon = vi.fn(async () => []);
    expect((await studioCapsFor(req(), { byok: false }, deps({ comicIdsFor: anon }))).firstComic).toBeUndefined();
    expect(anon).not.toHaveBeenCalled();
    // No service key (tests, a bare server): the answer is unknown, so no coach.
    expect((await studioCapsFor(req('f4'), { byok: false, projectId: 'p1' }, deps())).firstComic).toBeUndefined();
    expect((await studioCapsFor(req('f5'), { byok: false, projectId: 'p1' }, deps({ comicIdsFor: async () => null }))).firstComic).toBeUndefined();
  });

  it('reads the comics again once a comic is made, so a second comic never keeps a first comic’s cached answer', async () => {
    const rows: string[] = [];
    const comicIdsFor = vi.fn(async () => [...rows]);
    const caps = (projectId?: string) => studioCapsFor(req('m1'), { byok: false, ...(projectId ? { projectId } : {}) }, deps({ comicIdsFor }));
    // The first comic: read before its row exists (the create route's caps), then open.
    expect((await caps('a')).firstComic).toBe(true);
    rows.push('a');
    expect((await caps('a')).firstComic).toBe(true);
    // A second comic is made inside the minute: the cache still says [] until the create route forgets it.
    forgetFirstComic('m1');
    expect((await caps('b')).firstComic).toBeUndefined();
    rows.push('b');
    forgetFirstComic('m1');
    expect((await caps('b')).firstComic).toBeUndefined();
    expect(comicIdsFor).toHaveBeenCalledTimes(3);
  });

  it('turns the coach off from COMIC_COACH without reading the comics (off: no one; admins: admins only)', async () => {
    const comicIdsFor = vi.fn(async () => []);
    expect((await studioCapsFor(req('c1'), { byok: false }, deps({ comicIdsFor, env: { COMIC_COACH: 'off' } }))).firstComic).toBeUndefined();
    expect(comicIdsFor).not.toHaveBeenCalled();
    expect((await studioCapsFor(req('c2'), { byok: false }, deps({ comicIdsFor, env: { COMIC_COACH: 'admins' } }))).firstComic).toBeUndefined();
    expect((await studioCapsFor(req('c3'), { byok: false }, deps({ comicIdsFor, env: { COMIC_COACH: 'admins' }, isAdminFor: async () => true }))).firstComic).toBe(true);
    expect((await studioCapsFor(req('c4'), { byok: false }, deps({ comicIdsFor, env: {} }))).firstComic).toBe(true);
  });

  it('turns the voices on from COMIC_SIMPLE (unset: everyone; off: no one; admins: admins only)', async () => {
    expect((await studioCapsFor(req('s1'), { byok: false }, deps({ env: {} }))).simple).toBe(true);
    expect((await studioCapsFor(req('s2'), { byok: false }, deps({ env: { COMIC_SIMPLE: 'off' } }))).simple).toBe(false);
    expect((await studioCapsFor(req('s3'), { byok: false }, deps({ env: { COMIC_SIMPLE: 'admins' } }))).simple).toBe(false);
    expect((await studioCapsFor(req('s4'), { byok: false }, deps({ env: { COMIC_SIMPLE: 'admins' }, isAdminFor: async () => true }))).simple).toBe(true);
  });

  it('lets the drawings lead from COMIC_STYLE_SAMPLES (unset: everyone; off: no one; admins: admins only)', async () => {
    expect((await studioCapsFor(req('y1'), { byok: false }, deps({ env: {} }))).styleSamples).toBe(true);
    expect((await studioCapsFor(req('y2'), { byok: false }, deps({ env: { COMIC_STYLE_SAMPLES: 'off' } }))).styleSamples).toBe(false);
    expect((await studioCapsFor(req('y3'), { byok: false }, deps({ env: { COMIC_STYLE_SAMPLES: 'admins' } }))).styleSamples).toBe(false);
    expect((await studioCapsFor(req('y4'), { byok: false }, deps({ env: { COMIC_STYLE_SAMPLES: 'admins' }, isAdminFor: async () => true }))).styleSamples).toBe(true);
  });

  it('billing off: governed users keep Easy AND Pro editors but render Draft/Standard; Pro for admin/own key/exempt/allow_pro', async () => {
    const off = (over: Partial<Parameters<typeof studioCapsFor>[2]> = {}) =>
      deps({ billingEnabled: false, meteringEnabled: true, budgetFlagsFor: async () => ({ governed: true, allowPro: false }), ...over });
    const governed = await studioCapsFor(req('u7'), { byok: false }, off());
    expect(governed).toMatchObject({ plan: 'free', qualityTiers: ['draft', 'standard'], modelOverride: false, proEditor: true });
    expect(await studioCapsFor(req('u7b'), { byok: false }, off({ budgetFlagsFor: async () => ({ governed: true, allowPro: true }) }))).toMatchObject({ qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true });
    expect(await studioCapsFor(req('u7c'), { byok: false }, off({ budgetFlagsFor: async () => ({ governed: false, allowPro: false }) }))).toMatchObject({ qualityTiers: ['draft', 'standard', 'pro'] });
    expect(await studioCapsFor(req('u7d'), { byok: true }, off())).toMatchObject({ qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true });
    expect(await studioCapsFor(req('u7e'), { byok: false }, off({ isAdminFor: async () => true }))).toMatchObject({ admin: true, qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true });
    expect(await studioCapsFor(req(), { byok: false }, off())).toMatchObject({ qualityTiers: ['draft', 'standard'], modelOverride: false });
    const warnOff = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await studioCapsFor(req('u7f'), { byok: false }, off({ budgetFlagsFor: async () => { throw new Error('db down'); } }))).toMatchObject({ qualityTiers: ['draft', 'standard'] });
    warnOff.mockRestore();
    expect(await studioCapsFor(req('u7g'), { byok: false }, off({ meteringEnabled: false }))).toMatchObject({ qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true });
  });

  it('fails open on the tier gate when the plan lookup fails (billing on); admin lookup fails closed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failed = await studioCapsFor(req('u8'), { byok: false }, deps({ planFor: async () => { throw new Error('ledger down'); }, isAdminFor: async () => { throw new Error('roles down'); } }));
    expect(failed).toMatchObject({ qualityTiers: ['draft', 'standard', 'pro'], admin: false, plan: 'free' });
    warn.mockRestore();
  });

  it('shares the plan cache with checkQualityAccess (one lookup per user per minute)', async () => {
    const planFor = vi.fn(async () => 'creator');
    await studioCapsFor(req('same-user'), { byok: false }, deps({ planFor }));
    await checkQualityAccess(req('same-user'), 'pro', false, { planFor, billingEnabled: true });
    expect(planFor).toHaveBeenCalledTimes(1);
  });

  it('PAID_PLAN_IDS is the single source for access.ts and modelAccessPolicy.ts', () => {
    expect([...PAID_PLAN_TIERS].sort()).toEqual([...PAID_PLAN_IDS].sort());
    for (const plan of PAID_PLAN_IDS) expect(toEffectiveTier(plan)).toBe('pro');
    for (const plan of ['free', 'starter', '', 'enterprise-trial']) expect(toEffectiveTier(plan)).toBe('free');
  });
});

// StudioCaps.anchorKinds (B4 amendment 2): the server fills it from COMIC_CONSISTENCY_ANCHORS, so the client passes the
// same kinds to summarizeBook's consistency view and quoteRenderPages' anchors. Unset = every kind off, the same object
// as ANCHOR_KINDS_OFF.
describe('studioCapsFor · consistency anchor kinds', () => {
  const deps = (over: Partial<Parameters<typeof studioCapsFor>[2]> = {}) => ({
    billingEnabled: true,
    planFor: async () => 'free',
    isAdminFor: async () => false,
    accountCeilingFor: async () => 'PG-13' as const,
    ...over
  });

  it('env unset → every kind off: caps.anchorKinds is ANCHOR_KINDS_OFF itself', async () => {
    const caps = await studioCapsFor(req('k1'), { byok: false }, deps({ env: {} }));
    expect(caps.anchorKinds).toBe(ANCHOR_KINDS_OFF);
    expect(caps.anchorKinds).toEqual({ places: false, props: false, styleKey: false, sheetV2: false });
    // Every return path carries it: billing off (governed and admin), own key, no user.
    const off = { billingEnabled: false, meteringEnabled: true, budgetFlagsFor: async () => ({ governed: true, allowPro: false }), env: {} };
    expect((await studioCapsFor(req('k2'), { byok: false }, deps(off))).anchorKinds).toBe(ANCHOR_KINDS_OFF);
    expect((await studioCapsFor(req('k3'), { byok: false }, deps({ ...off, isAdminFor: async () => true }))).anchorKinds).toBe(ANCHOR_KINDS_OFF);
    expect((await studioCapsFor(req('k4'), { byok: true }, deps(off))).anchorKinds).toBe(ANCHOR_KINDS_OFF);
    expect((await studioCapsFor(req(), { byok: false }, deps(off))).anchorKinds).toBe(ANCHOR_KINDS_OFF);
  });

  it('reads process.env by default: unset → off, set → the named kinds', async () => {
    vi.stubEnv(ANCHORS_ENV, undefined as unknown as string);
    try {
      expect((await studioCapsFor(req('k5'), { byok: false }, deps())).anchorKinds).toBe(ANCHOR_KINDS_OFF);
      vi.stubEnv(ANCHORS_ENV, 'places,styleKey');
      expect((await studioCapsFor(req('k6'), { byok: false }, deps())).anchorKinds).toEqual({ places: true, props: false, styleKey: true, sheetV2: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('set → the kinds anchorKindsFromFlag gives (the same rule the runs use)', async () => {
    for (const value of ['all', '1', 'props', 'places, props', 'sheetV2', 'nonsense', '']) {
      const caps = await studioCapsFor(req(`k-${value}`), { byok: false }, deps({ env: { [ANCHORS_ENV]: value } }));
      expect(caps.anchorKinds, value).toEqual(anchorKindsFromFlag(value));
    }
    expect((await studioCapsFor(req('k7'), { byok: false }, deps({ env: { [ANCHORS_ENV]: 'all' } }))).anchorKinds).toEqual({ places: true, props: true, styleKey: true, sheetV2: true });
  });
});
