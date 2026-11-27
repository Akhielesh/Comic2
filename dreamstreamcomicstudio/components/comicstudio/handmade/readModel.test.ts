import { describe, expect, it } from 'vitest';
import { costFormat } from '../conversation/cost';
import { quoteHandmadeRead } from '../../../shared/comic/handmade/readQuote';
import { readKeyOf } from '../../../shared/comic/handmade/reading';
import { buildSource, sourceHashOf } from '../../../shared/comic/handmade/source';
import { synthBook, synthLine, SYNTH_MODEL } from '../../../shared/comic/handmade/__fixtures__/synthBook';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import { blockedCopy, checkViewOf, coverFoundOf, orderMovedTo, readBarOf, readingNow, stepOfBook, stepsOf, tileReadOf } from './readModel';
import { dropTarget, stepTarget } from './OrderStrip';
import { zoomRegion } from './PhotoPane';

const DOLLARS = costFormat({ governed: false });
const GOVERNED = costFormat({ governed: true, pctPerUsd: 50 });
const unread = (b: HandmadeBook): HandmadeBook => ({ ...b, status: 'collecting', photos: b.photos.map(({ read: _r, ...p }) => p) });

describe('the Read bar', () => {
  it('states its price: a share of the usage for the allowance (never a dollar), dollars otherwise', () => {
    const book = unread(synthBook());
    const usd = quoteHandmadeRead(book, { byok: false }).estimate.usd;
    const governed = readBarOf(book, { byok: false, cost: GOVERNED, onTheirWay: 0 });
    expect(governed.label).toMatch(/^Read my book · ≈[\d.]+% of your usage$/);
    expect(governed.label).not.toContain('$');
    const dollars = readBarOf(book, { byok: false, cost: DOLLARS, onTheirWay: 0 });
    expect(dollars.label).toBe(`Read 8 photos · about $${usd.toFixed(2)}`);
    expect(dollars.disabled).toBe(false);
  });

  it('waits for photos still on their way, and says how many', () => {
    const bar = readBarOf(unread(synthBook()), { byok: false, cost: DOLLARS, onTheirWay: 2 });
    expect(bar.label).toBe('Waiting for 2 photos');
    expect(bar.disabled).toBe(true);
  });

  it('while it reads, and after a stop', () => {
    const book = unread(synthBook());
    const now = 1_000;
    expect(readBarOf({ ...book, status: 'reading', read: { startedAt: 0, leaseUntil: now + 10, model: SYNTH_MODEL } }, { byok: false, cost: DOLLARS, onTheirWay: 0, now }).running).toBe(true);
    const stopped = readBarOf({ ...book, status: 'interrupted' }, { byok: false, cost: GOVERNED, onTheirWay: 0 });
    expect(stopped.label).toMatch(/^Pick up where it stopped · /);
    expect(stopped.resume).toBe(true);
  });

  it('every page read but never put in order: only the order call is offered', () => {
    const bar = readBarOf(synthBook({ cover: 'The Moon Picnic' }), { byok: false, cost: DOLLARS, onTheirWay: 0 });
    expect(bar.label).toBe('Put the pages in order · under $0.01');
  });

  it('has nothing to do once every page and the cover are read', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const withJoins = { ...book, joins: { page2: 'sentence' as const } };
    expect(readBarOf(withJoins, { byok: false, cost: DOLLARS, onTheirWay: 0 }).label).toBeNull();
  });
});

