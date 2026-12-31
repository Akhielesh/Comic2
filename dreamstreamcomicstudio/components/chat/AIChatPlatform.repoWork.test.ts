// @vitest-environment jsdom
// What the next request says about work in a repository whose turn was cut off: the cards stay on screen, and one line
// tells the model which branch, commit and run it had reached. Every other turn goes back exactly as it was.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));

import { isHistoryTurn, repoWorkSoFar, toFailedTurn, toInterruptedTurn, toNoticeTurn, toRequestMessage, toStoppedTurn } from './AIChatPlatform';
import type { ChatTurn } from '../../services/chatStorage';
import { repoTurn } from '../../server/src/ai/chatIntent';
import { messagesCarryConnectorData } from '../../server/src/ai/privacy/connectorData';

const work = (over: Record<string, unknown> = {}) => ({
  type: 'github_workspace',
  data: { connectionId: 'c1', repo: 'octo/shop', branch: 'dreamstream/checkout', baseBranch: 'develop', commit: { sha: 'a'.repeat(40), message: 'Add the checkout' }, changes: [], ...over }
});
const run = (over: Record<string, unknown> = {}) => ({
  type: 'github_run',
  data: { connectionId: 'c1', repo: 'octo/shop', runId: 'mrun1abc-0a1b2c', branch: 'dreamstream/checkout', status: 'failed', commands: ['npm test'], steps: [], ...over }
});
const turn = (artifacts: unknown[], over: Partial<ChatTurn> = {}): ChatTurn =>
  ({ id: 't1', role: 'assistant', content: '', createdAt: 1, artifacts, ...over }) as ChatTurn;
const FAILURE = { code: 'UNKNOWN', message: 'It failed.' } as never;
const LINE = `Stopped before finishing. Work so far in octo/shop: branch dreamstream/checkout (from develop), commit aaaaaaa, run mrun1abc-0a1b2c: failed.`;

describe('a turn that was cut off in the middle of repository work', () => {
  it.each([
    ['stopped by the person', (t: ChatTurn) => toStoppedTurn(t)],
    ['cut by the connection', (t: ChatTurn) => toInterruptedTurn(t, { kind: 'connection' as never, message: 'The connection was lost.' })],
    ['failed', (t: ChatTurn) => toFailedTurn(t, FAILURE)]
  ])('%s: the next request says where the work stood', (_, end) => {
    const cut = end(turn([work({ commit: { sha: 'b'.repeat(40), message: 'First' } }), work(), run()]));
    expect(isHistoryTurn(cut)).toBe(true);
    const message = toRequestMessage(cut);
    expect(message).toEqual({ role: 'assistant', content: LINE, connectorData: true });
    expect(messagesCarryConnectorData([message])).toBe(true);
  });

  it('one that ended early by itself says it too', () => {
    for (const over of [{ partial: true }, { finishReason: 'cut' }] as Partial<ChatTurn>[]) {
      expect(repoWorkSoFar(turn([work(), run()], { durationMs: 900, content: 'The checkout is', ...over })), JSON.stringify(over)).toBe(LINE);
    }
    expect(repoWorkSoFar(turn([work(), run()], { durationMs: 900, content: 'The checkout is done.' }))).toBe('');
  });

  it('what it had written so far comes first', () => {
    const cut = toStoppedTurn(turn([work({ baseBranch: 'dreamstream/checkout', pull: { number: 12, title: 'x', draft: true, state: 'open' } })], { content: 'The checkout is' }));
    expect(toRequestMessage(cut).content).toBe('The checkout is\n\nStopped before finishing. Work so far in octo/shop: branch dreamstream/checkout, commit aaaaaaa, pull request #12.');
  });

  it('a pull request that a later commit card leaves out is still named', () => {
    const cut = toStoppedTurn(turn([work({ pull: { number: 12, title: 'x', draft: true, state: 'open' } }), work({ commit: { sha: 'c'.repeat(40), message: 'More' } })]));
    expect(repoWorkSoFar(cut)).toBe('Stopped before finishing. Work so far in octo/shop: branch dreamstream/checkout (from develop), commit ccccccc, pull request #12.');
  });

  it('a page that closed on it left no word of how it ended: a run that began and has no response time was cut off', () => {
    const left = turn([work(), run()], { startedAt: 1 });
    expect(repoWorkSoFar(left)).toBe(LINE);
    expect(isHistoryTurn(left)).toBe(true);
    expect(repoWorkSoFar({ ...left, durationMs: 0 })).toBe('');
  });

  it('an earlier version that was cut off says so when it is shown again', () => {
    const versions = [
      { content: 'The form is in.', createdAt: 1, artifacts: [work(), run()] },
      { content: 'All done.', createdAt: 2, durationMs: 9, artifacts: [work(), run({ status: 'passed' })] }
    ];
    const shown = (i: number) => turn(versions[i].artifacts, { content: versions[i].content, durationMs: versions[i].durationMs, startedAt: 1, variants: versions as never, activeVariant: i });
    expect(toRequestMessage(shown(0)).content).toBe(`The form is in.\n\n${LINE}`);
    expect(toRequestMessage(shown(1)).content).toBe('All done.');
  });

  it('a run that was still going, and one on its own', () => {
    expect(repoWorkSoFar(toStoppedTurn(turn([run({ status: 'running', branch: 'main' })])))).toBe(
      'Stopped before finishing. Work so far in octo/shop: run mrun1abc-0a1b2c on branch main: not finished when this stopped.'
    );
  });

  it('work in two repositories is told for each of them, with its own branch, commit and run', () => {
    const shop = work({ repo: 'nina/shop', branch: 'dreamstream/receipts', baseBranch: 'main' });
    const api = run({ repo: 'nina/api', branch: 'main', status: 'passed' });
    const ofShop = 'Work so far in nina/shop: branch dreamstream/receipts (from main), commit aaaaaaa.';
    const ofApi = 'Work so far in nina/api: run mrun1abc-0a1b2c on branch main: passed.';
    expect(repoWorkSoFar(toStoppedTurn(turn([api, shop])))).toBe(`Stopped before finishing. ${ofShop} ${ofApi}`);
    expect(repoWorkSoFar(toStoppedTurn(turn([shop, api])))).toBe(`Stopped before finishing. ${ofApi} ${ofShop}`);
    const both = [work({ repo: 'nina/api', branch: 'dreamstream/mail', baseBranch: 'main', commit: { sha: 'd'.repeat(40), message: 'Mail' } }), api, shop, run({ repo: 'nina/shop', runId: 'mrun2', branch: 'dreamstream/receipts' })];
    expect(repoWorkSoFar(toStoppedTurn(turn(both)))).toBe(
      'Stopped before finishing. Work so far in nina/shop: branch dreamstream/receipts (from main), commit aaaaaaa, run mrun2: failed. ' +
        'Work so far in nina/api: branch dreamstream/mail (from main), commit ddddddd, run mrun1abc-0a1b2c on branch main: passed.'
    );
    const history = [{ role: 'user', content: 'yes' }, toRequestMessage(toStoppedTurn(turn(both)))];
    expect(repoTurn({ text: 'continue', history, linked: true })).toBe('work');
  });

  it('one repository written with other capitals is one repository', () => {
    expect(repoWorkSoFar(toStoppedTurn(turn([work({ repo: 'Octo/Shop' }), run()])))).toBe(LINE);
  });

  it('stays in the conversation when a retry of it was refused, without the words of the notice', () => {
    // What a retry that never began leaves of the turn: its cards, and a start without a response time.
    const cut = { ...toStoppedTurn(turn([work(), run()])), stopped: undefined, startedAt: 1 };
    for (const refused of [toNoticeTurn(cut, { kind: 'budget', message: 'Used up.' }), toNoticeTurn({ ...cut, content: 'The checkout is' }, { kind: 'standard-model', message: 'Not with a free model.' })]) {
      expect(isHistoryTurn(refused)).toBe(true);
      expect(toRequestMessage(refused)).toEqual({ role: 'assistant', content: LINE, connectorData: true });
      const history = [{ role: 'user', content: 'send receipts by mail' }, toRequestMessage(refused)];
      expect(repoTurn({ text: 'continue', history, linked: true })).toBe('work');
    }
  });

  it('"continue" then carries the work on', () => {
    const history = [{ role: 'user', content: 'yes' }, toRequestMessage(toStoppedTurn(turn([work({ branch: 'main', baseBranch: 'main' })])))];
    expect(repoTurn({ text: 'continue', history, linked: true })).toBe('work');
  });
});

