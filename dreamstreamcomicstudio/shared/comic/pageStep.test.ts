import { describe, expect, it } from 'vitest';
import { createEmptyDoc, normalizeDoc, type ComicDoc, type QcReport } from './doc';
import { noteClause, pageReason } from './pageStep';

const withQc = (qc: Partial<QcReport>): ComicDoc => {
  const doc = createEmptyDoc('lighthouse', 'Lighthouse');
  doc.cast = [{ id: 'c1', name: 'Mira' } as ComicDoc['cast'][number]];
  doc.pages = [
    {
      id: 'p1',
      n: 1,
      panels: [{ id: 'a', n: 1, lines: [] }, { id: 'b', n: 2, lines: [] }],
      render: { status: 'ready', asset: { path: 'u/p1.webp', at: 10, safety: { verdict: 'pass' } }, qc: { score: 0.5, issues: [], checkedAt: 11, ...qc } }
    } as unknown as ComicDoc['pages'][number]
  ];
  return normalizeDoc(doc);
};
const reasonOf = (qc: Partial<QcReport>) => {
  const doc = withQc(qc);
  return pageReason(doc, doc.pages[0]);
};
const finding = (id: string, note: string, more: object = {}) => ({ id, panel: 2, kind: 'identity', severity: 'minor', note, ...more }) as unknown as NonNullable<QcReport['findings']>[number];

describe('pageReason: what one drawn page asks for', () => {
  it('says the most serious note as part of a sentence, with its panel', () => {
    expect(reasonOf({ findings: [finding('f1', 'The sky is darker than planned.'), finding('f2', 'The boat has nobody steering it.', { severity: 'major' })] })).toMatchObject({
      text: 'the boat has nobody steering it',
      panel: 2,
      noteId: 'f2',
      major: true
    });
  });
  it('a note set aside is not a reason, and a page with no note has none', () => {
    expect(reasonOf({ findings: [finding('f1', 'The map is missing.', { dismissed: true })] })).toBeNull();
    expect(reasonOf({})).toBeNull();
  });
  it('a name keeps its capital; an ordinary first word does not', () => {
    expect(noteClause('Mira’s coat is blue here. It should be red.', ['Mira'])).toBe('Mira’s coat is blue here');
    expect(noteClause('Panel 3 · The map is missing.', ['The Lighthouse'])).toBe('the map is missing');
    expect(noteClause('I see two boats.')).toBe('I see two boats');
  });
});
