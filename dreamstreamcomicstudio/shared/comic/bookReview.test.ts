// The book's review in the chat: the stored checks, the pages that changed since they were drawn and an out-of-date
// cover, each with one button. Synthetic comics only.
import { describe, expect, it } from 'vitest';
import { makeQaDoc } from '../../components/comicstudio/testing/qaFixtures';
import { bookReview, cardLines, changedWords, inBookOrder, linesAbout, linesOnCard, nothingNoted, reviewablePages, type ReviewLine } from './bookReview';
import { coverSpecHash, normalizeDoc, pageSpecHash, type ComicDoc, type Page } from './doc';
import { partsOf } from './parts';
import { normalizeReviewCard, REVIEW_CARD_LIMITS } from './review/card';

const NO_DEVICE = { device: false } as const;
const AT = 1_700_000_000_000;

type Finding = { id: string; panel: number; severity: 'minor' | 'major'; note: string; dismissed?: boolean };
const measured = (panels: number) => ({
  boxesFrom: 'vision' as const,
  panelBoxes: Array.from({ length: panels }, (_, i) => ({ x: 0, y: i / panels, w: 1, h: 1 / panels })),
  beats: Array.from({ length: panels }, (_, i) => i + 1),
  crosses: [],
  panelShapes: Array.from({ length: panels }, () => 'rect' as const)
});

/** A finished book: every page and the cover drawn from what the comic says now, every page checked, no note. */
const finished = (name: 'lake-1p' | 'deep-40p' = 'deep-40p', pages = 6): ComicDoc => {
  const doc = makeQaDoc(name);
  doc.pages = doc.pages.slice(0, pages);
  for (const p of doc.pages) {
    p.render = { ...p.render, status: 'ready', specHash: pageSpecHash(doc, p), parts: partsOf(doc, p), qc: { score: 0.9, issues: [], checkedAt: AT, findings: [], ...measured(p.panels.length) } } as Page['render'];
  }
  doc.cover = { ...doc.cover, render: { ...doc.pages[0].render, qc: undefined, parts: undefined, specHash: coverSpecHash(doc) } };
  return doc;
};
const noted = (doc: ComicDoc, n: number, findings: Finding[]): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.n === n ? ({ ...p, render: { ...p.render, qc: { ...p.render.qc, findings: findings.map((f) => ({ ...f, kind: 'identity' as const })) } } } as Page) : p))
});
const at = (doc: ComicDoc, n: number): Page => doc.pages.find((p) => p.n === n)!;
const words = (l: ReviewLine | undefined): string => `${l?.place.kind === 'page' ? `Page ${l.place.n}` : l?.place.kind}: ${l?.text} [${l?.act.label}]`;