describe('every other turn', () => {
  it('a finished one goes back as it was', () => {
    const done = turn([work(), run()], { content: 'All done.', toolEvents: [{ tool: 'repo_write', ok: true }] });
    expect(repoWorkSoFar(done)).toBe('');
    expect(toRequestMessage(done)).toEqual({ role: 'assistant', content: 'All done.', connectorData: true });
  });

  it('a finished version that shows again after a regenerate got nowhere is not cut off', () => {
    const version = { content: 'All done.', createdAt: 1, artifacts: [work()] } as never;
    for (const end of [(t: ChatTurn) => toInterruptedTurn(t, { kind: 'connection' as never, message: 'Lost.' }), (t: ChatTurn) => toFailedTurn(t, FAILURE)]) {
      const kept = end(turn([], { variants: [version] }));
      expect(kept.content).toBe('All done.');
      expect(repoWorkSoFar(kept)).toBe('');
    }
  });

  it('without a branch, a commit or a run there is nothing to tell', () => {
    const asked = toStoppedTurn(turn([{ type: 'github_action', data: { request: { kind: 'allow_repo', repo: 'octo/shop' } } }]));
    const other = toInterruptedTurn(turn([{ type: 'weather', data: {} }]), { kind: 'connection' as never, message: 'Lost.' });
    for (const t of [asked, other]) expect(isHistoryTurn(t)).toBe(false);
    // A notice is no part of the conversation, unless it stands on work that was cut off.
    for (const t of [turn([]), turn([], { startedAt: 1 }), turn([work()], { durationMs: 9 })]) {
      expect(isHistoryTurn(toNoticeTurn(t, { kind: 'budget', message: 'Used up.' })), JSON.stringify(t.artifacts)).toBe(false);
    }
  });

  it('a card with other data than its type says does not break the request', () => {
    for (const data of [null, {}, { repo: 7, branch: {}, commit: 'x' }, { repo: 'octo/shop', commit: { sha: 5 } }]) {
      expect(repoWorkSoFar(toStoppedTurn(turn([{ type: 'github_workspace', data }, { type: 'github_run', data }])))).toBe('');
    }
    expect(repoWorkSoFar(toStoppedTurn(turn([work({ branch: 'a\nb' })])))).toContain('branch a b ');
  });
});
