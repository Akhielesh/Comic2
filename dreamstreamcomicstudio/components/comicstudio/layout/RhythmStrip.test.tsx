// The book strip on screen (RhythmStrip.tsx) and the row above it (board/BookLayoutRow.tsx).

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import type { StudioController } from '../types';
import { BookLayoutRow, BookRhythm } from '../board/BookLayoutRow';
import { rhythmDemoDoc, rhythmDemoImages, rhythmDemoWithRepeat } from './rhythmDemoDoc';
import { RhythmStrip } from './RhythmStrip';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-strip' } }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The sheets and the strip load on first use. */
const LAZY = { timeout: 15000 };
const patches: DocOp[][] = [];
const Host: React.FC<{ start: ComicDoc; caps?: Partial<StudioCaps>; waiting?: ReadonlySet<string>; children: (studio: StudioController, doc: ComicDoc) => React.ReactNode }> = ({ start, caps, children }) => {
  const [doc, setDoc] = React.useState(start);
  const images = React.useMemo(() => rhythmDemoImages(start), [start]);
  const studio = {
    doc,
    caps: { ...DEFAULT_CAPS, composedLayouts: true, ...caps },
    urlFor: (a?: { path?: string }) => images[a?.path ?? ''],
    patch: async (ops: DocOp[]) => {
      patches.push(ops);
      setDoc((d) => applyOps(d, ops));
    },
    act: vi.fn(async () => undefined)
  } as unknown as StudioController;
  return <>{children(studio, doc)}</>;
};
const strip = (start: ComicDoc, over: { caps?: Partial<StudioCaps>; waiting?: ReadonlySet<string> } = {}) => {
  patches.length = 0;
  return render(
    <Host start={start} caps={over.caps}>
      {(studio, doc) => <RhythmStrip studio={studio} doc={doc} byok={false} waiting={over.waiting} />}
    </Host>
  );
};
const tile = (n: number) => screen.getByRole('button', { name: new RegExp(`^Page ${n}\\.`) });

