// @vitest-environment node
// What a chat turn teaches the shared health record: only what is true of the model for everyone. A key's own
// settings and a request no endpoint may take say nothing about it; a model the vendor had to pass over does.
// The provider is a scripted fake; no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatAttempt } from '../../../shared/chatStream.js';
import { countsForHealth } from '../../../shared/modelHealth.js';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

type Step = { throws: Error } | Partial<GenerateTextResult>;
const fake = vi.hoisted(() => ({ byok: false, script: [] as unknown[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest): Promise<GenerateTextResult> => {
    const step = (fake.script.shift() ?? { text: 'done' }) as Step;
    if ('throws' in step) throw step.throws;
    return { text: 'done', model: req.model, usage: {}, ...step } as GenerateTextResult;
  };
  const provider = { generateText: run, generateTextStream: run, generateImage: vi.fn(), listModels: vi.fn() };
  return { getProvider: () => provider, resolveProviderContext: () => ({ apiKey: 'k', byok: fake.byok }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/telemetryAnalytics.js', () => ({ getRecentTextOutcomes: async () => [] }));

const { runChat } = await import('./chat.js');
const { makeProviderError } = await import('./providers/errors.js');
const { dataPolicyUnavailableError } = await import('./privacy/openrouterPolicy.js');
const { runWithConnectorPrivacy } = await import('./privacy/scope.js');
const { __resetTextModelHealth, isInTrouble, textModelHealthReport } = await import('./textModelHealth.js');

const M = 'vendor/smart';
const NEXT = 'vendor/next';
const lookup = { name: 'get_weather', description: 'weather', parameters: { type: 'object', properties: {} }, execute: async () => ({ content: 'mild' }) };
const ask = async (extra: Record<string, unknown> = {}) => {
  const attempts: ChatAttempt[] = [];
  await runChat({
    provider: 'openrouter',
    apiKey: undefined,
    model: M,
    messages: [{ role: 'user', content: 'Weather in Lisbon this week' }],
    onDelta: () => undefined,
    onAttempt: (a: ChatAttempt) => attempts.push(a),
    ...extra
  } as never).catch(() => undefined);
  return attempts;
};
const noEndpoint = (byok: boolean) => makeProviderError(404, 'OpenRouter stream failed: 404 No endpoints found matching your data policy', { byok });

beforeEach(() => {
  fake.byok = false;
  fake.script = [];
  __resetTextModelHealth();
});

describe('failures that say nothing about the model', () => {
  it('a key whose own settings block a model', async () => {
    fake.byok = true;
    fake.script = [{ throws: noEndpoint(true) }, { throws: noEndpoint(true) }];
    expect(await ask({ onlyThisModel: true })).toMatchObject([{ model: M, ok: false, code: 'MODEL_UNAVAILABLE' }]);
    await ask({ onlyThisModel: true });
    expect(isInTrouble(M)).toBe(false);
    expect(textModelHealthReport().models).toEqual({});
  });

  it('a message with connected content that no private endpoint may take', async () => {
    fake.script = [{ throws: dataPolicyUnavailableError(noEndpoint(false)) }, { throws: dataPolicyUnavailableError(noEndpoint(false)) }];
    const connected = () => runWithConnectorPrivacy(true, () => ask({ onlyThisModel: true }));
    expect(await connected()).toMatchObject([{ model: M, ok: false }]);
    await connected();
    expect(isInTrouble(M)).toBe(false);
  });

  it('and the page is told so, whether another model answered or none did', async () => {
    const refused = () => ({ throws: dataPolicyUnavailableError(noEndpoint(false)) });
    /** The attempts as the page gets them, and which of them it learns from (services/modelHealth). */
    const told = async (extra: Record<string, unknown>) =>
      (await runWithConnectorPrivacy(true, () => ask(extra))).map((a) => JSON.parse(JSON.stringify(a)) as ChatAttempt).map((a) => [a.model, a.ok, countsForHealth(a)]);
    fake.script = [refused(), { model: NEXT }];
    expect(await told({ fallbackModels: [M, NEXT] })).toEqual([[M, false, false], [NEXT, true, true]]);
    fake.script = [refused()];
    expect(await told({ onlyThisModel: true })).toEqual([[M, false, false]]);
    // A model that is really gone is still said.
    fake.script = [{ throws: noEndpoint(false) }];
    expect((await ask({ onlyThisModel: true })).map(countsForHealth)).toEqual([true]);
  });

  it('but a model that was down for such a message is down', async () => {
    fake.script = [{ throws: makeProviderError(503, 'OpenRouter stream failed: 503', {}) }, { throws: makeProviderError(503, 'OpenRouter stream failed: 503', {}) }];
    await runWithConnectorPrivacy(true, () => ask({ onlyThisModel: true }));
    await runWithConnectorPrivacy(true, () => ask({ onlyThisModel: true }));
    expect(isInTrouble(M)).toBe(true);
  });
});

it('a model gone for everyone still counts', async () => {
  fake.script = [{ throws: noEndpoint(false) }, { throws: noEndpoint(false) }];
  await ask({ onlyThisModel: true });
  await ask({ onlyThisModel: true });
  expect(isInTrouble(M)).toBe(true);
});

describe('a model the vendor passed over to answer from the next one', () => {
  const list = { fallbackModels: [M, NEXT] };

  it('is remembered, so Auto stops leading with it, and is not one of the attempts shown', async () => {
    fake.script = [{ model: NEXT }, { model: NEXT }];
    expect(await ask(list)).toMatchObject([{ model: NEXT, ok: true }]);
    expect(isInTrouble(M)).toBe(false);
    expect(await ask(list)).toMatchObject([{ model: NEXT, ok: true }]);
    expect(isInTrouble(M)).toBe(true);
    expect(isInTrouble(NEXT)).toBe(false);
    // The provider answered both times.
    expect(textModelHealthReport().providers.openrouter).toMatchObject({ ok: 2, failed: 0 });
  });

  it('counts once a turn, however many rounds the turn took', async () => {
    const calls = { text: '', model: NEXT, toolCalls: [{ id: 'c', name: 'get_weather', arguments: '{}' }] };
    fake.script = [calls, calls, { model: NEXT }];
    await ask({ ...list, tools: [lookup] });
    expect(textModelHealthReport().models[M]).toMatchObject({ failed: 1 });
  });

  it('says nothing of a message whose connected content limits where it may go', async () => {
    fake.script = [{ model: NEXT }, { model: NEXT }];
    await runWithConnectorPrivacy(true, () => ask(list));
    await runWithConnectorPrivacy(true, () => ask(list));
    expect(textModelHealthReport().models[M]).toBeUndefined();
  });

  it('says nothing on someone’s own key, or when the same model answered under a dated name', async () => {
    fake.script = [{ model: `${M}-2026-05-01` }, { model: `${M}-2026-05-01` }];
    await ask(list);
    await ask(list);
    expect(textModelHealthReport().models[M]).toMatchObject({ ok: 2, failed: 0 });
    __resetTextModelHealth();
    fake.byok = true;
    fake.script = [{ model: NEXT }, { model: NEXT }];
    await ask(list);
    await ask(list);
    expect(textModelHealthReport().models[M]).toBeUndefined();
  });
});