describe('bookReview', () => {
  it('a finished book with nothing noted has no line, and says how many pages it is about', () => {
    expect(bookReview(finished(), NO_DEVICE)).toEqual({ lines: [], aside: [], drawn: 6, pages: 6, unchecked: [] });
  });

  it('a note of the page check says its fault in plain words, with "Fix panel" as the one button', () => {
    const doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }]);
    const [line, ...rest] = bookReview(doc, NO_DEVICE).lines;
    expect(rest).toEqual([]);
    expect(words(line)).toBe('Page 2: Panel 2: the lantern is in the wrong hand [Fix panel 2]');
    expect(line.act).toEqual({ kind: 'panel', label: 'Fix panel 2', pageId: at(doc, 2).id, panelId: at(doc, 2).panels[1].id });
    expect(line.open).toEqual({ label: 'Open page 2', client: { type: 'open_page', pageId: at(doc, 2).id } });
  });

  it('without a panel to fix the button opens the page', () => {
    const doc = noted(finished(), 3, [{ id: 'f1', panel: 0, severity: 'major', note: 'The page reads very dark' }]);
    expect(words(bookReview(doc, NO_DEVICE).lines[0])).toBe('Page 3: The page reads very dark [Open page 3]');
  });

  it('a page that changed since it was drawn says what changed', () => {
    const doc = finished();
    at(doc, 4).panels[0] = { ...at(doc, 4).panels[0], action: 'The runner stops at the edge of a wet roof and looks back' };
    const [line, ...rest] = bookReview(doc, NO_DEVICE).lines;
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ key: `changed:${at(doc, 4).id}`, source: 'changed', place: { kind: 'page', n: 4 }, act: { kind: 'open', label: 'Open page 4' } });
    expect(line.text).toBe('Changed since it was drawn: panel 1 (what happens).');
    expect(changedWords(doc, at(doc, 3))).toBe('');
  });

  it('new clothes are not somebody new: the line says who is in it, or how they look', () => {
    const doc = finished();
    const page = doc.pages.find((p) => p.panels.some((x) => x.castIds?.length))!;
    const [who] = page.panels.find((x) => x.castIds?.length)!.castIds;
    doc.cast = doc.cast.map((c) => (c.id === who ? { ...c, look: { ...c.look, outfit: 'a long green coat', summary: `${c.look.summary} in a long green coat` } } : c));
    const said = changedWords(doc, page);
    expect(said).toContain('who is in it, or how they look');
    expect(said).not.toContain("who's in it");
  });

  it('while pages changed too, the cover comes after them and says so: drawn first it would be paid for twice', () => {
    const doc = finished();
    at(doc, 4).panels[0] = { ...at(doc, 4).panels[0], action: 'The runner stops at the edge of a wet roof and looks back' };
    doc.cover = { ...doc.cover, title: 'Another title' };
    const { lines } = bookReview(doc, NO_DEVICE);
    expect(inBookOrder(lines).map((l) => l.key)).toEqual([`changed:${at(doc, 4).id}`, 'changed:cover']);
    expect(lines.find((l) => l.key === 'changed:cover')?.text).toBe('The title, the look or the characters changed since it was drawn. Redraw the changed pages first, then the cover.');
  });

  it('a new look for the whole book is one line, not one for every page', () => {
    const doc = finished();
    doc.style = { ...doc.style, spec: 'soft chalk on dark paper' } as unknown as ComicDoc['style'];
    const lines = bookReview(doc, NO_DEVICE).lines;
    expect(lines.map((l) => l.key)).toEqual(['changed:book', 'changed:cover']);
    expect(lines[0]).toMatchObject({ place: { kind: 'pages', ns: [1, 2, 3, 4, 5, 6] }, act: { label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } } });
  });

  it('new clothes on many pages are one line; a page with a change of its own keeps its own', () => {
    const doc = finished();
    const who = doc.cast[0].id;
    // The same person in one picture of every page, drawn so; then a new coat.
    doc.pages = doc.pages.map((p) => ({ ...p, panels: p.panels.map((x, i) => (i ? x : { ...x, castIds: [...new Set([who, ...x.castIds])] })) }));
    doc.pages = doc.pages.map((p) => ({ ...p, render: { ...p.render, specHash: pageSpecHash(doc, p), parts: partsOf(doc, p) } }));
    expect(bookReview(doc, NO_DEVICE).lines).toEqual([]);
    const dressed = { ...doc, cast: doc.cast.map((c) => (c.id === who ? { ...c, look: { ...c.look, outfit: 'a long green coat' } } : c)) } as ComicDoc;
    const pages = (d: ComicDoc) => bookReview(d, NO_DEVICE).lines.filter((l) => l.key !== 'changed:cover');
    expect(pages(dressed)).toMatchObject([{ key: 'changed:book', place: { kind: 'pages', ns: [1, 2, 3, 4, 5, 6] }, text: 'The people in them, or how they look, changed since they were drawn.', act: { label: 'Open the pages' } }]);
    // One page's story changed as well: its own words stay beside the line for the others.
    at(dressed, 4).panels[1] = { ...at(dressed, 4).panels[1], action: 'The runner stops at the edge of a wet roof and looks back' };
    expect(pages(dressed).map((l) => [l.key, l.place.kind === 'pages' ? l.place.ns : l.text])).toEqual([
      ['changed:book', [1, 2, 3, 5, 6]],
      [`changed:${at(dressed, 4).id}`, expect.stringContaining('what happens')]
    ]);
    // Asked about one page, that page still says what changed on it.
    expect(linesAbout(bookReview(dressed, { device: false, each: true }).lines, [at(dressed, 2).id])[0].text).toContain('who is in it, or how they look');
  });

  it('a cover that is out of date is a line; a cover never drawn, or a book without one, is not', () => {
    const doc = finished();
    doc.cover = { ...doc.cover, title: 'Another title' };
    expect(bookReview(doc, NO_DEVICE).lines).toMatchObject([{ key: 'changed:cover', place: { kind: 'cover' }, act: { label: 'Open the cover', client: { type: 'open_tab', tab: 'cover' } } }]);
    expect(bookReview({ ...doc, book: { ...doc.book, cover: 'none' } } as ComicDoc, NO_DEVICE).lines).toEqual([]);
    expect(bookReview({ ...doc, cover: { ...doc.cover, render: { status: 'none' } } } as unknown as ComicDoc, NO_DEVICE).lines).toEqual([]);
  });

  it('an earlier cover the person went back to on purpose is not something to look at', () => {
    const doc = finished();
    const first = doc.cover.render;
    doc.cover = { ...doc.cover, title: 'Another title' };
    doc.cover = { ...doc.cover, render: { ...first, kept: true } };
    expect(bookReview(doc, NO_DEVICE).lines.map((l) => l.key)).toEqual([]);
  });

  it('serious notes come first, then what changed, then the small ones', () => {
    let doc = finished();
    doc = noted(doc, 1, [{ id: 'small', panel: 0, severity: 'minor', note: 'The sky is a little flat' }]);
    doc = noted(doc, 5, [{ id: 'big', panel: 1, severity: 'major', note: 'The runner has three arms' }]);
    doc.cover = { ...doc.cover, title: 'Another title' };
    expect(bookReview(doc, NO_DEVICE).lines.map((l) => l.key)).toEqual([`qc:${at(doc, 5).id}:big`, 'changed:cover', `qc:${at(doc, 1).id}:small`]);
    expect(inBookOrder(bookReview(doc, NO_DEVICE).lines).map((l) => (l.place.kind === 'page' ? l.place.n : l.place.kind))).toEqual(['cover', 1, 5]);
  });

  it('what was set aside is not listed, and a page held back is not spoken about', () => {
    const doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }]);
    expect(bookReview(noted(doc, 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand', dismissed: true }]), NO_DEVICE).lines).toEqual([]);
    const held = { ...doc, pages: doc.pages.map((p) => (p.n === 2 ? { ...p, render: { ...p.render, withheld: true } } : p)) } as unknown as ComicDoc;
    expect(reviewablePages(held).map((p) => p.n)).toEqual([1, 3, 4, 5, 6]);
  });

  it('a page whose drawing has no check is named as such, never counted as fine', () => {
    const doc = finished();
    at(doc, 3).render = { ...at(doc, 3).render, qc: undefined };
    at(doc, 5).render = { ...at(doc, 5).render, qc: { score: 0, checkedAt: AT, issues: ['Automatic page check returned no usable result — balloons were placed from the layout; review them.'] } } as Page['render'];
    expect(bookReview(doc, NO_DEVICE)).toMatchObject({ lines: [], unchecked: [3, 5] });
  });

  it('small letters on a phone are said once for a long book', () => {
    const lines = bookReview(makeQaDoc('deep-40p')).lines;
    expect(lines.filter((l) => l.key.startsWith('proof:small_type:')).map((l) => [l.key, l.text])).toEqual([['proof:small_type:book', 'On a phone, the words are small to read.']]);
    expect(lines.length).toBeLessThan(6);
    expect(bookReview(makeQaDoc('deep-40p'), { each: true }).lines.length).toBeGreaterThan(30);
  });

  it('says what "nothing noted" means, never that a page is fine', () => {
    const doc = finished();
    const review = bookReview(doc, NO_DEVICE);
    expect(nothingNoted(doc, review)).toBe('Nothing noted. These are the checks made when each page was drawn, not a new look at the pictures.');
    expect(nothingNoted(doc, review, [at(doc, 3).id])).toBe('Nothing noted on page 3. That is the check made when the page was drawn, not a new look at the picture.');
    expect(nothingNoted(doc, { ...review, unchecked: [3] }, [at(doc, 3).id])).toBe('Page 3 has no check of its own, so nothing is noted there.');
    expect(nothingNoted(doc, review, ['cover'])).toBe('The cover has no check of its own, so nothing is noted on it.');
  });

  it('what was set aside was noted all the same: never "nothing noted" over it', () => {
    const doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand', dismissed: true }]);
    const review = bookReview(doc, NO_DEVICE);
    expect(review.lines).toEqual([]);
    expect(review.aside.map((l) => l.key)).toEqual([`qc:${at(doc, 2).id}:f1`]);
    expect(nothingNoted(doc, review)).toBe('What my checks noted is set aside. The whole review still has it.');
    expect(nothingNoted(doc, review, [at(doc, 2).id])).toBe('What my checks noted on page 2 is set aside. The whole review still has it.');
    expect(nothingNoted(doc, review, [at(doc, 3).id])).toMatch(/^Nothing noted on page 3\./);
  });

  it('an empty comic and a plan without drawings have nothing to say', () => {
    expect(bookReview(makeQaDoc('empty'))).toMatchObject({ drawn: 0 });
    expect(reviewablePages(null)).toEqual([]);
  });
});

