// A run's start and end are each said once to a screen reader; opening a comic, each page and each step of a plan say
// nothing (RunAnnouncer.tsx).

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { Card, ComicDoc, WorkPlan } from '../../../shared/comic/doc';
import { makeSampleDoc } from './testing/fixtures';
import { RunAnnouncer } from './RunAnnouncer';

const T0 = 1000;
const withPages = (states: ('drawn' | 'drawing' | 'failed')[], over: Partial<ComicDoc> = {}, id = 'run_1'): ComicDoc => {
  const base = makeSampleDoc();
  const pages = states.map((s, i) => ({
    ...base.pages[0],
    id: `pg_${i + 1}`,
    n: i + 1,
    render: (s === 'drawn'
      ? { status: 'ready', history: [], updatedAt: T0, asset: { bucket: 'comic', path: `p${i}.png`, w: 8, h: 10, at: T0 + 1 } }
      : { status: s === 'drawing' ? 'rendering' : 'failed', history: [], updatedAt: T0 }) as never
  }));
  const card: Card = { type: 'renders', id, label: 'Drawing pages', since: T0, targets: pages.map((p) => ({ kind: 'page' as const, id: p.id })) };
  return { ...base, pages, conversation: [{ id: 'a1', role: 'assistant', text: 'Drawing your pages.', at: T0, cards: [card] }], ...over };
};
const idle = (): ComicDoc => withPages(['drawn'], { conversation: [] });
const said = (c: HTMLElement) => c.querySelector('[data-run-news]')?.textContent;

describe('RunAnnouncer', () => {
  it('says the start and the end, and nothing for each page', () => {
    const { container, rerender } = render(<RunAnnouncer doc={idle()} />);
    expect(container.querySelector('[aria-live="polite"]')).not.toBeNull(); // there before the words are
    expect(said(container)).toBe('');
    rerender(<RunAnnouncer doc={withPages(['drawing', 'drawing', 'drawing'])} />);
    expect(said(container)).toBe('Drawing 3 pages.');
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawing', 'drawing'])} />);
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn', 'drawing'])} />);
    expect(said(container)).toBe('Drawing 3 pages.');
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn', 'drawn'])} />);
    expect(said(container)).toBe('All 3 pages are drawn.');
  });

  it('page 1 was there: the start says what was started, the end speaks of the whole book', () => {
    const rest = (states: ('drawn' | 'drawing' | 'failed')[]): ComicDoc => {
      const doc = withPages(['drawn', ...states]);
      doc.pages[0].render = { ...doc.pages[0].render, asset: { ...doc.pages[0].render.asset!, at: 1 } };
      (doc.conversation[0].cards![0] as Extract<Card, { type: 'renders' }>).targets.shift();
      return doc;
    };
    const { container, rerender } = render(<RunAnnouncer doc={idle()} />);
    rerender(<RunAnnouncer doc={rest(['drawing', 'drawing'])} />);
    expect(said(container)).toBe('Drawing 2 pages.');
    rerender(<RunAnnouncer doc={rest(['drawn', 'drawn'])} />);
    expect(said(container)).toBe('All 3 pages are drawn.');
  });

  it('a page that did not draw is said in the end words', () => {
    const { container, rerender } = render(<RunAnnouncer doc={withPages(['drawn', 'drawing'])} />);
    rerender(<RunAnnouncer doc={withPages(['drawn', 'failed'])} />);
    expect(said(container)).toBe('Drawing has stopped. 1 of 2 pages is drawn. The chat says what happened.');
  });

  it('opening a comic in the middle of a run says nothing; another comic neither', () => {
    const { container, rerender } = render(<RunAnnouncer doc={withPages(['drawn', 'drawing'])} />);
    expect(said(container)).toBe('');
    rerender(<RunAnnouncer doc={{ ...idle(), id: 'other' }} />);
    expect(said(container)).toBe('');
    rerender(<RunAnnouncer doc={null} />);
    expect(said(container)).toBe('');
  });

  it('an approved book is one run: said at its start and its end, not at each step', () => {
    const plan = (status: WorkPlan['status']): Partial<ComicDoc> => ({
      workPlan: { id: 'wp', kind: 'book', createdAt: 1, status, steps: [{ id: 's1', kind: 'pages', label: 'I draw the pages', usd: 1, status: 'running' }] }
    });
    const { container, rerender } = render(<RunAnnouncer doc={withPages(['drawn'], { conversation: [], ...plan('proposed') })} />);
    rerender(<RunAnnouncer doc={withPages(['drawing', 'drawing'], plan('running'))} />);
    expect(said(container)).toBe('I started on what you approved.');
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn'], plan('running'))} />);
    rerender(<RunAnnouncer doc={withPages(['drawing', 'drawn'], plan('running'), 'run_2')} />);
    expect(said(container)).toBe('I started on what you approved.');
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn'], plan('paused'), 'run_2')} />);
    expect(said(container)).toBe('Drawing has stopped for now. The chat says why.');
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn'], plan('running'), 'run_2')} />);
    rerender(<RunAnnouncer doc={withPages(['drawn', 'drawn'], plan('done'), 'run_2')} />);
    expect(said(container)).toBe('Everything you approved is done.');
  });
});