describe('a tile while and after it is read', () => {
  it('types its words, or says why it could not be read, or that its corners changed', () => {
    const book = synthBook({ failed: [3] });
    const read = tileReadOf(book.photos[1], book, 1, false);
    expect(read.state).toBe('read');
    expect(read.words).toContain('Once there was a fox');
    expect(tileReadOf(book.photos[4], book, 4, false).message).toBe("I couldn't read page 4, it's very blurry. Retake it?");
    const moved = { ...book.photos[2], recipeHash: 'moved' };
    expect(tileReadOf(moved, book, 2, false)).toMatchObject({ state: 'changed', message: 'Corners changed. Read this page again?' });
    expect(tileReadOf(unread(book).photos[2], book, 2, true).state).toBe('reading');
  });

  it('counts what the cover shows', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    book.cover = { ...book.cover!, figures: [{ id: 'a', box: [1, 1, 9, 9], kind: 'person', look: {}, palette: [] }, { id: 'b', box: [1, 1, 9, 9], kind: 'person', look: {}, palette: [] }], objects: [{ id: 'c', box: [1, 1, 9, 9], name: 'car' }, { id: 'd', box: [1, 1, 9, 9], name: 'flag' }, { id: 'e', box: [1, 1, 9, 9], name: 'sun' }] };
    expect(coverFoundOf(book)).toBe('Found 2 people and 3 things');
    // A robot, a toy or a vehicle is called what it is, never "an animal or creature".
    book.cover = { ...book.cover!, figures: [{ id: 'a', box: [1, 1, 9, 9], kind: 'person', look: {}, palette: [] }, { id: 'b', box: [1, 1, 9, 9], kind: 'vehicle', look: {}, palette: [] }, { id: 'c', box: [1, 1, 9, 9], kind: 'robot', look: {}, palette: [] }], objects: [] };
    expect(coverFoundOf(book)).toBe('Found 1 person, 1 robot and 1 vehicle');
    expect(coverFoundOf({ ...book, cover: { ...book.cover!, failed: true } })).toBe("I couldn't read the cover");
  });

  it('only the photos the running read reads show it, a failed page among them; the rest stay as they are', () => {
    const book = synthBook({ failed: [3] });
    const now = 1_000;
    const running = { ...book, status: 'reading' as const, read: { startedAt: 0, leaseUntil: now + 60_000, model: SYNTH_MODEL, photoIds: ['page4'] } };
    const failed = running.photos.find((p) => p.id === 'page4')!;
    expect(readingNow(running, failed, now)).toBe(true);
    expect(tileReadOf(failed, running, 4, readingNow(running, failed, now))).toEqual({ state: 'reading' });
    const other = { ...running.photos[2], read: undefined };
    expect(readingNow(running, other, now)).toBe(false);
    expect(tileReadOf(other, running, 2, false).state).toBe('unread');
  });

  it('a page with a picture and no words is read, with nothing to retake', () => {
    const book = synthBook();
    const p = book.photos[2];
    p.read = { ...p.read!, kind: 'drawing', lines: [] };
    expect(tileReadOf(p, book, 2, false)).toEqual({ state: 'picture', message: 'A picture page, no words' });
    expect(checkViewOf(book).pages[1].state).toBe('picture');
  });
});

