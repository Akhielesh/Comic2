import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './providers/types.js';
import { earlierText } from '../../../shared/context/earlier.js';
import { correctionOf } from '../../../shared/context/budget.js';
import { createContextProbe, partsOf, SUPPORTING_CONTEXT } from './contextProbe.js';

const messages: ChatMessage[] = [
  { role: 'system', content: 'Answer well. '.repeat(100) },
  { role: 'user', content: `${SUPPORTING_CONTEXT}\nLikes tea.` },
  { role: 'user', content: earlierText({ summary: '- The wall is 3 m long.', turns: 12 }) },
  { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }
];
const probe = (extra: Partial<Parameters<typeof createContextProbe>[0]> = {}) =>
  createContextProbe({ sizeOf: (id) => (id === 'vendor/one' ? 32_000 : undefined), answerTokens: 4_000, ...extra });

describe('the measure of a turn', () => {
  it('tells instructions, tools, memory, the summary, the messages and pictures apart', () => {
    const parts = partsOf(messages, 4_000);
    expect(parts.tools).toBe(1_000);
    expect(parts.files).toBeGreaterThan(500);
    for (const id of ['instructions', 'memory', 'summary', 'messages'] as const) expect(parts[id]).toBeGreaterThan(0);
    expect(parts.instructions).toBeGreaterThan(parts.messages);
  });

  it('keeps the first call only: later ones also carry what the tools answered', () => {
    const p = probe();
    p.measure(messages, 0, { usage: { promptTokens: 900 } as never });
    p.measure([...messages, { role: 'user', content: 'x'.repeat(40_000) }], 0, { usage: { promptTokens: 12_000 } as never });
    const receipt = p.receipt('vendor/one')!;
    expect(receipt).toMatchObject({ model: 'vendor/one', size: 32_000, answerTokens: 4_000, reportedTokens: 900 });
    expect(receipt).not.toHaveProperty('folded');
    expect(correctionOf(receipt.parts, receipt.reportedTokens)).toBeGreaterThan(0);
  });

  it('says nothing it does not know: no count, no size, and no count at all when pages were searched into the call', () => {
    const p = probe({ folded: 3 });
    p.measure(messages, 0, undefined);
    expect(p.receipt('vendor/other')).toEqual({ model: 'vendor/other', parts: partsOf(messages, 0), answerTokens: 4_000, folded: 3 });
    const searched = probe({ webSearch: true });
    searched.measure(messages, 0, { usage: { promptTokens: 9_000 } as never });
    expect(searched.receipt('vendor/one')).not.toHaveProperty('reportedTokens');
    expect(probe().receipt('vendor/one')).toBeUndefined();
  });
});