describe('the strip', () => {
  it('has one tab stop, moves with the arrows, and opens a page’s layouts', async () => {
    strip(rhythmDemoDoc({ drawn: [1, 2] }));
    const tiles = screen.getAllByRole('button', { name: /^Page \d+\./ });
    expect(tiles).toHaveLength(12);
    expect(tiles.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    tile(1).focus();
    fireEvent.keyDown(tile(1), { key: 'ArrowRight' });
    fireEvent.keyDown(tile(2), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tile(3));
    fireEvent.keyDown(tile(3), { key: 'End' });
    expect(document.activeElement).toBe(tile(12));
    fireEvent.click(tile(3));
    expect(await screen.findByTestId('layout-sheet', undefined, LAZY)).toBeTruthy();
    expect(screen.getByText('Layout · page 3')).toBeTruthy();
  });

  it('S (and the pointer’s button) shuffles an undrawn page, free; a drawn page keeps its layout', () => {
    strip(rhythmDemoDoc({ drawn: [1] }));
    fireEvent.keyDown(tile(1), { key: 's' });
    expect(patches).toHaveLength(0);
    expect(within(tile(1).closest('li')!).queryByTestId('rhythm-shuffle')).toBeNull();
    fireEvent.keyDown(tile(5), { key: 's' });
    fireEvent.click(within(tile(6).closest('li')!).getByTestId('rhythm-shuffle'));
    expect(patches.map((ops) => ops.map((o) => (o as { pageId?: string }).pageId))).toEqual([['pg_5'], ['pg_6']]);
    expect(screen.getByText('Page 6 has another layout.')).toBeTruthy();
  });

  it('Re-pace shows what changes before anything does, then makes one edit', async () => {
    strip(rhythmDemoWithRepeat({ drawn: [1, 2] }));
    fireEvent.click(screen.getByTestId('rhythm-repace'));
    const preview = screen.getByTestId('rhythm-preview');
    expect(preview.textContent).toMatch(/Changes \d+ pages?\. 2 drawn pages stay as they are\./);
    expect(patches).toHaveLength(0);
    // Keep as it is changes nothing; asked again, Use these is one edit.
    fireEvent.click(within(preview).getByTestId('rhythm-keep'));
    expect(patches).toHaveLength(0);
    fireEvent.click(screen.getByTestId('rhythm-repace'));
    fireEvent.click(screen.getByTestId('rhythm-use'));
    expect(patches).toHaveLength(1);
    expect(patches[0].every((o) => o.op === 'page_composition')).toBe(true);
    expect(screen.queryByTestId('rhythm-preview')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('rhythm-repace')));
  });

  it('pages in an open approval wait with it: no sheet and no shuffle', () => {
    strip(rhythmDemoDoc(), { waiting: new Set(['pg_4']) });
    expect(tile(4).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(tile(4));
    expect(screen.queryByTestId('layout-sheet')).toBeNull();
    fireEvent.keyDown(tile(4), { key: 's' });
    expect(patches).toHaveLength(0);
  });

  it('a drawn page shows its art unless it may not be shown here', () => {
    const doc = rhythmDemoDoc({ drawn: [1, 2] });
    const held = { ...doc, pages: doc.pages.map((p) => (p.n === 2 ? { ...p, render: { ...p.render, asset: { ...p.render.asset!, safety: { assessed: 'X', at: 1, by: 'classifier' } } } } : p)) } as ComicDoc;
    strip(held);
    expect(tile(1).querySelector('img')).toBeTruthy();
    expect(tile(2).querySelector('img')).toBeNull();
    expect(within(tile(2)).getByTestId('composition-thumb')).toBeTruthy();
  });

  it('is silent while planning goes on, with the pages to come as empty sheets', () => {
    const { container } = strip(rhythmDemoDoc({ arrived: 5 }));
    expect(container.querySelectorAll('[data-coming]')).toHaveLength(7);
    expect(screen.getByText('7 more pages are being planned')).toBeTruthy();
  });
});

describe('the row above the pages', () => {
  const row = (start: ComicDoc, caps: Partial<StudioCaps> = {}) => {
    patches.length = 0;
    return render(
      <Host start={start} caps={caps}>
        {(studio, doc) => (
          <>
            <BookLayoutRow studio={studio} doc={doc} />
            <BookRhythm studio={studio} doc={doc} byok={false} />
          </>
        )}
      </Host>
    );
  };

  it('an older comic offers Design these pages: a preview first, one edit, then the strip', async () => {
    row(rhythmDemoDoc({ older: true, drawn: [1, 2] }));
    expect(screen.getByTestId('book-layout-row').textContent).toContain('Pages: plain rows');
    expect(screen.queryByTestId('rhythm-strip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Design these pages' }));
    const picker = await screen.findByTestId('family-picker', undefined, LAZY);
    expect(picker.textContent).toMatch(/Lays out \d+ pages\. 2 drawn pages stay as they are\./);
    expect(within(picker).getByTestId('family-use').textContent).toBe('Use Cinematic, varied');
    fireEvent.click(within(picker).getByTestId('family-use'));
    expect(patches).toHaveLength(1);
    expect(patches[0][0]).toEqual({ op: 'format', patch: { layoutFamily: 'cinematic', layoutVariety: 'varied' } });
    expect(screen.getByTestId('book-layout-row').textContent).toContain('Pages: Cinematic, varied');
    expect(await screen.findByTestId('rhythm-strip', undefined, LAZY)).toBeTruthy();
  });

  it('shows nothing where page layouts are off, on a handmade book, or before there are pages', () => {
    const older = rhythmDemoDoc({ older: true });
    row(older, { composedLayouts: false });
    expect(screen.queryByTestId('book-layout-row')).toBeNull();
    cleanup();
    row({ ...older, handmade: { v: 1 } as never });
    expect(screen.queryByTestId('book-layout-row')).toBeNull();
    cleanup();
    row({ ...older, pages: [] });
    expect(screen.queryByTestId('book-layout-row')).toBeNull();
  });
});
