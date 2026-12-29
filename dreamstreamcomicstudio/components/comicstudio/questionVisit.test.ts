// When a visit to a comic begins (questionVisit.ts), and what it closes: a question asked before this visit to a comic
// that is already published (shared/comic/questions.ts).
import { afterEach, describe, expect, it } from 'vitest';
import type { ComicDoc, Msg } from '../../shared/comic/doc';
import { openQuestion } from './messageQueue';
import { VISIT_AWAY_MS, leaveVisit, resetVisitsForTests, returnToVisit, visitFromOf } from './questionVisit';
import { makeSampleDoc } from './conversation/testing/fixtures';

afterEach(resetVisitsForTests);

const ask = (id: string, at: number): Msg => ({ id, role: 'assistant', text: 'One thing.', at, cards: [{ type: 'options', id: `q_${id}`, question: 'Make it longer?', choices: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] }] });
const comic = (conversation: Msg[], published = true): ComicDoc => {
  const doc = makeSampleDoc({ conversation });
  if (!published) return doc;
  // Published means every page is drawn (questions.ts comicPublished).
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, render: doc.pages[0].render })), publication: { visibility: 'unlisted', status: 'live', slug: 's', publishedRev: 1, publishedAt: 5, languages: ['en'] } } as ComicDoc;
};

describe('a visit', () => {
  it('begins with the newest message there was, and stays so while the person works', () => {
    expect(visitFromOf(comic([ask('a1', 10)]))).toBe(10);
    expect(visitFromOf(comic([ask('a1', 10), ask('a2', 20)]))).toBe(10);
    expect(visitFromOf(null)).toBeUndefined();
  });

  it('a short time away is the same visit; half an hour or more is a new one', () => {
    const doc = comic([ask('a1', 10), ask('a2', 20)]);
    visitFromOf(comic([ask('a1', 10)]));
    leaveVisit(doc.id, 1_000);
    expect(returnToVisit(doc, 1_000 + VISIT_AWAY_MS - 1)).toBe(false);
    expect(visitFromOf(doc)).toBe(10);
    // Coming back twice without leaving is nothing new.
    expect(returnToVisit(doc, 1_000 + 9 * VISIT_AWAY_MS)).toBe(false);
    leaveVisit(doc.id, 2_000);
    expect(returnToVisit(doc, 2_000 + VISIT_AWAY_MS)).toBe(true);
    expect(visitFromOf(doc)).toBe(20);
  });

  it('a published comic opened again holds no old question; one asked in this visit is live, and so is one on a comic still being made', () => {
    const before = comic([ask('a1', 10)]);
    expect(openQuestion(before)).toBe(false);
    expect(openQuestion(comic([ask('a1', 10), { id: 'u1', role: 'user', text: 'Make it longer', at: 19 }, ask('a2', 20)]))).toBe(true);
    resetVisitsForTests();
    expect(openQuestion(comic([ask('a1', 10)], false))).toBe(true);
  });
});
