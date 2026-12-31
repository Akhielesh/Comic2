import { describe, expect, it } from 'vitest';
import type { ProviderBalanceReport } from '../shared/providerBalances';
import type { AccountProviderUsageRow } from '../shared/accountProviderUsage';
import { NO_READING, type SourceCredential, type SourceReading } from './sourceBalances';
import { dreamstreamView, keyView, lowNotice, measuredHere, smallUsd, type KeyFacts } from './sourceView';
import type { AllowanceStatus } from './usageAllowance';

const NOW = Date.parse('2026-01-05T10:00:00Z');
const key = (over: Partial<SourceCredential> = {}): SourceCredential => ({
  id: 'openrouter/local:1', provider: 'openrouter', where: 'device', tail: 'aaaa', name: '', inUse: true, off: false, invalid: false, ...over
});
const report = (over: Partial<ProviderBalanceReport> = {}): ProviderBalanceReport => ({
  provider: 'openrouter', status: 'reported', checkedAt: NOW - 5 * 60_000, accountBalances: null,
  keyQuotaUsd: { limit: 25, remaining: 12.4, usage: 12.6, usedToday: 0.42, resets: 'monthly' }, ...over
} as ProviderBalanceReport);
const reading = (over: Partial<SourceReading> = {}): SourceReading => ({ ...NO_READING, state: 'ready', report: report(), ...over });
const view = (over: Partial<KeyFacts> = {}) => keyView({ credential: key(), reading: reading(), signedIn: true, online: true, now: NOW, ...over });
const row = (over: Partial<AccountProviderUsageRow> = {}): AccountProviderUsageRow => ({
  provider: 'anthropic', modelRequests: 42, byokRequests: 42, platformRequests: 0, connectorCalls: 0, connectorErrors: 0, connectorBlocked: 0,
  reportedByokUsd: 1.2, estimatedByokUsd: null, unpricedByokRequests: 0, ...over
});

describe('a key that reports', () => {
  it('shows what is left, the limit with its share, today and when it was read', () => {
    expect(view()).toMatchObject({
      left: '$12.40', short: '$12.40', about: false, used: '$0.42 used today', read: 'Read 5 min ago', note: null, trouble: false,
      limit: { text: 'of a $25.00 monthly limit', share: 12.4 / 25 }
    });
  });
  it('takes the counted answers off everywhere and says the figure was counted here', () => {
    const now = view({ reading: reading({ counted: [{ at: NOW, usd: 0.4 }] }) });
    expect(now).toMatchObject({ left: '$12.00', about: true, used: '$0.82 used today' });
    expect(now.note).toBe('$0.40 counted here since that reading, until OpenRouter confirms it.');
  });
  it('yesterday’s reading does not speak of today', () => {
    expect(view({ reading: reading({ report: report({ checkedAt: NOW - 24 * 3_600_000 }) }) }).used).toBe('$12.60 used on this key');
  });
  it('without a limit it shares nothing about the rest: said plainly, with today in its place', () => {
    const open = view({ reading: reading({ report: report({ keyQuotaUsd: { limit: null, remaining: null, usage: 12.6, usedToday: 0.42 } }) }) });
    expect(open).toMatchObject({ left: null, short: '$0.42 today', limit: null });
    expect(open.note).toContain('only for a key with a limit');
  });
  it('a plan shows its tightest window, another currency its own', () => {
    expect(view({
      credential: key({ provider: 'minimax' }),
      reading: reading({ report: report({ provider: 'minimax', keyQuotaUsd: null, planQuotas: [{ label: 'general weekly', remainingPercent: 80 }, { label: 'general current window', remainingPercent: 30 }] }) })
    })).toMatchObject({ left: '30%', limit: { text: 'of the general current window', share: 0.3 }, facts: ['general weekly: 80% left.'] });
    expect(view({ credential: key({ provider: 'deepseek' }), reading: reading({ report: report({ provider: 'deepseek', keyQuotaUsd: null, accountBalances: [{ currency: 'CNY', remaining: 88.2 }] }) }) }).left).toBe('¥88.20');
  });
});

