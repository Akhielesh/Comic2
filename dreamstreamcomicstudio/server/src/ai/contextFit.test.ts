// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './providers/types.js';
import { fitMessages, messageChars, roomFor } from './contextFit.js';
import { shortenSpotlit, spotlightToolOutput } from './tools/spotlight.js';

const FENCE = '⟦UNTRUSTED_TOOL_DATA⟧';
const say = (role: ChatMessage['role'], content: ChatMessage['content'], more: Partial<ChatMessage> = {}): ChatMessage => ({ role, content, ...more });
const call = (id: string): ChatMessage => say('assistant', '', { tool_calls: [{ id, type: 'function', function: { name: 'read_url', arguments: '{}' } }] });
const result = (id: string, chars: number): ChatMessage => say('tool', spotlightToolOutput('read_url', `start ${'x'.repeat(chars)} end`), { tool_call_id: id });

/** Twenty short turns, then the question. */
const longChat = (): ChatMessage[] => [
  say('system', 'Rules.'),
  say('user', 'First question about the reef.'),
  ...Array.from({ length: 20 }, (_, i) => say(i % 2 ? 'user' : 'assistant', `message ${i} ${'w'.repeat(900)}`)),
  say('user', 'And the newest question?')
];

describe('fitMessages', () => {
  it('changes nothing when the chat fits', () => {
    const chat = longChat();
    const fitted = fitMessages(chat, 1_000_000);
    expect(fitted).toMatchObject({ dropped: 0, shortened: 0, results: 0, fits: true });
    expect(fitted.messages).toEqual(chat);
  });

  it('old tool results go first, and the fence around them stays closed', () => {
    const chat = [say('system', 'Rules.'), say('user', 'Compare them.'), call('a'), result('a', 20_000), call('b'), result('b', 3_000)];
    const fitted = fitMessages(chat, 8_000);
    expect(fitted).toMatchObject({ dropped: 0, shortened: 0, results: 1, fits: true });
    const old = String(fitted.messages[3].content);
    expect(old.split(FENCE)).toHaveLength(3);
    expect(old).toContain('start x');
    expect(old).toContain('x end');
    expect(old).toContain('[shortened]');
    expect(fitted.messages[5]).toEqual(chat[5]);
    // Every call still has its result.
    expect(fitted.messages.map((m) => m.tool_call_id).filter(Boolean)).toEqual(['a', 'b']);
  });

  it('then the oldest messages, never the first question, the newest ones or the one being answered', () => {
    const chat = longChat();
    const fitted = fitMessages(chat, 9_000);
    const text = fitted.messages.map((m) => String(m.content));
    expect(fitted.fits).toBe(true);
    expect(messageChars(fitted.messages)).toBeLessThanOrEqual(9_200);
    expect(text[0]).toBe('Rules.');
    expect(text[1]).toBe('First question about the reef.');
    expect(text[2]).toBe(`[${fitted.dropped} earlier messages were left out here because the chat is longer than you can read. If the answer depends on them, say so and ask.]`);
    expect(text.at(-1)).toBe('And the newest question?');
    expect(text.slice(-6, -1)).toEqual(chat.slice(-6, -1).map((m) => m.content));
  });

  it('a long paste and an old picture are shortened before any message is dropped', () => {
    const chat = [
      say('system', 'Rules.'),
      say('user', `Read this: ${'p'.repeat(30_000)}`),
      say('user', [{ type: 'text', text: 'A photo' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] as ChatMessage['content']),
      say('assistant', 'Noted.'),
      say('user', 'What did it say?')
    ];
    const fitted = fitMessages(chat, 2_500);
    expect(fitted).toMatchObject({ dropped: 0, shortened: 2, fits: true });
    expect(fitted.messages[2].content).toBe('A photo\n[picture left out]');
  });

  it('says so when the question alone is over: it is never cut', () => {
    const chat = [say('system', 'Rules.'), say('user', 'q'.repeat(10_000))];
    const fitted = fitMessages(chat, 2_000);
    expect(fitted.fits).toBe(false);
    expect(fitted.messages).toEqual(chat);
  });

  it('reads the results of the text protocol the same way', () => {
    const chat = [say('system', 'Rules.'), say('user', 'Compare them.'), say('assistant', '{"tool_call":{}}'), say('user', `TOOL_RESULT (read_url):\n${spotlightToolOutput('read_url', 'x'.repeat(9_000))}`)];
    const fitted = fitMessages(chat, 5_000);
    expect(fitted).toMatchObject({ dropped: 0, results: 1, fits: true });
    expect(String(fitted.messages[3].content)).toMatch(/^TOOL_RESULT \(read_url\):/);
  });
});

it('roomFor leaves space for the answer, and something to read in a small window', () => {
  expect(roomFor(128_000, 8_000)).toBe((117_760 - 8_000) * 4);
  expect(roomFor(8_192, 8_192)).toBe(2_048 * 4);
  expect(roomFor(128_000, 8_000, 40_000)).toBe((117_760 - 8_000) * 4 - 40_000);
});

it('shortenSpotlit leaves a short text and an unwrapped one readable', () => {
  expect(shortenSpotlit('short', 100)).toBe('short');
  expect(shortenSpotlit('a'.repeat(1_000), 100)).toMatch(/^a+\n\[shortened\]\na+$/);
});
