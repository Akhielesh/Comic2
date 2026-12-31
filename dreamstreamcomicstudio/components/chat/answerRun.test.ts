import { describe, expect, it } from 'vitest';
import { createEmptySession, type ChatTurn, type PendingAnswer } from '../../services/chatStorage';
import {
  applyVariant, cardsLine, hasFindings, mayStillBeKept, notKept, pendingAnswerOf, savableSession, settleLoadedTurns, signVersion, toFailedTurn, toInterruptedTurn,
  toStoppedTurn, withAnswer, withPending, withoutPending
} from './answerRun';
import { isHistoryTurn, toRequestMessage } from './context/requestMessages';

const weather = { type: 'weather', data: { place: 'Fixture Town' } } as never;
const trace = { type: 'swarm_trace', data: { agents: [{ status: 'running' }] } } as never;
const question = (patch: Partial<ChatTurn> = {}): ChatTurn => ({ id: 'q', role: 'user', content: 'What is the weather', createdAt: 1, ...patch });
const answer = (patch: Partial<ChatTurn> = {}): ChatTurn => ({ id: 'a', role: 'assistant', content: '', createdAt: 2, startedAt: 2, ...patch });
const run = (patch: Partial<PendingAnswer> = {}): PendingAnswer => ({ turnId: 'a', runId: 'run-1', startedAt: Date.now(), ...patch });
const chat = (...turns: ChatTurn[]) => createEmptySession({ turns });
const lost = { kind: 'connection-lost' as const, message: 'Lost.' };

describe('cards that came before an answer ended early', () => {
  it('stay on the answer when the connection is lost, the model fails or the person stops', () => {
    const cards = answer({ artifacts: [weather] });
    const cut = toInterruptedTurn(cards, lost);
    expect(cut).toMatchObject({ content: '', interrupted: { kind: 'connection-lost', partial: true }, artifacts: [weather] });
    expect(cut.error).toBeUndefined();
    const failed = toFailedTurn(cards, { kind: 'timeout' });
    expect(failed).toMatchObject({ failure: { kind: 'timeout' }, artifacts: [weather] });
    expect(failed.error).toBeUndefined();
    for (const kept of [cut, failed, toStoppedTurn(cards)]) expect(isHistoryTurn(kept)).toBe(true);
  });
  it('are told to the model, so the next answer knows what was there', () => {
    expect(toRequestMessage(toInterruptedTurn(answer({ artifacts: [weather, weather] }), lost)).content).toBe('(Shown as cards: weather.)');
    expect(cardsLine({ artifacts: [trace], images: [{ url: 'https://example.com/a.png' }] })).toBe('(Shown as cards: pictures.)');
  });
  it('the live trace of the work is not a finding: such a turn failed', () => {
    expect(hasFindings(answer({ artifacts: [trace] }))).toBe(false);
    expect(toFailedTurn(answer({ artifacts: [trace] }), { kind: 'timeout' }).error).toBe(true);
    expect(toInterruptedTurn(answer({ artifacts: [trace] }), lost).error).toBe(true);
  });
  it('a regenerate that brought nothing leaves the version it set out from', () => {
    const kept = toInterruptedTurn(answer({ variants: [{ content: 'Earlier.', createdAt: 1 }], activeVariant: 0 }), { ...lost, runId: 'run-1' });
    expect(kept).toMatchObject({ content: 'Earlier.', interrupted: { kind: 'connection-lost', runId: 'run-1' } });
  });
});

describe('an answer written again that ended early with some words', () => {
  const earlier = { content: 'The whole earlier answer.', model: 'm/one', durationMs: 9, createdAt: 1 };
  const again = (patch: Partial<ChatTurn> = {}) => answer({ content: 'A new st', variants: [earlier], activeVariant: 0, ...patch });

  it('keeps the earlier answer one step back, however it ended', () => {
    const ended = [
      toStoppedTurn(again()),
      toInterruptedTurn(again(), { ...lost, runId: 'run-1' }),
      toFailedTurn(again(), { kind: 'timeout' })
    ];
    for (const turn of ended) {
      expect(turn.content).toBe('A new st');
      expect(turn.variants).toHaveLength(2);
      expect(turn.activeVariant).toBe(1);
      // Back to the earlier one: whole, with nothing said about the other. And forward again: it still says how it ended.
      const back = applyVariant(turn, turn.variants![0]);
      expect(back).toMatchObject({ content: earlier.content, model: 'm/one', durationMs: 9 });
      expect(back.stopped ?? back.interrupted ?? back.failure).toBeUndefined();
      const { stopped, interrupted, failure } = applyVariant(back, turn.variants![1]);
      expect({ stopped, interrupted, failure }).toEqual({ stopped: turn.stopped, interrupted: turn.interrupted, failure: turn.failure });
    }
  });

  it('is one version however often its run is met again', () => {
    const cut = signVersion(toInterruptedTurn(again(), { ...lost, runId: 'run-1' }), 'run-1', 1);
    expect(cut.variants?.map((v) => v.runId)).toEqual([undefined, 'run-1']);
    // Picked up later: the whole answer takes the place of the part.
    const whole = signVersion(withAnswer({ ...cut, content: '' }, { text: 'A new story, whole.' }, 20), 'run-1', 2);
    expect(whole.variants?.map((v) => v.content)).toEqual([earlier.content, 'A new story, whole.']);
    expect(whole).toMatchObject({ activeVariant: 1, content: 'A new story, whole.', interrupted: undefined });
    // Another run is a version of its own.
    expect(signVersion(withAnswer(whole, { text: 'Third.' }, 5), 'run-2', 2).variants).toHaveLength(3);
  });

  it('a chat opened again does not count its part twice', () => {
    const cut = toStoppedTurn(again());
    const reopened = settleLoadedTurns(chat(question({ pendingAnswer: run({ startedAt: 1 }) }), cut));
    expect(reopened.turns[1].variants).toHaveLength(2);
  });

  it('an answer the server has no more is not offered again on any version', () => {
    const cut = toInterruptedTurn(again(), { ...lost, runId: 'run-1' });
    const gone = notKept(cut, 'run-1');
    expect(gone.interrupted).toEqual({ kind: 'connection-lost', partial: true });
    expect(gone.variants?.[1].interrupted).toEqual({ kind: 'connection-lost', partial: true });
    expect(notKept(cut, 'another')).toBe(cut);
  });
});

