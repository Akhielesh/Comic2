// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { AllowanceStatus } from './usageAllowance';
import type { SourceCredential } from './sourceBalances';
import { answeringProvider, chatPayer } from './chatPayer';
import { setProviderEnabled } from './sourceGovernance';

beforeEach(() => localStorage.clear());

const key = (over: Partial<SourceCredential> = {}): SourceCredential => ({
  id: 'openrouter/local:1', provider: 'openrouter', where: 'device', tail: 'aaaa', name: '', inUse: true, off: false, invalid: false, ...over
});
const saved = (over: Partial<SourceCredential> = {}) => key({ id: 'openrouter/account:bbbb', where: 'account', tail: 'bbbb', ...over });
const usage = (over: Partial<AllowanceStatus> = {}): AllowanceStatus => ({
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [], resetsAt: null, friendlyUnits: null,
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: true, ...over
} as AllowanceStatus);
const pay = (over: Partial<Parameters<typeof chatPayer>[0]> = {}) =>
  chatPayer({ provider: 'openrouter', credentials: [], allowance: usage(), payWith: 'own', ...over });

describe('who pays for the next answer', () => {
  it('a key on this device goes first, even with DreamStream usage left', () => {
    expect(pay({ credentials: [key()] })).toMatchObject({ kind: 'key', credential: { tail: 'aaaa' } });
  });
  it('unless Chat is set to DreamStream, for a provider it serves', () => {
    expect(pay({ credentials: [key()], payWith: 'dreamstream' }).kind).toBe('dreamstream');
    expect(pay({ provider: 'openai', credentials: [key({ provider: 'openai' })], payWith: 'dreamstream' }).kind).toBe('key');
  });
  it('without a key DreamStream answers for the providers it serves, and nobody for the others', () => {
    expect(pay().kind).toBe('dreamstream');
    expect(pay({ provider: 'anthropic' }).kind).toBe('none');
  });
  it('a key saved to the account waits behind DreamStream usage until that is off, or used up with consent', () => {
    const credentials = [saved()];
    expect(pay({ credentials }).kind).toBe('dreamstream');
    expect(pay({ credentials, allowance: usage({ exhausted: true }) }).kind).toBe('dreamstream');
    expect(pay({ credentials, allowance: usage({ exhausted: true, byokFallbackMode: 'auto' }) }).kind).toBe('key');
    expect(pay({ credentials, allowance: usage({ usePlatformAllowance: false }) }).kind).toBe('key');
    expect(pay({ credentials, allowance: null }).kind).toBe('unknown');
  });
  it('a provider turned off says so', () => {
    expect(pay({ credentials: [key({ off: true })] }).kind).toBe('off');
  });
  it('also without a key of it: DreamStream does not answer there either', () => {
    setProviderEnabled('openrouter', false);
    expect(pay().kind).toBe('off');
  });
});

describe('which provider answers the open chat', () => {
  const said = (provider: string, ok = true) => ({ role: 'assistant', attempts: [{ model: 'm', provider, ok, ms: 1 }] });
  it('the model locked in Settings, then the chat’s own', () => {
    expect(answeringProvider({ modelId: 'm', source: 'deepseek' }, { model: { source: 'xai' } })).toBe('xai');
    expect(answeringProvider({ modelId: 'm', source: 'deepseek' }, { lockedSource: 'nvidia' })).toBe('deepseek');
    expect(answeringProvider({ modelId: 'm', source: null })).toBe('openrouter');
  });
  it('on Auto the one it is held to, the one that answered last, the preferred one, then OpenRouter', () => {
    expect(answeringProvider({ autoMode: true, lockedSource: 'nvidia', turns: [said('openrouter')] })).toBe('nvidia');
    expect(answeringProvider({ autoMode: true, turns: [said('nvidia'), said('openrouter', false)] }, { preferredSource: 'gemini' })).toBe('nvidia');
    expect(answeringProvider({ autoMode: true, turns: [] }, { preferredSource: 'gemini' })).toBe('gemini');
    expect(answeringProvider(null)).toBe('openrouter');
  });
  it('Auto passes over a provider that is turned off; a model that was picked says where it is', () => {
    setProviderEnabled('openrouter', false);
    expect(answeringProvider({ autoMode: true, turns: [said('openrouter')] })).toBe('nvidia');
    expect(answeringProvider({ autoMode: true, turns: [said('openrouter')] }, { preferredSource: 'gemini' })).toBe('gemini');
    expect(answeringProvider({ modelId: 'm', source: 'openrouter' })).toBe('openrouter');
  });
});
