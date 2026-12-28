import { describe, expect, it } from 'vitest';
import { chatAsMarkdown } from './exportChat';
import { createEmptySession, type ChatTurn } from '../../services/chatStorage';

const chat = (...turns: Partial<ChatTurn>[]) =>
  chatAsMarkdown(createEmptySession({ title: 'Tide times', turns: turns.map((t, i) => ({ id: `t${i}`, role: 'assistant', content: '', createdAt: 1, ...t })) }));

describe('a chat saved as a file', () => {
  it('keeps both sides, the files that were attached and the sources', () => {
    const md = chat(
      { role: 'user', content: 'When is low tide?', attachments: [{ id: 'a', name: 'map.png', mimeType: 'image/png', dataUrl: 'data:' }] },
      { content: 'At 07:42.', durationMs: 900, citations: [{ title: 'Harbour board', url: 'https://example.com/tides' }] }
    );
    expect(md).toContain('# Tide times');
    expect(md).toContain('## You\n\nWhen is low tide?\n\nAttached: map.png');
    expect(md).toContain('At 07:42.');
    expect(md).toContain('- [Harbour board](https://example.com/tides)');
    expect(md).not.toContain('unfinished');
  });

  it('says an answer is unfinished only when it is', () => {
    expect(chat({ content: 'At 07', stopped: true })).toContain('unfinished');
    expect(chat({ content: 'At 07', failure: { kind: 'timeout' } })).toContain('unfinished');
    // A retry that failed leaves the earlier, whole answer in place.
    expect(chat({ content: 'At 07:42.', durationMs: 900, failure: { kind: 'timeout' } })).not.toContain('unfinished');
  });

  it('leaves out a turn that never got a word', () => {
    expect(chat({ role: 'user', content: 'Hello' }, { content: '', stopped: true })).toBe('# Tide times\n\n## You\n\nHello\n');
  });
});
