// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './providers/types.js';
import { SHORTEN_ABOVE_CHARS, SHORTEN_TO_CHARS, createTurnLog, shortenCommit, shortenResult } from './longTurn.js';

const fence = (name: string, text: string) => `<<${name}>>${text}<<end>>`;
const sizeOf = (messages: ChatMessage[]) =>
  messages.reduce((n, m) => n + String(m.content || '').length + (m.tool_calls || []).reduce((sum, c) => sum + c.function.arguments.length, 0), 0);

describe('shortenResult', () => {
  it('leaves a short result as it is', () => {
    expect(shortenResult('repo_read', 'ok')).toBe('ok');
  });

  it('keeps the head and the names of the files, and says what is missing and how to get it back', () => {
    const text = `2 files of octo/shop at main.\n\n=== src/a.ts (90 lines)\n${'1| x\n'.repeat(900)}\n=== src/b.ts (90 lines)\n${'1| y\n'.repeat(900)}`;
    const short = shortenResult('repo_read', text);
    expect(short.length).toBeLessThan(1_500);
    expect(short).toMatch(/^2 files of octo\/shop at main\./);
    expect(short).toContain('=== src/b.ts (90 lines)');
    expect(short).toMatch(/[\d,]+ characters of this earlier result were left out.*Call repo_read again/);
  });
});

describe('shortenCommit', () => {
  it('drops the text of the files, and leaves nothing that could be committed in its place', () => {
    const short = shortenCommit({
      repo: 'octo/shop',
      message: 'Round once',
      files: [{ path: 'a.ts', content: 'x'.repeat(500) }, { path: 'b.ts', edits: [{ find: 'a', replace: 'b' }] }, { path: 'c.ts', delete: true }, 'broken']
    });
    expect(short).toEqual({
      repo: 'octo/shop',
      message: 'Round once',
      files: [{ path: 'a.ts', sentCharacters: 500 }, { path: 'b.ts', sentEdits: 1 }, { path: 'c.ts', delete: true }, { path: undefined }]
    });
  });
});

describe('createTurnLog', () => {
  const round = (messages: ChatMessage[], log: ReturnType<typeof createTurnLog>, n: number, chars: number) => {
    const args = JSON.stringify({ repo: 'o/r', message: 'm', files: [{ path: 'a.ts', content: 'c'.repeat(chars) }] });
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `w${n}`, type: 'function', function: { name: 'repo_write', arguments: args } }] });
    log.calls(n, args.length, (message) => ({
      ...message,
      tool_calls: message.tool_calls?.map((c) => ({ ...c, function: { ...c.function, arguments: JSON.stringify(shortenCommit(JSON.parse(c.function.arguments))) } }))
    }));
    const text = `round ${n}\n${'r'.repeat(chars)}`;
    messages.push({ role: 'tool', tool_call_id: `w${n}`, content: fence('repo_read', text) });
    log.result(n, 'repo_read', text);
  };

  it('does nothing while there is room', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: 'go' }];
    const log = createTurnLog(messages, fence);
    round(messages, log, 1, 20_000);
    const before = [...messages];
    expect(log.makeRoom()).toBe(0);
    expect(messages).toEqual(before);
  });

  it('shortens the oldest first and the latest round never; the fence and the call ids stay', () => {
    const first: ChatMessage = { role: 'user', content: 'go' };
    const messages: ChatMessage[] = [first];
    const log = createTurnLog(messages, fence);
    for (let n = 1; n <= 5; n++) round(messages, log, n, 15_000);
    const latest = messages.slice(-2);
    expect(sizeOf(messages)).toBeGreaterThan(SHORTEN_ABOVE_CHARS);
    expect(log.makeRoom()).toBeGreaterThan(0);
    expect(sizeOf(messages)).toBeLessThan(SHORTEN_TO_CHARS + 5_000);
    expect(messages.slice(-2)).toEqual(latest);
    expect(messages[0]).toBe(first);
    expect(messages[2].content).toMatch(/^<<repo_read>>round 1\n[\s\S]*left out[\s\S]*<<end>>$/);
    expect(messages[2].tool_call_id).toBe('w1');
    expect(JSON.parse(messages[1].tool_calls![0].function.arguments).files).toEqual([{ path: 'a.ts', sentCharacters: 15_000 }]);
    // What was shortened stays shortened, and is not counted at its old size.
    expect(log.makeRoom()).toBe(0);
  });

  it('a single huge round is kept whole: the next step needs it', () => {
    const messages: ChatMessage[] = [];
    const log = createTurnLog(messages, fence);
    round(messages, log, 1, SHORTEN_ABOVE_CHARS);
    expect(log.makeRoom()).toBe(0);
  });
});