describe('the lines a card has now', () => {
  const card = (doc: ComicDoc) => ({ lines: cardLines(bookReview(doc, NO_DEVICE).lines) });
  const now = (c: { lines: string[] }, doc: ComicDoc) => linesOnCard(c, bookReview(doc, NO_DEVICE)).map((l) => l.key);

  it('a fault that is gone leaves, and a new one somewhere else does not join', () => {
    let doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }]);
    doc.cover = { ...doc.cover, title: 'Another title' };
    const c = card(doc);
    expect(now(c, doc)).toHaveLength(2);
    doc = noted(doc, 2, []);
    expect(now(c, doc)).toEqual(['changed:cover']);
    doc = noted(doc, 4, [{ id: 'f9', panel: 1, severity: 'major', note: 'The roof has no edge' }]);
    expect(now(c, doc)).toEqual(['changed:cover']);
  });

  it('a page drawn again keeps its place with its new check', () => {
    const doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }]);
    const c = card(doc);
    const again = noted(doc, 2, [{ id: 'f2', panel: 1, severity: 'minor', note: 'the ladder is short' }]);
    expect(now(c, again)).toEqual([`qc:${at(doc, 2).id}:f2`]);
  });

  it('a very long list never shows more lines than the sentence above it says', () => {
    let doc = finished('deep-40p', 40);
    for (const p of doc.pages) doc = noted(doc, p.n, [1, 2, 3].map((i) => ({ id: `f${i}`, panel: 0, severity: i === 1 ? 'major' as const : 'minor' as const, note: `the kite is another shape (${p.n}.${i})` })));
    const review = bookReview(doc, NO_DEVICE);
    expect(review.lines.length).toBeGreaterThan(REVIEW_CARD_LIMITS.lines);
    const c = card(doc);
    expect(c.lines).toHaveLength(REVIEW_CARD_LIMITS.lines);
    expect(now(c, doc)).toEqual(c.lines);
  });

  it('"many pages changed" turns into the few that are left', () => {
    const doc = finished();
    const spec = doc.style.spec;
    const other = { ...doc, style: { ...doc.style, spec: 'soft chalk on dark paper' } } as unknown as ComicDoc;
    const c = { lines: ['changed:book'] };
    const left = { ...other, pages: other.pages.map((p) => (p.n > 2 ? { ...p, render: { ...p.render, specHash: pageSpecHash(other, p) } } : p)) } as ComicDoc;
    expect(now(c, left)).toEqual([`changed:${at(doc, 1).id}`, `changed:${at(doc, 2).id}`]);
    expect(now({ lines: [`changed:${at(doc, 1).id}`] }, other)).toEqual(['changed:book']);
    expect(spec).toBe(doc.style.spec);
  });

  it('a card about one page holds that page alone', () => {
    let doc = noted(finished(), 2, [{ id: 'f1', panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }]);
    doc = noted(doc, 5, [{ id: 'f2', panel: 1, severity: 'major', note: 'The roof has no edge' }]);
    doc.cover = { ...doc.cover, title: 'Another title' };
    const lines = bookReview(doc, NO_DEVICE).lines;
    expect(linesAbout(lines, [at(doc, 5).id]).map((l) => l.key)).toEqual([`qc:${at(doc, 5).id}:f2`]);
    expect(linesAbout(lines, ['cover']).map((l) => l.key)).toEqual(['changed:cover']);
    expect(linesAbout(lines, [at(doc, 1).id])).toEqual([]);
    // Also when every page has the same fault: that page's own line is found, not lost in the one for the book.
    const look = { ...finished(), style: { ...doc.style, spec: 'soft chalk on dark paper' } } as unknown as ComicDoc;
    expect(linesAbout(bookReview(look, { device: false, each: true }).lines, [at(doc, 3).id]).map((l) => l.key)).toEqual([`changed:${at(doc, 3).id}`]);
  });
});

