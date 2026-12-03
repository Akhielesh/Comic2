import { describe, expect, it } from 'vitest';
import { ASSISTANT_FAILURE_COPY, assistantFailure, serverSentence } from './assistantErrors';

/** The shape apiClient's ApiError carries (status, code, message, details, retryAfterSeconds). */
const apiError = (status: number, message: string, code?: string, details?: unknown, retryAfterSeconds?: number) =>
  Object.assign(new Error(message), { status, code, details, retryAfterSeconds });

const USAGE_SENTENCE =
  "You've used all of your DreamStream usage. It doesn't reset on its own — ask us for a top-up, or continue on your own key (it's on file) in Settings → API keys to keep going.";

describe('assistantFailure: one calm bubble per failure', () => {
  it('402 usage: the server’s own percent-only sentence, no retry', () => {
    expect(assistantFailure(apiError(402, USAGE_SENTENCE, 'BILLING_LIMIT_EXCEEDED'))).toEqual({ kind: 'limit', text: USAGE_SENTENCE, retry: false });
  });

  it('402 with the ledger’s raw reason form: our allowance sentence, never the code', () => {
    const f = assistantFailure(apiError(402, 'Usage limit reached (DAILY_LIMIT_EXCEEDED).', 'BILLING_LIMIT_EXCEEDED'));
    expect(f.text).toBe(ASSISTANT_FAILURE_COPY.usageUsedUp);
    expect(f.text).not.toMatch(/DAILY_LIMIT|BILLING|\(/);
  });

  it('402 that names a CT figure or dollars: never shown', () => {
    const ct = assistantFailure(apiError(402, 'Assistant limit reached. At least 120 CT are required per request estimate.', 'ASSISTANT_TOKEN_LIMIT_REACHED'));
    expect(ct.text).toBe(ASSISTANT_FAILURE_COPY.assistantLimit);
    expect(assistantFailure(apiError(402, 'You need $0.40 more to keep going.', 'BILLING_LIMIT_EXCEEDED')).text).toBe(ASSISTANT_FAILURE_COPY.usageUsedUp);
    for (const text of Object.values(ASSISTANT_FAILURE_COPY)) expect(text).not.toMatch(/\$|\bCT\b|cents|USD/);
  });

  it('402 when the usage could not be checked: nothing is used up, so Try again is there; a real limit has none', () => {
    const said = "We couldn't check your usage just now, so nothing was spent. Please try again in a moment — or switch to your own key (it's on file) in Settings → API keys.";
    expect(assistantFailure(apiError(402, said, 'BILLING_LIMIT_EXCEEDED', { reason: 'usage_budget_unavailable', pctLeft: 0 }))).toEqual({ kind: 'limit', text: said, retry: true });
    expect(assistantFailure(apiError(402, 'Usage limit reached (usage_budget_unavailable).', 'BILLING_LIMIT_EXCEEDED', { reason: 'usage_budget_unavailable' }))).toEqual({
      kind: 'limit',
      text: ASSISTANT_FAILURE_COPY.usageUnchecked,
      retry: true
    });
    expect(assistantFailure(apiError(402, USAGE_SENTENCE, 'BILLING_LIMIT_EXCEEDED', { reason: 'usage_budget_exhausted' })).retry).toBe(false);
  });

  it('503 busy free model: the server’s sentence, with Try again', () => {
    const said = "The assistant's free model is busy right now. Nothing was spent — try again in a minute.";
    expect(assistantFailure(apiError(503, said, 'ASSISTANT_BUSY'))).toEqual({ kind: 'busy', text: said, retry: true });
  });

  it('503 with no key on the server: never its ops sentence', () => {
    const f = assistantFailure(
      apiError(503, 'Assistant needs an OpenRouter key. Add one in Settings → API Configuration, or set OPENROUTER_API_KEY on the server.', 'MISSING_ASSISTANT_API_KEY')
    );
    expect(f).toEqual({ kind: 'unavailable', text: ASSISTANT_FAILURE_COPY.unavailable, retry: false });
  });

  it('429 for a guest: how many an hour, when the next one is free, and signing in', () => {
    const resetAt = Date.now() + 20 * 60_000;
    const f = assistantFailure(apiError(429, 'Assistant guest limit reached (5 requests/hour). Retry in 1200s.', 'ASSISTANT_RATE_LIMITED', { scope: 'guest', limit: 5, resetAt }, 1200));
    expect(f.kind).toBe('rate');
    expect(f.retry).toBe(false);
    expect(f.text).toMatch(/^Guests can ask 5 questions an hour\. You can ask again at .+, or sign in to keep going\.$/);
    expect(f.text).not.toMatch(/requests\/hour|1200s|scope/);
    const noTime = assistantFailure(apiError(429, 'x', 'ASSISTANT_RATE_LIMITED', { scope: 'guest', limit: 5 }, 90));
    expect(noTime.text).toContain('You can ask again in about 2 minutes');
  });

  it('429 for an account: a plain wait', () => {
    expect(assistantFailure(apiError(429, 'Too many requests', undefined, { scope: 'user' }))).toEqual({ kind: 'rate', text: ASSISTANT_FAILURE_COPY.rate, retry: false });
  });

  it('offline, a sleeping server, sign-in and anything else', () => {
    expect(assistantFailure(apiError(0, 'Failed to fetch'))).toEqual({ kind: 'offline', text: ASSISTANT_FAILURE_COPY.offline, retry: true });
    expect(assistantFailure(new TypeError('Failed to fetch')).kind).toBe('offline');
    expect(assistantFailure(apiError(502, 'Bad Gateway'))).toEqual({ kind: 'busy', text: ASSISTANT_FAILURE_COPY.waking, retry: true });
    expect(assistantFailure(apiError(401, 'The active account changed. Sign in again and retry.')).kind).toBe('signin');
    expect(assistantFailure(apiError(500, 'TypeError: x is undefined'))).toEqual({ kind: 'error', text: ASSISTANT_FAILURE_COPY.error, retry: true });
    expect(assistantFailure(undefined).kind).toBe('error');
  });

  it('no bubble ever tells people to check their API key', () => {
    for (const text of Object.values(ASSISTANT_FAILURE_COPY)) expect(text).not.toMatch(/api key/i);
  });
});

describe('serverSentence', () => {
  it('takes a full usage sentence, refuses codes, raw forms, money and technical text', () => {
    expect(serverSentence(USAGE_SENTENCE)).toBe(USAGE_SENTENCE);
    expect(serverSentence('BILLING_LIMIT_EXCEEDED')).toBeNull();
    expect(serverSentence('Usage limit reached (usage_budget_exhausted).')).toBeNull();
    expect(serverSentence('At least 120 CT are required.')).toBeNull();
    expect(serverSentence('TypeError: Failed to fetch')).toBeNull();
    expect(serverSentence(42)).toBeNull();
  });
});
