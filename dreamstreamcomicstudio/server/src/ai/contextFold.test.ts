import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './providers/types.js';
import { conversationRoom, foldNotice, foldToFit, foldTurn, isRecord, readContextSummary, toolsThatFit } from './contextFold.js';
import { condense } from '../../../shared/context/cut.js';
import { messageChars } from './contextFit.js';
import { wordsOf } from '../../../shared/context/budget.js';
import { readEarlierText } from '../../../shared/context/earlier.js';
import { MAX_PINNED_CHARS, MAX_RECENT_MESSAGES, MAX_SUMMARY_CHARS } from '../../../shared/context/limits.js';
import { TRIP_FIRST, TRIP_MUST, TRIP_SECOND } from '../../../shared/context/longChats.js';

const trip: ChatMessage[] = [...TRIP_FIRST, ...TRIP_SECOND].map((m) => ({ role: m.role, content: m.text }));
const read = (messages: ChatMessage[]) => messages.map((message) => ({ message }));
const chat = (n: number, size = 20): ChatMessage[] => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Message ${i} ${'x'.repeat(size)}` }));
const picture = { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,AAAA' } };

describe('foldTurn', () => {
  it('leaves a chat that fits exactly as it was', () => {
    const messages = chat(MAX_RECENT_MESSAGES - 1);
    expect(foldTurn(read(messages), null)).toEqual({ messages, folded: 0, earlier: false });
  });

  it('keeps what the first messages said when a page sends more than are read whole', () => {
    const messages = [...trip, ...chat(MAX_RECENT_MESSAGES)];
    const out = foldTurn(read(messages), null);
    expect(out.folded).toBe(trip.length);
    expect(out.messages).toHaveLength(MAX_RECENT_MESSAGES + 1);
    expect(isRecord(out.messages[0])).toBe(true);
    expect(out.messages[0].role).toBe('user');
    for (const fact of TRIP_MUST) expect(wordsOf(out.messages[0].content)).toMatch(fact);
    expect(out.messages.slice(1)).toEqual(messages.slice(-MAX_RECENT_MESSAGES));
  });

  it('puts the page’s summary in front, and adds to it what the page did not know was too much', () => {
    const summary = readContextSummary({ text: '## Decided\n- Stay in Alfama.', turns: 12 })!;
    const fits = foldTurn(read(chat(5)), summary);
    expect(readEarlierText(wordsOf(fits.messages[0].content))).toEqual({ summary: '## Decided\n- Stay in Alfama.', turns: 12 });
    expect(fits.earlier).toBe(true);
    const more = foldTurn(read([...trip.slice(0, 4), ...chat(MAX_RECENT_MESSAGES)]), summary);
    const part = readEarlierText(wordsOf(more.messages[0].content));
    expect(part.turns).toBe(16);
    expect(part.summary).toContain('Stay in Alfama.');
    expect(part.summary).toMatch(/peanuts/);
  });

  it('keeps pinned messages word for word with their pictures, and never takes the question for one', () => {
    const out = foldTurn(
      [
        { message: { role: 'user', content: [{ type: 'text', text: 'My sketch, exactly so.' }, picture] }, pinned: true },
        { message: { role: 'assistant', content: 'Fine.' } },
        { message: { role: 'user', content: 'And now?' }, pinned: true }
      ],
      readContextSummary({ text: 'Short.' })
    );
    expect(out.messages.at(-1)).toEqual({ role: 'user', content: 'And now?' });
    const record = out.messages[0].content;
    expect(Array.isArray(record) && record[1]).toEqual(picture);
    expect(readEarlierText(wordsOf(record)).kept).toBe('Person: My sketch, exactly so.');
  });

  it('holds pinned text to its size', () => {
    const out = foldTurn(
      [...Array.from({ length: 5 }, () => ({ message: { role: 'user' as const, content: 'w '.repeat(10_000) }, pinned: true })), { message: { role: 'user', content: 'Now?' } }],
      null
    );
    expect(wordsOf(out.messages[0].content).length).toBeLessThan(MAX_PINNED_CHARS + 800);
  });
});

describe('readContextSummary', () => {
  it('reads what is well formed, holds it to its size and ignores the rest', () => {
    for (const bad of [undefined, null, 'text', [], {}, { text: 5 }, { text: '  ' }]) expect(readContextSummary(bad)).toBeNull();
    expect(readContextSummary({ text: ' a ', turns: -3, connectorData: 'yes' })).toEqual({ text: 'a' });
    expect(readContextSummary({ text: 'a', turns: 4, connectorData: true })).toEqual({ text: 'a', turns: 4, connectorData: true });
    expect(readContextSummary({ text: 'a'.repeat(100_000) })!.text.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS);
  });
});

describe('foldToFit: a small model still knows what was said', () => {
  it('changes nothing when there is room', () => {
    expect(foldToFit(trip, 1_000_000)).toEqual({ messages: trip, folded: 0 });
  });

  it('folds the oldest, keeps the newest whole, and every fact stays', () => {
    const messages = [...trip, ...chat(8, 400)];
    const out = foldToFit(messages, 12_000);
    expect(messageChars(out.messages)).toBeLessThanOrEqual(12_000);
    expect(out.messages.slice(-8)).toEqual(messages.slice(-8));
    const all = out.messages.map((m) => wordsOf(m.content)).join('\n');
    for (const fact of TRIP_MUST) expect(all).toMatch(fact);
    expect(wordsOf(out.messages[0].content)).toMatch(/Rui Teles/);
  });

  it('adds to a record that is already there and counts on', () => {
    const first = foldTurn(read([...trip.slice(0, 6), ...chat(30, 900)]), readContextSummary({ text: '## Decided\n- Paint it green.', turns: 10 }));
    const out = foldToFit(first.messages, 12_000);
    const part = readEarlierText(wordsOf(out.messages[0].content));
    expect(part.summary).toContain('Paint it green.');
    expect(part.turns).toBe(10 + out.folded);
    expect(out.messages.filter(isRecord)).toHaveLength(1);
  });

  it('keeps the last two messages whatever happens', () => {
    const out = foldToFit(chat(10, 5_000), 4_000);
    expect(out.messages.slice(-2)).toEqual(chat(10, 5_000).slice(-2));
    expect(out.messages).toHaveLength(3);
  });
});

describe('room and tools', () => {
  it('leaves the conversation something in any window', () => {
    expect(conversationRoom(4_000, 8_192, 40_000)).toBe(4_000);
    expect(conversationRoom(128_000, 8_192, 40_000)).toBeGreaterThan(300_000);
  });
  it('offers a small model fewer tools and an ordinary one all of them', () => {
    const tools = Array.from({ length: 14 }, () => 1_400);
    expect(toolsThatFit(tools, 128_000, 18_000)).toBe(14);
    expect(toolsThatFit(tools, 8_000, 18_000)).toBe(3);
    expect(toolsThatFit(tools, 4_000, 18_000)).toBe(0);
  });
});

describe('condense', () => {
  it('keeps short messages whole and shares the rest among the long ones', () => {
    const out = condense([{ role: 'user', text: 'short' }, { role: 'assistant', text: 'a'.repeat(9_000) }, { role: 'assistant', text: 'b'.repeat(9_000) }], 5_000);
    expect(out[0].text).toBe('short');
    expect(out.reduce((n, m) => n + m.text.length, 0)).toBeLessThanOrEqual(5_000);
    expect(out[1].text.length).toBeGreaterThan(2_000);
    expect(condense([{ role: 'user', text: 'as it is' }], 100)).toEqual([{ role: 'user', text: 'as it is' }]);
  });
});

it('a page without summaries is told once, not with every answer', () => {
  expect(foldNotice(0)).toBeNull();
  expect(foldNotice(2)?.message).toMatch(/first messages/);
  expect(foldNotice(4)).toBeNull();
});