describe('the Check step', () => {
  it('counts the words to check and words the confirm button by it', () => {
    const book = synthBook({ cover: 'The Moon Picnic' });
    const lines = book.photos[3].read!.lines;
    lines[0] = synthLine('l1', lines[0].text, 0, { unclear: [{ start: 5, end: 10, guess: 'built', why: 'faint' }] });
    lines[2] = synthLine('l3', lines[2].text, 2, { cut: 'end' });
    const view = checkViewOf(book);
    expect(view.counter).toBe('2 words to check');
    expect(view.confirmLabel).toBe('Use the text as it is');
    lines[0] = { ...lines[0], checked: true };
    lines[2] = { ...lines[2], checked: true };
    const done = checkViewOf(book);
    expect(done.counter).toBe('Every word is checked');
    expect(done.confirmLabel).toBe('These are the words');
  });

  it('gives each join its reason, and a moved page loses the sentence claim', () => {
    const book = { ...synthBook(), joins: { page2: 'sentence' as const, page3: 'story' as const, page4: 'sentence' as const } };
    const view = checkViewOf(book);
    expect(view.order[0]).toMatchObject({ label: 'Cover', isCover: true });
    expect(view.order.find((o) => o.photoId === 'page2')?.why).toBe('continues the sentence from page 1');
    expect(view.order.find((o) => o.photoId === 'page3')?.why).toBe('follows page 2 in the story');
    // Page 3 ends mid-sentence and page 4 starts mid-sentence: still a sentence join.
    expect(view.order.find((o) => o.photoId === 'page4')?.why).toBe('continues the sentence from page 3');
    // Page 2 moved before page 1: nothing before it ends mid-sentence any more.
    const moved = { ...book, order: [book.order[0], book.order[2], book.order[1], ...book.order.slice(3)] };
    expect(checkViewOf(moved).order.find((o) => o.photoId === 'page2')?.why).toBe('where you put it');
  });

  it('finds the pages a suspected gap falls between', () => {
    const book = synthBook();
    const order = [...book.order.slice(0, 7), { gapId: 'g1', state: 'suspected' as const }, ...book.order.slice(7)];
    const view = checkViewOf({ ...book, order });
    expect(view.gaps).toEqual([{ gapId: 'g1', between: [6, 7], state: 'suspected' }]);
    expect(view.order.some((o) => o.gapId === 'g1')).toBe(true);
  });

  it('knows when the words changed since they were confirmed, and when the check stopped these words', () => {
    const book = synthBook();
    const hash = sourceHashOf(buildSource(book));
    expect(checkViewOf({ ...book, text: { spelling: 'as_written', tags: 'keep', words: 10, confirmedAt: 1, hash } }).changedSinceConfirm).toBe(false);
    expect(checkViewOf({ ...book, text: { spelling: 'as_written', tags: 'keep', words: 10, confirmedAt: 1, hash: 'other' } }).changedSinceConfirm).toBe(true);
    const blocked = checkViewOf({ ...book, check: { blockedPages: [5], at: 1, hash } });
    expect(blocked.blocked).toEqual({ pages: [5], second: false, final: [] });
    expect(blockedCopy(blocked.blocked!)).toBe("Some words on page 5 can't be made into a comic here. Change those words, or ask for a second look.");
    expect(checkViewOf({ ...book, check: { blockedPages: [5], at: 1, hash: 'stale' } }).blocked).toBeNull();
  });

  it('tells a page not read yet from one that could not be read', () => {
    const book = synthBook({ failed: [3] });
    const fresh = { ...book.photos[5], read: undefined };
    const view = checkViewOf({ ...book, photos: book.photos.map((p) => (p.id === fresh.id ? fresh : p)) });
    expect(view.pages.find((p) => p.photo.id === 'page4')?.state).toBe('failed');
    expect(view.pages.find((p) => p.photo.id === 'page5')?.state).toBe('unread');
    expect(view.pages.find((p) => p.photo.id === 'page1')?.state).toBe('read');
  });

  it('a page the family moved says so, whatever reason the writing gave it', () => {
    const base = synthBook({ pageNumbers: true });
    const book = { ...base, joins: { page1: 'page_number' as const, page2: 'page_number' as const, page3: 'page_number' as const, page4: 'page_number' as const, page5: 'page_number' as const }, solvedOrder: ['page1', 'page2', 'page3', 'page4', 'page5', 'page6', 'page7'] };
    expect(checkViewOf(book).order.find((o) => o.photoId === 'page5')?.why).toBe('its page number says so');
    const keys = book.order.map((it) => ('photoId' in it ? it.photoId : ''));
    const moved = { ...book, order: ['cover', 'page1', 'page2', 'page3', 'page5', 'page4', 'page6', 'page7'].map((photoId) => ({ photoId })) };
    expect(keys[0]).toBe('cover');
    const view = checkViewOf(moved);
    expect(view.order.find((o) => o.photoId === 'page5')?.why).toBe('where you put it');
    expect(view.order.find((o) => o.photoId === 'page4')?.why).toBe('where you put it');
    expect(view.order.find((o) => o.photoId === 'page3')?.why).toBe('its page number says so');
  });

  it('moves step past what the strip shows, never only a hidden gap or a photo outside the story', () => {
    const book = synthBook({ cover: false });
    const order = [...book.order.slice(0, 3), { gapId: 'g1', state: 'dismissed' as const }, ...book.order.slice(3)];
    const view = checkViewOf({ ...book, order });
    const keys = order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
    expect(view.order.some((o) => o.key === 'gap:g1')).toBe(false);
    // Page 3 later passes page 4 (the dismissed gap before it is not shown).
    const later = stepTarget(view.order, keys, 'page3', 1);
    expect(later).toBe(keys.indexOf('page4'));
    // With no cover, the second page can become the first.
    expect(stepTarget(view.order, keys, 'page2', -1)).toBe(0);
    expect(stepTarget(view.order, keys, 'page1', -1)).toBeNull();
    // A drop before an item lands just before it, either way.
    expect(dropTarget(keys, 'page1', keys.indexOf('page4'))).toBe(keys.indexOf('page4') - 1);
    expect(dropTarget(keys, 'page5', 0)).toBe(0);
    expect(dropTarget(keys, 'page2', keys.indexOf('page2') + 1)).toBeNull();
  });

  it('the phone strip shows the line being checked, in the middle, at the strip’s width', () => {
    const box: [number, number, number, number] = [60, 820, 880, 70];
    const [rx, ry, rw, rh] = zoomRegion(box);
    expect(ry).toBeLessThanOrEqual(820);
    expect(ry + rh).toBeGreaterThanOrEqual(890);
    expect(Math.abs(ry + rh / 2 - (820 + 35))).toBeLessThanOrEqual(1);
    expect(rx).toBeLessThanOrEqual(60);
    expect(rx + rw).toBeGreaterThanOrEqual(940);
    // A strip, never taller than about 0.42 of its width in pixels of the page.
    expect((rh * 2048) / (rw * 1536)).toBeLessThanOrEqual(0.43);
  });

  it('moves a page anywhere but before the cover', () => {
    const book = synthBook();
    expect(orderMovedTo(book, 'page3', 1)?.slice(0, 3)).toEqual(['cover', 'page3', 'page1']);
    expect(orderMovedTo(book, 'page3', 0)?.[0]).toBe('cover');
    expect(orderMovedTo(book, 'cover', 3)).toBeNull();
  });
});

