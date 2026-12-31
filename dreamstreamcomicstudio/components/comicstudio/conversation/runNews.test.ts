// The words around a drawing run (runNews.ts): the live line's count, what is read out at its start and end, and the
// arrow's words.

import { describe, expect, it } from 'vitest';
import type { Card, ComicDoc, Msg, RenderState } from '../../../shared/comic/doc';
import { makeSampleDoc } from './testing/fixtures';
import { drawingRunOf, latestRunOf, newsWords, runEnded, runLine, runOfMessage, runStarted } from './runNews';

const T0 = 1000;
type State = 'drawn' | 'drawing' | 'queued' | 'failed' | 'kept';
const render = (s: State, path: string): RenderState =>
  s === 'drawn' || s === 'kept'
    ? { status: 'ready', history: [], updatedAt: T0, asset: { bucket: 'comic', path, w: 800, h: 1000, at: s === 'kept' ? 1 : T0 + 5 } as never }
    : { status: s === 'drawing' ? 'rendering' : s, history: [], updatedAt: T0, ...(s === 'failed' ? { error: 'It took too long.' } : {}) } as RenderState;

/** A comic with one page per state, and a run over them. */
const runDoc = (states: State[], over: { cover?: State; id?: string } = {}): ComicDoc => {
  const base = makeSampleDoc();
  const pages = states.map((s, i) => ({ ...base.pages[0], id: `pg_${i + 1}`, n: i + 1, render: render(s, `p${i + 1}.png`) }));
  const card: Card = {
    type: 'renders',
    id: over.id ?? 'run_1',
    label: 'Drawing pages',
    since: T0,
    targets: [...pages.map((p) => ({ kind: 'page' as const, id: p.id })), ...(over.cover ? [{ kind: 'cover' as const }] : [])]
  };
  const conversation: Msg[] = [
    { id: 'u1', role: 'user', text: 'A kite that wants to be a cloud.', at: 1 },
    { id: 'a1', role: 'assistant', text: 'Drawing your pages.', at: T0, cards: [card] }
  ];
  return { ...base, pages, cover: over.cover ? { ...base.cover, render: render(over.cover, 'cover.png') } : base.cover, conversation };
};
const last = (d: ComicDoc): Msg => d.conversation[d.conversation.length - 1];

describe('the live line of a run', () => {
  it('counts the pages that are drawn: "Drawing 4 pages", then "1 of 4 pages drawn"', () => {
    expect(runLine(drawingRunOf(runDoc(['drawing', 'queued', 'queued', 'queued'])))).toBe('Drawing 4 pages');
    expect(runLine(drawingRunOf(runDoc(['drawn', 'drawing', 'queued', 'queued'])))).toBe('1 of 4 pages drawn');
  });

  it('a page that failed is not counted as drawn, and the run goes on while another draws', () => {
    expect(runLine(drawingRunOf(runDoc(['drawn', 'failed', 'drawing'])))).toBe('1 of 3 pages drawn');
  });

  it('a cover drawn with the pages goes along uncounted; the run is busy until it is done too', () => {
    const run = drawingRunOf(runDoc(['drawn', 'drawn'], { cover: 'drawing' }));
    expect(runLine(run)).toBe('2 of 2 pages drawn');
    expect(run?.busy).toBe(true);
    expect(drawingRunOf(runDoc(['drawn', 'drawn'], { cover: 'drawn' }))).toBeNull();
  });

  it('one page has no count: its own line says it ("Drawing page 3…")', () => {
    expect(runLine(drawingRunOf(runDoc(['drawing'])))).toBeNull();
  });

  it('characters are characters; a run of several kinds is pictures', () => {
    const d = makeSampleDoc();
    d.cast = d.cast.map((c) => ({ ...c, sheet: render('drawing', 'c.png') }));
    const sheets = d.cast.map((c) => ({ kind: 'sheet' as const, id: c.id }));
    d.conversation = [{ id: 'a1', role: 'assistant', text: 'Drawing.', at: T0, cards: [{ type: 'renders', id: 'r', label: 'x', since: T0, targets: sheets }] }];
    expect(runLine(drawingRunOf(d))).toBe(`Drawing ${d.cast.length} characters`);
    d.pages[0] = { ...d.pages[0], render: render('queued', 'p.png') };
    d.conversation[0].cards = [{ type: 'renders', id: 'r', label: 'x', since: T0, targets: [...sheets, { kind: 'page', id: d.pages[0].id }] }];
    expect(runLine(drawingRunOf(d))).toBe(`Drawing ${d.cast.length + 1} pictures`);
  });

  it('people go on talking while it draws: the run is found further up', () => {
    const d = runDoc(['drawn', 'drawing', 'queued']);
    d.conversation.push({ id: 'u2', role: 'user', text: 'Is the kite red?', at: T0 + 9 }, { id: 'a2', role: 'assistant', text: 'Yes, it is.', at: T0 + 10 });
    expect(runLine(drawingRunOf(d))).toBe('1 of 3 pages drawn');
  });

  it('a card whose pages are gone, a chat with no run, and no comic say nothing', () => {
    const d = runDoc(['drawing', 'drawing']);
    d.pages = [];
    expect(drawingRunOf(d)).toBeNull();
    expect(drawingRunOf(makeSampleDoc({ conversation: [] }))).toBeNull();
    expect(drawingRunOf(null)).toBeNull();
    expect(runOfMessage(null, { cards: [] })).toBeNull();
  });
});

describe('said once at the start and once at the end', () => {
  it('several pages, all or some of them', () => {
    const at = (s: State[]) => latestRunOf(runDoc(s))!;
    expect(runStarted(at(['queued', 'queued', 'queued']))).toBe('Drawing 3 pages.');
    expect(runEnded(at(['drawn', 'drawn', 'drawn']))).toBe('All 3 pages are drawn.');
    expect(runEnded(at(['drawn', 'drawn', 'failed']))).toBe('Drawing has stopped. 2 of 3 pages are drawn. The chat says what happened.');
    expect(runEnded(at(['drawn', 'failed', 'failed']))).toBe('Drawing has stopped. 1 of 3 pages is drawn. The chat says what happened.');
  });
  it('one page is named', () => {
    expect(runStarted(latestRunOf(runDoc(['drawing']))!)).toBe('Drawing page 1.');
    expect(runEnded(latestRunOf(runDoc(['drawn']))!)).toBe('Page 1 is drawn.');
    expect(runEnded(latestRunOf(runDoc(['failed']))!)).toBe('Drawing has stopped. The chat says what happened.');
  });
});

describe('the arrow says what arrived', () => {
  it('pages, one page, what was drawn before a stop, and nothing drawn', () => {
    const words = (s: State[]) => { const d = runDoc(s); return newsWords(d, last(d)); };
    expect(words(['drawn', 'drawn'])).toBe('Your pages are ready');
    expect(words(['drawn'])).toBe('Your page is ready');
    expect(words(['drawn', 'drawn', 'failed'])).toBe('Your pages are ready');
    expect(words(['failed', 'failed'])).toBe('See what happened');
    // A stopped redraw put the earlier picture back: nothing new is ready.
    expect(words(['kept'])).toBe('See what happened');
  });
  it('a reply is a new answer', () => {
    expect(newsWords(makeSampleDoc(), { cards: [] })).toBe('New answer');
    expect(newsWords(makeSampleDoc(), {})).toBe('New answer');
  });
});
