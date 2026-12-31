import { describe, expect, it } from 'vitest';
import { ChatFailureError, classifyChatFailure, failureCopy, legacyCutOf, legacyFailureOf, requestLimitWait, type ChatFailureKind } from './chatErrors';

const httpError = (message: string, status: number, code?: string) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
const v2 = (code: string, extra: Record<string, unknown> = {}) =>
  new ChatFailureError({ code, message: 'words from the server', ...extra } as never);

describe('classifyChatFailure', () => {
  const cases: [string, unknown, ChatFailureKind][] = [
    ['a model that timed out (v2)', v2('MODEL_TIMEOUT'), 'timeout'],
    ['an overloaded model (v2)', v2('MODEL_OVERLOADED'), 'busy'],
    ['a model whose service is down (v2)', v2('MODEL_DOWN'), 'down'],
    ['a key the provider refused (v2)', v2('KEY_INVALID'), 'key-refused'],
    ['the shared key at its cap (v2)', v2('PLATFORM_CAPPED'), 'capacity'],
    ['the person’s own allowance used up (v2)', v2('PLATFORM_CAPPED', { action: 'open_usage' }), 'usage-used-up'],
    ['no key at all', httpError('Chat needs an OpenRouter key.', 400, 'MISSING_CHAT_API_KEY'), 'needs-key'],
    ['usage refused before the model ran', httpError('Used up.', 402, 'BUDGET_EXCEEDED'), 'usage-used-up'],
    ['signed out', httpError('Unauthorized', 401), 'signed-out'],
    ['too many requests', httpError('Slow down', 429), 'busy'],
    ['a dropped connection before the start', new Error('Failed to fetch'), 'unreachable'],
    ['an older server’s timeout words', new Error('OpenRouter timed out after 60s'), 'timeout'],
    ['a server fault', httpError('Internal server error', 500), 'server'],
    ['a server that is starting', httpError('The server is starting up.', 503, 'backend_starting'), 'starting'],
    ['the edge could not reach the server', httpError('The DreamStream server could not be reached.', 502, 'backend_unreachable'), 'starting'],
    ['nothing of ours answered yet', httpError('Bad gateway', 502), 'starting'],
    ['a web page in place of the answer', Object.assign(httpError('A web page came back.', 502), { details: { contentType: 'text/html' } }), 'unreachable'],
    ['a missing key told with a 503', httpError('No key.', 503, 'MISSING_CHAT_API_KEY'), 'needs-key'],
    ['a sign-in that has run out', httpError('Invalid or expired token', 401, 'AUTH_TOKEN_EXPIRED'), 'signed-out'],
    ['a chat the model cannot read whole (v2)', v2('CONTEXT_TOO_LONG'), 'too-long'],
    ['DreamStream’s own key turned down (v2)', v2('KEY_INVALID', { action: 'switch_model' }), 'service-refused'],
    ['the same without a stream', httpError('The AI service refused the request. Please try again later.', 401, 'PROVIDER_KEY_REJECTED'), 'service-refused'],
    ['the person’s own refused key without a stream', httpError('Your API key was refused. Check it in Settings → API keys.', 401, 'PROVIDER_KEY_REJECTED'), 'key-refused'],
    ['a service with a fault', httpError('The AI provider had a temporary problem. Please try again.', 502, 'BAD_GATEWAY'), 'down'],
    ['a request the service turned down', httpError('OpenAI couldn’t take this request. Try again, rephrase it, or pick another model.', 502, 'PROVIDER_REJECTED'), 'model-cannot'],
    ['our own limit on requests', Object.assign(httpError('Many requests', 429, 'RATE_LIMITED'), { details: { scope: 'text', retryAfterMs: 12_400 } }), 'too-fast'],
    ['a busy model without a stream', Object.assign(httpError('Too many requests right now', 429, 'RATE_LIMITED'), { details: {} }), 'busy']
  ];
  it.each(cases)('%s', (_name, err, kind) => {
    expect(classifyChatFailure(err).kind).toBe(kind);
  });

  it('says offline only when the browser says so', () => {
    expect(classifyChatFailure(new Error('Failed to fetch'), { online: false }).kind).toBe('offline');
    expect(classifyChatFailure(v2('MODEL_TIMEOUT'), { online: false }).kind).toBe('timeout');
  });

  it('carries the model and the wait the server named', () => {
    expect(classifyChatFailure(v2('RATE_LIMITED', { modelName: 'Fixture Large', retryAfterSec: 20 }))).toMatchObject({
      kind: 'busy', modelName: 'Fixture Large', retryAfterSec: 20
    });
  });

  it('our own limit says when it is over', () => {
    const before = Date.now();
    const f = classifyChatFailure(Object.assign(httpError('Many requests', 429, 'RATE_LIMITED'), { details: { scope: 'text', retryAfterMs: 12_400 } }));
    expect(f.retryAfterSec).toBe(13);
    expect(f.retryAt).toBeGreaterThanOrEqual(before + 13_000);
    expect(failureCopy(f).body).toContain('You can go on in 13 seconds.');
    expect(failureCopy({ ...f, retryAfterSec: 1 }).body).toContain('in 1 second.');
    expect(requestLimitWait(httpError('Slow down', 429))).toBeUndefined();
  });

  it('never keeps a raw provider dump as detail', () => {
    expect(classifyChatFailure(httpError('{"error":{"trace":"x"}}', 500)).detail).toBeUndefined();
    expect(classifyChatFailure(httpError('invalid input syntax for type uuid: "a"', 500)).detail).toBeUndefined();
  });
});

