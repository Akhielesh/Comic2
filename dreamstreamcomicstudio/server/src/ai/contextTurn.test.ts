// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

const catalog = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../services/modelCatalog.js', () => ({ getCatalog: catalog.get }));
import { contextForTurn, windowIn, windowsOf } from './contextTurn.js';
import { isRecord } from './contextFold.js';
import type { ChatMessage } from './providers/types.js';

const MODELS = [{ id: 'vendor/tiny', contextLength: 8_000 }, { id: 'vendor/roomy', contextLength: 200_000 }, { id: 'vendor/unknown' }];
const chat = (n: number, chars: number): ChatMessage[] =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `Message ${i}. ${'word '.repeat(chars / 5)}` }));
const turn = (over: Partial<Parameters<typeof contextForTurn>[0]>) =>
  contextForTurn({ provider: 'openrouter', model: 'vendor/roomy', messages: chat(21, 2_000), tools: [], fixedChars: 4_000, answerTokens: 8_192, webSearch: false, folded: 0, cutQuestion: false, ...over });

describe('the room of a model', () => {
  it('a routing variant has the window of its base model, a free one only its own', () => {
    expect(windowIn(MODELS, 'vendor/tiny')).toBe(8_000);
    expect(windowIn(MODELS, 'Vendor/Tiny:nitro')).toBe(8_000);
    expect(windowIn(MODELS, 'vendor/tiny:free')).toBeUndefined();
    expect(windowIn(MODELS, 'vendor/unknown')).toBeUndefined();
  });

  it('a list that cannot be read makes nobody wait and fails nothing', async () => {
    catalog.get.mockRejectedValueOnce(new Error('down'));
    expect((await windowsOf('openrouter'))('vendor/tiny')).toBeUndefined();
    vi.useFakeTimers();
    catalog.get.mockReturnValueOnce(new Promise(() => {}));
    const waiting = windowsOf('openrouter');
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await waiting)('vendor/tiny')).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('a turn and the room of its model', () => {
  it('a roomy model gets the chat as it is, and nothing is said', async () => {
    catalog.get.mockResolvedValue({ models: MODELS });
    const messages = chat(21, 2_000);
    const out = await turn({ messages });
    expect(out.messages).toEqual(messages);
    expect(out.notices).toEqual([]);
  });

  it('a small model gets a record of the older messages and the newest whole, and the person hears it', async () => {
    const out = await turn({ model: 'vendor/tiny' });
    expect(isRecord(out.messages[0])).toBe(true);
    expect(out.messages.at(-1)!.content).toContain('Message 20.');
    expect(out.messages.reduce((n, m) => n + String(m.content).length, 0)).toBeLessThan(8_000 * 4);
    expect(out.notices).toHaveLength(1);
    expect(out.notices[0].message).toContain('The chat itself is unchanged');
    out.context.probe.measure(out.messages, 0, undefined);
    expect(out.context.probe.receipt('vendor/tiny')!.folded).toBeGreaterThan(0);
  });

  it('a small model is asked for a shorter answer, so there is room to read', async () => {
    expect((await turn({ model: 'vendor/tiny' })).context.maxTokens).toBe(2_000);
    expect((await turn({})).context.maxTokens).toBeUndefined();
  });

  it('when nobody picked the model, the chat stays whole for the roomiest one of the turn', async () => {
    const out = await turn({ model: 'vendor/tiny', others: ['vendor/unknown', 'vendor/roomy'] });
    expect(out.messages).toHaveLength(21);
    expect(out.notices).toEqual([]);
    expect(out.context.maxTokens).toBeUndefined();
  });

  it('the tools a small model has no room for stay home, and an unknown size changes nothing', async () => {
    const tools = Array.from({ length: 30 }, (_, i) => ({ name: `tool_${i}`, description: 'Does one thing. '.repeat(30), parameters: {} }));
    expect((await turn({ model: 'vendor/tiny', tools, messages: chat(1, 100) })).tools).toBeLessThan(30);
    expect((await turn({ tools })).tools).toBe(30);
    const unknown = await turn({ model: 'vendor/unknown', tools });
    expect(unknown.tools).toBe(30);
    expect(unknown.messages).toHaveLength(21);
  });

  it('a question longer than one message may be is said', async () => {
    expect((await turn({ cutQuestion: true })).notices.map((n) => n.message).join()).toContain('very long');
  });
});