describe('the rail', () => {
  it('opens where the book is and only reaches a step whose step before it is done', () => {
    const fresh = unread(synthBook());
    expect(stepOfBook(fresh)).toBe('photos');
    expect(stepsOf(fresh).map((s) => s.reachable)).toEqual([true, true, false, false, false]);
    expect(stepOfBook({ ...fresh, status: 'reading' })).toBe('read');
    const read = synthBook();
    expect(stepOfBook(read)).toBe('check');
    expect(stepsOf(read).map((s) => s.reachable)).toEqual([true, true, true, false, false]);
    // The words confirmed open Cast & look; the cast built opens the Storyboard.
    const confirmed = { ...read, status: 'confirmed' as const, text: { spelling: 'as_written' as const, tags: 'keep' as const, words: 40, confirmedAt: 1 } };
    expect(stepOfBook(confirmed)).toBe('cast');
    expect(stepsOf(confirmed).map((s) => s.reachable)).toEqual([true, true, true, true, false]);
    const built = { ...confirmed, build: { at: 2, hash: 'h' } };
    expect(stepOfBook(built)).toBe('storyboard');
    expect(stepsOf(built).every((s) => s.reachable)).toBe(true);
    expect(stepOfBook({ ...built, status: 'planned' })).toBe('storyboard');
    expect(readKeyOf(read.photos[1], SYNTH_MODEL)).toBe(read.photos[1].read!.key);
  });
});