describe('failureCopy', () => {
  const all: ChatFailureKind[] = [
    'timeout', 'busy', 'down', 'model-unavailable', 'model-cannot', 'needs-key', 'key-refused', 'key-limit', 'usage-used-up', 'capacity', 'refused',
    'offline', 'starting', 'unreachable', 'signed-out', 'too-long', 'service-refused', 'too-fast', 'server'
  ];
  it('sends the person to API settings only when a key is the problem', () => {
    const toKeys = all.filter((kind) => failureCopy({ kind }).actions.includes('open-keys'));
    expect(toKeys).toEqual(['needs-key', 'key-refused', 'key-limit']);
    for (const kind of all.filter((k) => !toKeys.includes(k))) {
      const { title, body } = failureCopy({ kind });
      expect(`${title} ${body}`).not.toMatch(/\bkey\b/i);
    }
  });
  it('a model that is down or busy leaves Auto as a way to an answer now', () => {
    // Free only is on until someone turns it off, so a chosen model is never swapped for a paid one by itself.
    expect(failureCopy({ kind: 'down' }).actions[0]).toBe('use-auto');
    expect(failureCopy({ kind: 'busy' }).actions).toEqual(['retry', 'use-auto', 'choose-model']);
  });
  it('offers what will most likely work, not only Retry', () => {
    expect(failureCopy({ kind: 'capacity' }).actions).toContain('use-auto');
    expect(failureCopy({ kind: 'signed-out' }).actions[0]).toBe('sign-in');
    expect(failureCopy({ kind: 'offline' }).actions[0]).toBe('when-online');
    expect(failureCopy({ kind: 'offline', waiting: true }).actions).toEqual(['cancel-wait']);
    expect(failureCopy({ kind: 'server' }).actions).toEqual(['retry', 'use-auto', 'choose-model']);
    expect(failureCopy({ kind: 'too-long' }).actions).not.toContain('retry');
  });
  it('a picture no free model can see: a paid one for this message, or another model', () => {
    const copy = failureCopy({ kind: 'model-cannot', code: 'NO_FREE_VISION_MODEL', detail: 'words' });
    expect(copy.actions).toEqual(['allow-paid', 'choose-model']);
    expect(copy.body).toContain('counts toward your usage');
  });
  it('a missing key is not told as a fault of the model', () => {
    expect(failureCopy({ kind: 'needs-key', code: 'MISSING_CHAT_API_KEY' })).toMatchObject({ title: 'There is no key to use here', actions: ['open-keys', 'use-auto'] });
  });
  it('every cause has words and a way forward', () => {
    for (const kind of all) {
      const copy = failureCopy({ kind });
      expect(copy.title && copy.body).toBeTruthy();
      expect(copy.actions.length).toBeGreaterThan(0);
      expect(`${copy.title}${copy.body}`).not.toMatch(/[!\u2014]/);
    }
  });
});

describe('answers saved before the cause was kept apart', () => {
  it('reads a failed turn back without its "check your API key" advice', () => {
    const saved = "**Couldn't complete that.** The model took too long to respond and the connection timed out.\n\nIf this keeps happening, check your API key in Settings → API Configuration.";
    expect(legacyFailureOf(saved)).toEqual({ kind: 'timeout' });
  });
  it('separates a partial answer from the note written into it, and leaves other answers alone', () => {
    expect(legacyCutOf('Half an answer.\n\n---\n*⚠️ Response interrupted: The connection dropped.*')).toEqual({
      content: 'Half an answer.', note: 'The connection dropped.'
    });
    expect(legacyCutOf('A whole answer.\n\n---\n*A closing line*')).toBeNull();
  });
});