describe('the review card on load', () => {
  const page = 'pg_abc';
  it('keeps note keys and page ids, and nothing else', () => {
    expect(normalizeReviewCard({ type: 'review', id: 'cd_1', lines: [`qc:${page}:f1`, 'changed:cover', 'two words', 3, `qc:${page}:f1`], about: [page, '<b>'], looked: true, text: 'the lantern' })).toEqual({
      type: 'review',
      id: 'cd_1',
      lines: [`qc:${page}:f1`, 'changed:cover'],
      about: [page],
      looked: true
    });
    expect(normalizeReviewCard({ type: 'review', id: 'cd_1' })).toEqual({ type: 'review', id: 'cd_1', lines: [] });
    expect(normalizeReviewCard({ type: 'review', lines: [] })).toBeUndefined();
    expect(normalizeReviewCard({ type: 'ideas', id: 'x' })).toBeUndefined();
    expect(normalizeReviewCard({ type: 'review', id: 'x', lines: Array.from({ length: 200 }, (_, i) => `qc:p${i}:f`) })!.lines).toHaveLength(REVIEW_CARD_LIMITS.lines);
  });

  it('a saved comic without one opens unchanged; one with a broken card loses only that card', () => {
    const doc = makeQaDoc('chat-14');
    const once = normalizeDoc(structuredClone(doc));
    expect(normalizeDoc(structuredClone(once))).toEqual(once);
    expect(JSON.stringify(once)).not.toContain('"review"');
    const with2 = structuredClone(once);
    with2.conversation.push({ id: 'm_r', role: 'assistant', text: 'I went through your 6 pages.', at: 9, cards: [{ type: 'review', id: 'cd_r', lines: ['changed:cover'] }, { type: 'review' } as never] });
    const opened = normalizeDoc(with2);
    expect(opened.conversation.at(-1)?.cards).toEqual([{ type: 'review', id: 'cd_r', lines: ['changed:cover'] }]);
  });
});