describe('an answer that stopped looking things up', () => {
  it('keeps the reason, what was open and what was found, for Continue', () => {
    const done = withAnswer(answer(), {
      text: 'So far.', finishReason: 'steps', openTasks: [{ tool: 'web_search', query: 'ferry times' }], gathered: [{ tool: 'get_weather', text: 'Rain.' }],
      notices: [{ tool: 'answer_end', level: 'info', message: 'said by the client itself' }]
    }, 10);
    expect(done).toMatchObject({ finishReason: 'steps', openTasks: [{ tool: 'web_search' }], gathered: [{ text: 'Rain.' }] });
    expect(done.notices).toBeUndefined();
    expect(done.variants?.[0]).toMatchObject({ finishReason: 'steps', gathered: [{ text: 'Rain.' }] });
  });
});

describe('the mark of a run on its question', () => {
  it('is put on the last question before the answer, and only there', () => {
    const turns = withPending([question({ id: 'q0', pendingAnswer: run({ runId: 'old' }) }), answer({ id: 'a0', content: 'x' }), question(), answer()], run());
    expect(turns.map((t) => t.pendingAnswer?.runId)).toEqual([undefined, undefined, 'run-1', undefined]);
    expect(pendingAnswerOf({ turns })?.runId).toBe('run-1');
    expect(withoutPending(turns[2], 'another').pendingAnswer).toBeDefined();
    expect(withoutPending(turns[2], 'run-1').pendingAnswer).toBeUndefined();
  });
  it('is worth following only while the server may keep the answer', () => {
    expect(mayStillBeKept(run())).toBe(true);
    expect(mayStillBeKept(run({ startedAt: Date.now() - 26 * 60_000 }))).toBe(false);
    expect(mayStillBeKept(undefined)).toBe(false);
  });
});

describe('the copy saved while an answer is on its way', () => {
  it('has the words so far, with nothing left running and the mark of connected content', () => {
    const saved = savableSession(chat(
      question({ pendingAnswer: run({ connectorPrivacy: true }) }), answer({ content: 'Half', activity: [{ tool: 'web_search', status: 'running' }] })
    ));
    expect(saved.turns[1]).toMatchObject({ content: 'Half', connectorData: true, activity: [{ status: 'done' }] });
    expect(saved.turns[0].pendingAnswer?.runId).toBe('run-1');
  });
  it('has no empty bubble, and the earlier version of an answer being written again', () => {
    expect(savableSession(chat(question({ pendingAnswer: run() }), answer())).turns).toHaveLength(1);
    const again = savableSession(chat(question({ pendingAnswer: run() }), answer({ content: 'New so', variants: [{ content: 'Earlier.', createdAt: 1 }], activeVariant: 0 })));
    expect(again.turns[1].content).toBe('Earlier.');
  });
  it('never sends a waiting message by itself later', () => {
    const saved = savableSession(chat(question(), answer({ error: true, failure: { kind: 'offline', waiting: true } })));
    expect(saved.turns[1].failure).toEqual({ kind: 'offline', waiting: undefined });
  });
});

describe('a chat as it was left', () => {
  const old = run({ startedAt: Date.now() - 60 * 60_000 });
  it('is left alone while the server may still have the answer', () => {
    const s = chat(question({ pendingAnswer: run() }), answer({ content: 'Half' }));
    expect(settleLoadedTurns(s)).toBe(s);
  });
  it('keeps the part that arrived, and says the rest did not', () => {
    const s = settleLoadedTurns(chat(question({ pendingAnswer: old }), answer({ content: 'Half' })));
    expect(s.turns[1]).toMatchObject({ content: 'Half', interrupted: { kind: 'connection-lost', partial: true } });
    expect(s.turns[0].pendingAnswer).toBeUndefined();
  });
  it('ends on the question when nothing arrived', () => {
    const s = settleLoadedTurns(chat(question({ pendingAnswer: old })));
    expect(s.turns).toEqual([expect.objectContaining({ id: 'q' })]);
    expect(s.turns[0].pendingAnswer).toBeUndefined();
  });
  it('keeps the earlier answer when its new version was lost, and says so', () => {
    const s = settleLoadedTurns(chat(question({ pendingAnswer: old }), answer({ content: 'Earlier.', durationMs: 5, variants: [{ content: 'Earlier.', createdAt: 1 }], activeVariant: 0 })));
    expect(s.turns[1]).toMatchObject({ content: 'Earlier.', interrupted: { kind: 'connection-lost' } });
    expect(s.turns[1].interrupted?.partial).toBeUndefined();
  });
});
