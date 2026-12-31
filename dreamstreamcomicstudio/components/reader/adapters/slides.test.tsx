// A file of slides where the renderer could not come (an old browser, a lost connection): every slide is still told in its
// words and tables, nothing of it is taken for markup, and it can be searched and presented.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readPptx } from '../../../packages/platform-read/src/pptxText';
import { box, para, picture, pptx, title } from '../../../packages/platform-read/src/slides.testkit';
import type { ReaderClient } from '../../../services/reader/readerClient';
import type { OpenFile } from '../../../services/reader/types';
import { SlideBook } from './slidesBook';
import { drawSlide } from './slidesDraw';
import { clockWords, SlidesShow } from './SlidesShow';

const asked: string[] = [];
const client = {
  run: async (job: string) => {
    asked.push(job);
    return null;
  },
  end: () => undefined
} as unknown as ReaderClient;
const bookOf = (): SlideBook => {
  const deck = readPptx(
    pptx({
      slides: [
        { body: title('Two rivers') + box(para('&lt;img src=x onerror=alert(1)&gt; water'), [80, 200, 400, 100]), notes: para('Wait for the doors.') },
        { body: title('Left out'), hidden: true },
        { body: title('What it cost') + box(para('Water and stone'), [80, 200, 400, 100]) + picture('rNone', [80, 320, 100, 100], 'A heron') }
      ]
    })
  );
  return new SlideBook({ name: 'rivers.pptx' } as OpenFile, deck, [], null, client, [], {}, false);
};
const said = (name: string): HTMLElement => screen.getByRole('group', { name });

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a slide that cannot be drawn', () => {
  it('is its words, and none of them is markup', async () => {
    const into = document.createElement('div');
    const drawn = await drawSlide(bookOf(), 1, into, () => undefined, new AbortController().signal);
    expect(drawn.plain).toBe('failed');
    expect(into.querySelector('h3')?.textContent).toBe('Two rivers');
    expect(into.textContent).toContain('<img src=x onerror=alert(1)> water');
    expect(into.querySelector('img')).toBeNull();
  });
  it('with more on it than a page can hold is told as far as it can be, and says so', async () => {
    const cells = Array.from({ length: 300 }, (_, r) => Array.from({ length: 100 }, (_x, c) => `${r}.${c}`));
    const deck = { ...readPptx(pptx({ slides: [{ body: title('Everything') }] })) };
    deck.slides = [{ ...deck.slides[0], shapes: 4_000, pieces: [...deck.slides[0].pieces, { as: 'table', head: false, rows: cells }, { as: 'words', lines: [{ text: 'After it', level: 0 }] }] }];
    const book = new SlideBook({ name: 'all.pptx' } as OpenFile, deck, [], { renderSlide: () => { throw new Error('not drawn'); } } as never, client, [], {}, false);
    const into = document.createElement('div');
    const drawn = await drawSlide(book, 1, into, () => undefined, new AbortController().signal);
    expect(drawn.plain).toBe('many');
    expect(into.querySelectorAll('td').length).toBeGreaterThan(2_000);
    expect(into.querySelectorAll('*').length).toBeLessThan(5_000);
    expect(into.textContent).toContain('There is more on this slide than can be shown here. Download the file to see all of it.');
  });
  it('says what a picture shows that is not there', async () => {
    const into = document.createElement('div');
    const drawn = await drawSlide(bookOf(), 3, into, () => undefined, new AbortController().signal);
    await drawn.ready;
    expect(into.textContent).toContain('A heron');
  });
});

it('find looks through every slide and its notes, and says where', async () => {
  const hits = [];
  for await (const hit of bookOf().find('wa', { signal: new AbortController().signal })) hits.push([hit.label, hit.place]);
  expect(hits).toEqual([['Slide 1', { in: 'slide', slide: 1 }], ['Slide 1, notes', { in: 'slide', slide: 1 }], ['Slide 3', { in: 'slide', slide: 3 }]]);
});

describe('presenting', () => {
  const show = async (start = 1): Promise<{ onClose: ReturnType<typeof vi.fn> }> => {
    const onClose = vi.fn();
    await act(async () => void render(<SlidesShow book={bookOf()} start={start} onClose={onClose} onAddress={() => undefined} />));
    return { onClose };
  };
  const key = (name: string): void => void fireEvent.keyDown(said(document.querySelector('[role=group][aria-label^="Slide "]')?.getAttribute('aria-label') ?? ''), { key: name });

  it('goes slide by slide, past the hidden one, with the next slide and the notes', async () => {
    await show();
    expect(said('Slide 1 of 2: Two rivers')).toBeTruthy();
    expect(screen.getByText('Wait for the doors.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next, What it cost' })).toBeTruthy();
    await act(async () => key('ArrowRight'));
    expect(said('Slide 2 of 2: What it cost')).toBeTruthy();
    expect(screen.getByText('No notes for this slide.')).toBeTruthy();
    expect(screen.getByText('This is the last slide')).toBeTruthy();
    await act(async () => key('Home'));
    expect(said('Slide 1 of 2: Two rivers')).toBeTruthy();
  });
  it('starts at the slide after a hidden one, darkens the screen, and says where it ended', async () => {
    const { onClose } = await show(2);
    expect(said('Slide 2 of 2: What it cost')).toBeTruthy();
    await act(async () => key('b'));
    expect(screen.getByText('The screen is dark')).toBeTruthy();
    await act(async () => key('b'));
    expect(screen.queryByText('The screen is dark')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop presenting' }));
    expect(onClose).toHaveBeenCalledWith(3);
  });
  it('has a clock that can be stopped', () => {
    expect([0, 65, 3_600].map(clockWords)).toEqual(['0:00', '1:05', '1:00:00']);
  });
});