describe('a key that cannot say', () => {
  it('has its own words for each reason', () => {
    const none = { reading: { ...NO_READING, state: 'unavailable' as const } };
    expect(view({ credential: key({ off: true }) }).note).toBe('OpenRouter is turned off in Settings, so this key is not used.');
    expect(view({ reading: reading({ refused: true }) }).note).toBe('OpenRouter no longer accepts this key. Replace it in Settings.');
    expect(view({ signedIn: false }).note).toBe('Sign in to see what is left on this key.');
    expect(view({ ...none, online: false }).note).toContain('You’re offline');
    expect(view(none).note).toBe('OpenRouter didn’t answer. Check again in a moment.');
    expect([{ credential: key({ off: true }) }, { reading: reading({ refused: true }) }, { signedIn: false }, { ...none, online: false }, none, {}].map((o) => view(o).instead))
      .toEqual(['Turned off', 'Refused', 'Signed out', 'Offline', 'Not read', null]);
    expect(view({ online: false })).toMatchObject({ left: '$12.40', note: 'You’re offline. This is the last reading.' });
  });
  it('a provider with no balance to share says so and shows what was measured here', () => {
    const anthropic = view({ credential: key({ provider: 'anthropic' }), reading: NO_READING, measured: row() });
    expect(anthropic).toMatchObject({ left: null, used: 'This month here: 42 requests, $1.20', trouble: false });
    expect(anthropic.note).toContain('doesn’t share a balance');
  });
  it('a worked out cost says about, and no requests say nothing', () => {
    expect(measuredHere(row({ estimatedByokUsd: 0.3 }))).toBe('This month here: 42 requests, about $1.50.');
    expect(measuredHere(row({ byokRequests: 1, reportedByokUsd: null }))).toBe('This month here: 1 request.');
    expect(measuredHere(row({ byokRequests: 0 }))).toBeNull();
    expect(measuredHere(undefined)).toBeNull();
  });
  it('small amounts keep the digits that say so', () => {
    expect([0.0042, 0.00001, 0.01, 3].map(smallUsd)).toEqual(['$0.0042', '<$0.0001', '$0.01', '$3.00']);
  });
});

describe('DreamStream usage', () => {
  const usage = (over: Partial<AllowanceStatus> = {}) => ({
    enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [], resetsAt: null, friendlyUnits: null,
    usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false, ...over
  }) as AllowanceStatus;
  it('is a share, never money', () => {
    for (const status of [usage(), usage({ exhausted: true, pctLeft: 0 }), usage({ governed: false })]) expect(JSON.stringify(dreamstreamView(status))).not.toMatch(/[$¥]/);
    expect(dreamstreamView(usage())).toMatchObject({ left: '62%', used: '38% used', limit: { share: 0.62 } });
    expect(dreamstreamView(usage({ resetsAt: '2026-02-01T12:00:00Z' }))?.used).toBe('38% used, starts over Feb 1');
  });
  it('says when it is used up, has no limit, or is not known', () => {
    expect(dreamstreamView(usage({ exhausted: true, pctLeft: 0 }))).toMatchObject({ left: '0%', trouble: true, note: 'Used up. Please ask us for a top-up.' });
    expect(dreamstreamView(usage({ governed: false }))?.left).toBe('No limit');
    expect(dreamstreamView(null)).toBeNull();
  });
});

describe('the line before it runs out', () => {
  const low = (remaining: number, over: Partial<SourceReading> = {}, credential = key()) =>
    lowNotice(credential, reading({ report: report({ keyQuotaUsd: { limit: 25, remaining, usage: 1 } }), ...over }))?.text ?? null;
  it('counts answers when it honestly can, and always says what happens next', () => {
    expect(low(0.5, { costs: [0.1, 0.1, 0.1] })).toBe('Enough for about 5 more answers like the last ones on your OpenRouter key. After that, paid answers on it stop until you add funds or choose another source.');
    expect(low(0.05, { costs: [0.1, 0.1, 0.1] })).toContain('less than the last answers cost');
    expect(low(0.5)).toMatch(/^\$0\.50 left on your OpenRouter key\. After that/);
    expect(low(0)).toMatch(/^Nothing is left on your OpenRouter key/);
  });
  it('is quiet with enough left, or when nothing is known', () => {
    expect(low(0.5, { costs: [0.001, 0.001, 0.001] })).toBeNull();
    expect(low(5)).toBeNull();
    expect(low(0.5, { refused: true })).toBeNull();
    expect(lowNotice(key(), NO_READING)).toBeNull();
    expect(low(0.5, {}, key({ off: true }))).toBeNull();
  });
  it('a plan and DreamStream’s own key each say what comes after', () => {
    const plan = (remainingPercent: number) => lowNotice(key({ provider: 'zai' }), reading({ report: report({ provider: 'zai', keyQuotaUsd: null, planQuotas: [{ label: 'Token allowance', remainingPercent }] }) }));
    expect(plan(4)?.text).toContain('4% of the plan is left on your Z.AI key');
    expect(plan(40)).toBeNull();
    expect(low(0.5, {}, key({ where: 'platform', tail: '' }))).toContain('chats move to free models');
  });
});
