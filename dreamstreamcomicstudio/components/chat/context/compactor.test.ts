import { describe, expect, it, vi } from 'vitest';
import type { ChatCompactRequest, ChatCompactResponse } from '../../../apiTypes';
import type { ChatSession, ChatTurn } from '../../../services/chatStorage';
import { MAX_COMPACT_MESSAGES } from '../../../shared/context/limits';
import { createCompactor, type CompactorHost } from './compactor';
import { requestHistory } from './contextPlan';

const talk = (n: number): ChatTurn[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: `Line ${i} about the wall.`, createdAt: i }));
const big = { size: 1_000_000, assumed: false };

const setup = (turns: ChatTurn[], context?: ChatSession['context']) => {
  let session = { id: 's', title: 'Wall', createdAt: 1, updatedAt: 1, turns, ...(context ? { context } : {}) } as unknown as ChatSession;
  const host: CompactorHost = {
    session: (id) => (id === 's' ? session : undefined),
    change: (_id, updater) => { session = updater(session); },
    room: () => big,
    source: () => 'openrouter'
  };
  const call = vi.fn(async (request: ChatCompactRequest): Promise<ChatCompactResponse> => ({ text: `Sum of ${request.messages.length}`, madeBy: 'model', model: 'small' }));
  return { controls: createCompactor(host, call), call, now: () => session, set: (next: Partial<ChatSession>) => { session = { ...session, ...next }; } };
};

describe('after an answer', () => {
  it('a chat with room is left alone, and nothing is asked', async () => {
    const { controls, call, now } = setup(talk(12));
    const before = now();
    await controls.afterAnswer('s');
    expect(call).not.toHaveBeenCalled();
    expect(now()).toBe(before);
  });

  it('a long one is summed up in the background; its messages stay the same objects', async () => {
    const turns = talk(44);
    const { controls, call, now } = setup(turns);
    const states: string[] = [];
    controls.subscribe(() => states.push(controls.state('s')));
    await controls.afterAnswer('s');
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0][0]).toMatchObject({ source: 'openrouter' });
    expect(states).toEqual(['busy', 'idle']);
    expect(now().turns).toBe(turns);
    expect(now().context?.summary).toMatchObject({ madeBy: 'model', model: 'small', rounds: 1 });
    expect(now().context?.summary).not.toHaveProperty('asked');
    expect(now().updatedAt).toBeGreaterThan(1);
    expect(requestHistory(now().turns, now().context, big).contextSummary?.text).toMatch(/^Sum of/);
    // It is done: the next answer asks for nothing.
    await controls.afterAnswer('s');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('never when the person turned it off; "Compact now" still works', async () => {
    const { controls, call, now } = setup(talk(44));
    controls.setAuto('s', false);
    expect(now().context).toEqual({ auto: false });
    await controls.afterAnswer('s');
    expect(call).not.toHaveBeenCalled();
    await controls.compact('s');
    expect(now().context).toMatchObject({ auto: false, summary: { asked: true, turns: 40 } });
    controls.setAuto('s', true);
    expect(now().context).not.toHaveProperty('auto');
  });

  it('one at a time for a chat, and a failure in the background is not the person\'s to hear', async () => {
    const { controls, call, now } = setup(talk(44));
    let fail: (e: Error) => void = () => {};
    call.mockImplementationOnce(() => new Promise((_ok, no) => { fail = no; }));
    const running = controls.afterAnswer('s');
    void controls.compact('s');
    expect(call).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await running;
    expect(controls.state('s')).toBe('idle');
    expect(now().context).toBeUndefined();
    call.mockRejectedValueOnce(new Error('offline'));
    await controls.compact('s');
    expect(controls.state('s')).toBe('failed');
  });
});

it('one the person asked for that came back empty, or for messages that changed meanwhile, says so', async () => {
  const { controls, call, now, set } = setup(talk(44));
  call.mockResolvedValueOnce({ text: ' ', madeBy: 'model' });
  await controls.compact('s');
  expect(controls.state('s')).toBe('failed');
  call.mockImplementationOnce(async () => {
    set({ turns: now().turns.slice(0, 4) });
    return { text: 'Sum', madeBy: 'model' };
  });
  set({ turns: talk(44) });
  await controls.compact('s');
  expect(controls.state('s')).toBe('failed');
  expect(now().context?.summary).toBeUndefined();
});

describe('a chat that changes while its summary is written', () => {
  it('a new question and answer keep it; an edited older turn throws it away', async () => {
    for (const [change, kept] of [
      [(turns: ChatTurn[]) => [...turns, { id: 'n', role: 'user' as const, content: 'And the gate?', createdAt: 99 }], true],
      [(turns: ChatTurn[]) => turns.map((t) => (t.id === 't3' ? { ...t, content: 'Changed.' } : t)), false],
      [(turns: ChatTurn[]) => turns.slice(0, 4), false]
    ] as const) {
      const { controls, call, now, set } = setup(talk(44));
      call.mockImplementationOnce(async () => {
        set({ turns: change(now().turns) });
        return { text: 'Sum', madeBy: 'model' };
      });
      await controls.afterAnswer('s');
      expect(Boolean(now().context?.summary)).toBe(kept);
    }
  });
});

describe('what the person does with the summary', () => {
  it('writes in it: their words are used, stay in use when it grows, and are only replaced on request', async () => {
    const { controls, call, now, set } = setup(talk(44));
    await controls.compact('s');
    controls.edit('s', '  The wall is mine.  ');
    expect(now().context?.summary).toMatchObject({ text: 'The wall is mine.', madeBy: 'person', asked: true });
    set({ turns: [...now().turns, ...talk(90).slice(44)] });
    await controls.afterAnswer('s');
    expect(call.mock.calls.at(-1)![0].previous).toMatchObject({ text: 'The wall is mine.', turns: 40 });
    expect(now().context?.summary).toMatchObject({ asked: true, rounds: 2 });
    await controls.again('s');
    expect(call.mock.calls.at(-1)![0].previous).toBeUndefined();
  });

  it('empties it: the older messages are read whole again', async () => {
    const { controls, now } = setup(talk(20));
    await controls.compact('s');
    expect(requestHistory(now().turns, now().context, big).messages).toHaveLength(4);
    controls.edit('s', '   ');
    expect(now().context?.summary).toBeUndefined();
    expect(requestHistory(now().turns, now().context, big).messages).toHaveLength(20);
  });

  it('keeps and lets go of a message', () => {
    const { controls, now } = setup(talk(6));
    controls.pin('s', 't1', true);
    controls.pin('s', 't3', true);
    controls.pin('s', 't1', false);
    expect(now().context?.pinned).toEqual(['t3']);
  });
});

it('a very long chat is summed up in steps, each adding to the one before', async () => {
  const { controls, call, now } = setup(talk(MAX_COMPACT_MESSAGES * 2 + 100));
  await controls.afterAnswer('s');
  expect(call).toHaveBeenCalledTimes(3);
  expect(call.mock.calls[1][0].previous?.turns).toBe(MAX_COMPACT_MESSAGES);
  expect(now().context?.summary).toMatchObject({ rounds: 3 });
  expect(now().context!.summary!.turns).toBeGreaterThan(MAX_COMPACT_MESSAGES * 2);
});

it('a summary of an answer from a connected account is marked, whatever the server said', async () => {
  const turns = talk(44).map((t) => (t.id === 't5' ? ({ ...t, connectorData: true } as ChatTurn) : t));
  const { controls, now } = setup(turns);
  await controls.afterAnswer('s');
  expect(now().context?.summary?.connectorData).toBe(true);
});
