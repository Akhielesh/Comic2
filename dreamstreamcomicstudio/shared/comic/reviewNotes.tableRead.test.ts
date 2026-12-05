// Table read (fn-readaloud): the owner's flags become one focused message for the Director, in reading order, each line
// with its page, panel and speaker, quoted in the words they heard (a translated edition's, named); flags whose line is
// gone drop out; a long sitting goes in messages of at most 20 lines, and the message says which flags it carries.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page } from './doc';
import { liveTableReadFlags, TABLE_READ_MESSAGE_LINES, tableReadMessage, type TableReadFlag } from './reviewNotes';

const page = (id: string, n: number, lines: Page['panels'][number]['lines'][]): Page => ({
  id,
  n,
  summary: `Page ${n}`,
  layout: 'Row 1: two panels.',
  panels: lines.map((l, i) => ({ id: `${id}_p${i + 1}`, n: i + 1, size: 'medium', shot: 'wide', action: 'A frog leaps', castIds: [], lines: l })),
  render: { status: 'none', history: [] },
  balloons: []
});

const docOf = (): ComicDoc => {
  const d = createEmptyDoc('d1', 'Pond Days', 0);
  d.cast = [{ id: 'c_maya', name: 'Maya', tier: 'lead', look: { summary: 'Girl with a red cap' }, refs: [], sheet: { status: 'none', history: [] } }] as ComicDoc['cast'];
  d.pages = [
    page('pg_1', 1, [
      [{ id: 'l1', kind: 'speech', speakerId: 'c_maya', text: 'Wait   for me!' }],
      [
        { id: 'l2', kind: 'caption', text: 'Meanwhile' },
        { id: 'l3', kind: 'sfx', text: 'SPLASH' }
      ]
    ]),
    page('pg_2', 2, [[{ id: 'l4', kind: 'thought', speakerId: 'c_frog', text: 'Too slow' }]])
  ];
  return d;
};
const flag = (lineId: string, pageId = 'pg_old', at = 1): TableReadFlag => ({ lineId, pageId, at });

describe('Table read flags', () => {
  it('keeps the flags whose line is still there, in reading order, once each, on the line’s page now', () => {
    const live = liveTableReadFlags(docOf(), [flag('l4'), flag('gone'), flag('l1'), flag('l1', 'pg_1', 9)]);
    expect(live.map((f) => f.lineId)).toEqual(['l1', 'l4']);
    expect(live.map((f) => f.pageId)).toEqual(['pg_1', 'pg_2']);
  });

  it('makes one message: page, panel and who, the words quoted', () => {
    const { text, sent } = tableReadMessage(docOf(), [flag('l3'), flag('l1'), flag('l2'), flag('l4')]);
    expect(sent.map((f) => f.lineId)).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(text.split('\n')).toEqual([
      'Table read notes: these lines did not sound right read aloud. Please look at them and suggest better wording:',
      '- Page 1, panel 1, Maya: “Wait for me!”',
      '- Page 1, panel 2, caption: “Meanwhile”',
      '- Page 1, panel 2, sound effect: “SPLASH”',
      // A speaker not in the cast is "a line" (never an id).
      '- Page 2, panel 1, a line: “Too slow”'
    ]);
  });

  it('one line reads as one; nothing left means no message', () => {
    expect(tableReadMessage(docOf(), [flag('l1')]).text).toMatch(/^Table read notes: this line did not sound right read aloud\. Please look at it/);
    expect(tableReadMessage(docOf(), [])).toEqual({ text: '', sent: [] });
    expect(tableReadMessage(docOf(), [flag('gone')])).toEqual({ text: '', sent: [] });
  });

  it('a long sitting goes 20 lines at a time: the message carries the first 20 in reading order, the rest wait', () => {
    const d = docOf();
    const many = Array.from({ length: TABLE_READ_MESSAGE_LINES + 3 }, (_, i) => ({ id: `m${i}`, kind: 'speech' as const, speakerId: 'c_maya', text: 'x'.repeat(i === 0 ? 400 : 3) }));
    d.pages = [page('pg_1', 1, [many])];
    const { text, sent } = tableReadMessage(d, [...many].reverse().map((l) => flag(l.id)));
    const lines = text.split('\n');
    expect(lines).toHaveLength(1 + TABLE_READ_MESSAGE_LINES);
    expect(text).not.toMatch(/more\)/);
    expect(sent.map((f) => f.lineId)).toEqual(many.slice(0, TABLE_READ_MESSAGE_LINES).map((l) => l.id));
    expect(lines[1].length).toBeLessThan(220);
    expect(lines[1]).toMatch(/…”$/);
    // The next message carries the rest.
    const rest = tableReadMessage(d, many.slice(TABLE_READ_MESSAGE_LINES).map((l) => flag(l.id)));
    expect(rest.sent).toHaveLength(3);
  });

  it('quotes the words heard in a translated edition, and names it', () => {
    const d = docOf();
    d.i18n = {
      editions: {
        es: {
          lang: 'es',
          lines: { l1: { text: '¡Espérame!', status: 'reviewed', sourceHash: 'h', at: 0 } },
          balloons: {},
          register: 'everyday'
        }
      },
      glossary: []
    };
    const es = (id: string): TableReadFlag => ({ ...flag(id), lang: 'es' });
    expect(tableReadMessage(d, [es('l1')]).text.split('\n')).toEqual([
      'Table read notes: this line did not sound right read aloud in the Spanish edition. Please look at it and suggest better wording:',
      '- Page 1, panel 1, Maya: “¡Espérame!”'
    ]);
    // A mix: each line names where it was heard.
    expect(tableReadMessage(d, [es('l1'), flag('l2')]).text.split('\n').slice(1)).toEqual([
      '- Page 1, panel 1, Maya (Spanish edition): “¡Espérame!”',
      '- Page 1, panel 2, caption (original): “Meanwhile”'
    ]);
    // An edition that is gone since: the comic's own words, nothing named.
    expect(tableReadMessage(d, [{ ...flag('l1'), lang: 'fr' }]).text).toContain('Maya: “Wait for me!”');
    expect(tableReadMessage(d, [{ ...flag('l1'), lang: 'fr' }]).text).not.toContain('edition');
  });
});
