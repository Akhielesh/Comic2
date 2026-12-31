// The words around a drawing run (runNews.ts): the live line's count, what is read out at its start and end, and the
// arrow's words.

import { describe, expect, it } from 'vitest';
import type { Card, ComicDoc, Msg, RenderState } from '../../../shared/comic/doc';
import { stageFacts } from '../../../shared/comic/stage';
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

describe('a run that finishes the book counts the whole book', () => {
  /** A book of `states`, where the run draws the pages from `from` on ("was": a page with a picture from before it). */
  const book = (states: State[], from: number, over: { cover?: State } = {}): ComicDoc => {
    const d = runDoc(states, over);
    const card = d.conversation[1].cards![0] as Extract<Card, { type: 'renders' }>;
    card.targets = [...d.pages.slice(from - 1).map((p) => ({ kind: 'page' as const, id: p.id })), ...(over.cover ? [{ kind: 'cover' as const }] : [])];
    return d;
  };
  const line = (d: ComicDoc) => runLine(drawingRunOf(d));
  const end = (d: ComicDoc) => runEnded(latestRunOf(d)!);
  const old = (at: number) => ({ bucket: 'comic', path: 'before.png', source: 'generated', at }) as never;

  it('page 1 is there already: the count goes on from it, and the start says what was started', () => {
    const d = book(['kept', 'drawing', 'queued', 'queued'], 2);
    expect(line(d)).toBe('1 of 4 pages drawn');
    expect(runStarted(drawingRunOf(d)!)).toBe('Drawing 3 pages.');
    expect(line(book(['kept', 'drawn', 'drawn', 'drawing'], 2))).toBe('3 of 4 pages drawn');
    expect(end(book(['kept', 'drawn', 'drawn', 'drawn'], 2))).toBe('All 4 pages are drawn.');
  });

  it('the same after a reload: it reads the comic alone', () => {
    const d = book(['kept', 'drawn', 'drawing', 'queued'], 2);
    expect(line(JSON.parse(JSON.stringify(d)) as ComicDoc)).toBe(line(d));
    expect(line(d)).toBe('2 of 4 pages drawn');
  });

  it('a page that fails, and a Stop: how many pages there are, and that the chat says the rest', () => {
    expect(line(book(['kept', 'drawn', 'failed', 'drawing'], 2))).toBe('2 of 4 pages drawn');
    expect(end(book(['kept', 'drawn', 'drawn', 'failed'], 2))).toBe('Drawing has stopped. 3 of 4 pages are drawn. The chat says what happened.');
    const stopped = book(['kept', 'drawn', 'drawn', 'drawing', 'queued'], 2);
    for (const p of stopped.pages.slice(3)) p.render = { status: 'pending', history: [] } as never;
    expect(end(stopped)).toBe('Drawing has stopped. 3 of 5 pages are drawn. The chat says what happened.');
    // The rest is drawn after the Stop: the number carries on.
    const rest = book(['kept', 'kept', 'kept', 'drawing', 'queued'], 4);
    expect(line(rest)).toBe('3 of 5 pages drawn');
  });

  it('a redraw counts its own pages; so does one that also has a new page, once every page has a picture', () => {
    const d = book(['kept', 'drawing', 'queued', 'queued'], 2);
    for (const p of d.pages.slice(1)) p.render = { ...p.render, asset: old(2) };
    expect(line(d)).toBe('Drawing 3 pages');
    expect(runStarted(drawingRunOf(d)!)).toBe('Drawing 3 pages.');
    d.pages[1].render = { ...render('drawn', 'new.png'), history: [old(2)] };
    expect(line(d)).toBe('1 of 3 pages drawn');
    // "Draw the rest" of a book where one page changed: it has a picture already, the other two have none.
    const mixed = book(['kept', 'drawing', 'queued', 'queued'], 2);
    mixed.pages[1].render = { ...mixed.pages[1].render, asset: old(2) };
    expect(line(mixed)).toBe('2 of 4 pages drawn');
    // The strip and the board count the same way.
    expect(stageFacts(mixed).drawn).toBe(2);
    // Its Stop puts the old picture back: that page still has one.
    mixed.pages[1].render = { ...render('kept', 'before.png') };
    mixed.pages[2].render = render('drawn', 'p3.png');
    mixed.pages[3].render = { status: 'pending', history: [] } as never;
    expect(end(mixed)).toBe('Drawing has stopped. 3 of 4 pages are drawn. The chat says what happened.');
    // Only the new take of the changed page is missing: every page has a picture, and the run did not finish.
    mixed.pages[3].render = render('drawn', 'p4.png');
    expect(end(mixed)).toBe('Drawing has stopped. 2 of 3 pages are drawn. The chat says what happened.');
  });

  it('a run over every page: one that had a picture counts from the start, as on the strip', () => {
    const d = book(['drawing', 'queued', 'queued', 'queued'], 1);
    expect(line(d)).toBe('Drawing 4 pages');
    d.pages[0].render = { ...d.pages[0].render, asset: old(2) };
    expect(line(d)).toBe('1 of 4 pages drawn');
    expect(stageFacts(d).drawn).toBe(1);
    expect(runStarted(drawingRunOf(d)!)).toBe('Drawing 4 pages.');
    d.pages[1].render = render('drawn', 'p2.png');
    expect(line(d)).toBe('2 of 4 pages drawn');
    for (const p of d.pages) p.render = { ...render('drawn', 'new.png'), history: [old(2)] };
    expect(end(d)).toBe('All 4 pages are drawn.');
  });

  it('a redraw of the whole of an old comic, whose pictures were saved without a time, counts from the start', () => {
    const d = book(['drawing', 'queued', 'queued'], 1);
    for (const p of d.pages) p.render = { ...p.render, asset: old(undefined as unknown as number) };
    expect(line(d)).toBe('Drawing 3 pages');
  });

  it('other pages are still to be drawn, or held back: the run counts its own', () => {
    const d = book(['failed', 'drawn', 'drawing', 'queued'], 2);
    expect(line(d)).toBe('1 of 3 pages drawn');
    const held = book(['kept', 'drawn', 'drawing', 'queued'], 2);
    held.pages[0].render.asset = { ...held.pages[0].render.asset!, safety: { assessed: 'X', at: 1 } } as never;
    expect(line(held)).toBe('1 of 3 pages drawn');
  });

  it('with a cover the pages are counted; a cover alone and one page have no count', () => {
    expect(line(book(['kept', 'drawn', 'drawing'], 2, { cover: 'queued' }))).toBe('2 of 3 pages drawn');
    const cover = book(['kept', 'kept'], 3, { cover: 'drawing' });
    expect(line(cover)).toBeNull();
    expect(runStarted(drawingRunOf(cover)!)).toBe('Drawing the cover.');
    cover.cover.render = render('drawn', 'c.png');
    expect(end(cover)).toBe('The cover is drawn.');
    const one = book(['kept', 'kept', 'drawing'], 3);
    expect(line(one)).toBeNull();
    expect(runStarted(drawingRunOf(one)!)).toBe('Drawing page 3.');
  });

  it('in a second language the pages are the same pictures, counted once', () => {
    const d = book(['kept', 'drawn', 'drawing', 'queued'], 2);
    d.format = { ...d.format, language: 'es' };
    d.i18n = { ...(d.i18n ?? {}), languages: [{ code: 'fr' }], strings: {} } as never;
    expect(line(d)).toBe('2 of 4 pages drawn');
  });

  it('the arrow speaks of what this run drew, not of the pages that were there', () => {
    const none = book(['kept', 'failed', 'failed'], 2);
    expect(newsWords(none, last(none))).toBe('See what happened');
    const one = book(['kept', 'drawn', 'failed'], 2);
    expect(newsWords(one, last(one))).toBe('Your page is ready');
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
