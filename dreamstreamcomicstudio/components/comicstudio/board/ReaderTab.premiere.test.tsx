// The premiere in the owner's Read tab (fn-premiere): a premiere request opens the immersive reader on its cover intro
// with the owner's next steps for its End card (grown-ups: share, publish, a cover price while the cover is undrawn;
// kids: read again, read to me, make another). "Replay premiere" shows "Your comic is ready" again once the comic has
// premiered and writes nothing. The reader itself is stubbed here: its own tests cover the End card.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ImmersiveReaderProps } from '../immersive/ImmersiveReader';
import type { ReaderRequest } from '../types';

const seen = vi.hoisted(() => ({ props: [] as ImmersiveReaderProps[], mounts: 0 }));
vi.mock('../immersive/ImmersiveReader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../immersive/ImmersiveReader')>()),
  ImmersiveReader: (p: ImmersiveReaderProps) => {
    seen.props.push(p);
    // Which instance this is: the real reader reads its opening props (intro, page) once, on mount.
    const [instance] = React.useState(() => (seen.mounts += 1));
    return (
      <div data-testid="immersive" data-instance={instance} data-intro={p.intro ? 'yes' : 'no'} data-read-aloud={p.readAloudOnOpen ? 'yes' : 'no'}>
        {p.premiere?.steps({ readAgain: () => undefined })}
        <button type="button" onClick={p.onExit}>
          Exit reader
        </button>
      </div>
    );
  }
}));

import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { writePosition } from '../immersive/readerPrefs';
import { emptyRender } from '../../../shared/comic/doc';
import { ReaderTab } from './ReaderTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { PREMIERE_HEADING } from '../premiere/PremiereLayer';

beforeEach(() => {
  seen.props = [];
  seen.mounts = 0;
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

// A fresh request each time: the tab answers each request object once.
const premiere = (): ReaderRequest => ({ seq: 1, immersive: true, guided: false, intro: true, premiere: true });

const renderTab = (doc = makeSampleDoc(), studioOver: Parameters<typeof makeStudio>[1] = {}) => {
  const studio = makeStudio(doc, { runClientAction: vi.fn(), ...studioOver });
  render(
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={studio} doc={doc} />
    </FormFactorProvider>
  );
  return studio;
};

describe('ReaderTab: the premiere', () => {
  it('opens the reader on its cover intro with the owner’s steps: share, publish, and the cover with its price', () => {
    const doc = makeSampleDoc((d) => (d.cover = { ...d.cover, render: emptyRender() }));
    const studio = renderTab(doc, { readerRequest: premiere() });
    const reader = screen.getByTestId('immersive');
    expect(reader).toHaveAttribute('data-intro', 'yes');
    expect(seen.props.at(-1)?.premiere).toBeTruthy();
    expect(screen.getByRole('button', { name: /Publish to the Library/ })).toBeInTheDocument();
    const make = screen.getByRole('button', { name: /Make a cover · / });
    fireEvent.click(make);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_cover', quotedUsd: expect.any(Number) });
    // The cover draw leaves the reader, so its progress (or its approval) is in view.
    expect(screen.queryByTestId('immersive')).toBeNull();
  });

  it('Share a private link leaves the reader for the Share sheet', () => {
    renderTab(makeSampleDoc(), { readerRequest: premiere() });
    fireEvent.click(screen.getByRole('button', { name: /Share a private link/ }));
    expect(screen.queryByTestId('immersive')).toBeNull();
  });

  it('a young creator gets Read it again · Make another, with no Library and no price', () => {
    const doc = makeSampleDoc((d) => (d.cover = { ...d.cover, render: emptyRender() }));
    const studio = renderTab(doc, { readerRequest: premiere(), caps: { ...DEFAULT_CAPS, youngCreator: true } });
    const steps = document.querySelector('[data-part="premiere-steps"]') as HTMLElement;
    expect(steps).toHaveAttribute('data-kids');
    expect(steps.textContent).not.toMatch(/Library|Publish|cover|¢|\$/i);
    fireEvent.click(screen.getByRole('button', { name: 'Make another' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'new_comic' });
  });

  it('a reader already open starts over on the cover for the premiere (a fresh instance, not a prop change)', () => {
    const doc = makeSampleDoc();
    const studio = makeStudio(doc, { runClientAction: vi.fn(), readerRequest: { seq: 1, immersive: true, guided: false } });
    const tab = (s: typeof studio) => (
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={s} doc={doc} />
      </FormFactorProvider>
    );
    const { rerender } = render(tab(studio));
    const before = screen.getByTestId('immersive');
    expect(before).toHaveAttribute('data-intro', 'no');
    const first = before.getAttribute('data-instance');
    // The last page drew while the owner was reading; "Your comic is ready" → Read it.
    rerender(tab({ ...studio, readerRequest: { ...premiere(), seq: 2 } }));
    const after = screen.getByTestId('immersive');
    expect(after.getAttribute('data-instance')).not.toBe(first);
    expect(after).toHaveAttribute('data-intro', 'yes');
    expect(seen.props.at(-1)?.premiere).toBeTruthy();
  });

  it('an ordinary read has no premiere steps', () => {
    renderTab(makeSampleDoc(), { readerRequest: { seq: 1, immersive: true, guided: false } });
    expect(seen.props.at(-1)?.premiere).toBeUndefined();
    expect(document.querySelector('[data-part="premiere-steps"]')).toBeNull();
  });

  it('Replay premiere shows the layer again once premiered, writes nothing, and Read it opens the premiere', async () => {
    renderTab();
    expect(screen.queryByRole('button', { name: 'Replay premiere' })).toBeNull();
    cleanup();
    const doc = makeSampleDoc((d) => (d.book = { ...d.book!, premieredAt: SAMPLE_NOW - 1000 }));
    const studio = renderTab(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Replay premiere' }));
    const layer = await screen.findByRole('dialog', { name: PREMIERE_HEADING });
    expect(layer).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read it' }));
    expect(screen.queryByRole('dialog', { name: PREMIERE_HEADING })).toBeNull();
    expect(screen.getByTestId('immersive')).toHaveAttribute('data-intro', 'yes');
    expect(seen.props.at(-1)?.premiere).toBeTruthy();
    expect(studio.patch).not.toHaveBeenCalled();
  });

  // ios2-media: a Studio path's premiere on a comic that premiered before (`open_reader {premiereAgain}`).
  it('a request for the premiere again shows “Your comic is ready” once more and writes nothing', async () => {
    const doc = makeSampleDoc((d) => (d.book = { ...d.book!, premieredAt: SAMPLE_NOW - 1000 }));
    const studio = renderTab(doc, { readerRequest: { seq: 1, immersive: false, guided: false, premiereAgain: true } });
    expect(await screen.findByRole('dialog', { name: PREMIERE_HEADING })).toBeInTheDocument();
    expect(screen.queryByTestId('immersive')).toBeNull();
    expect(studio.patch).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
  });
});


// "Read from here" (a finished page in the chat): the reader opens at that page. The page travels by id; the Read tab finds
// its place in the book, and a page with no place there opens the book where the person left off.
describe('ReaderTab: reading from a page', () => {
  /** Three drawn pages, the cover first. */
  const drawn = (edit: (d: ReturnType<typeof makeSampleDoc>) => void = () => undefined) =>
    makeSampleDoc((d) => {
      for (const p of d.pages) p.render = { status: 'ready', history: [], asset: { path: `u/proj/pages/p${p.n}.png`, source: 'generated', at: SAMPLE_NOW, w: 800, h: 1200 } };
      edit(d);
    });
  const from = (pageId: string, seq = 1): ReaderRequest => ({ seq, immersive: true, guided: false, pageId });
  const last = () => seen.props.at(-1)!;

  it.each([['a wide screen', { w: 1280, h: 800 }], ['a phone', { w: 390, h: 844 }]])('opens at that page on %s, with no cover intro', (_name, size) => {
    const doc = drawn();
    render(
      <FormFactorProvider value={formFactorFor(size)}>
        <ReaderTab studio={makeStudio(doc, { readerRequest: from(doc.pages[1].id) })} doc={doc} />
      </FormFactorProvider>
    );
    expect(last().initialPage).toBe(doc.pages[1].n);
    expect(last().intro).toBe(false);
    expect(last().readAloudOnOpen).toBe(false);
  });

  it('finds the page by its id, whatever its number is now', () => {
    const doc = drawn((d) => {
      const id = d.pages[0].id;
      d.pages.reverse();
      d.pages.forEach((p, i) => (p.n = i + 1));
      expect(d.pages.at(-1)!.id).toBe(id);
    });
    renderTab(doc, { readerRequest: from(doc.pages.at(-1)!.id) });
    expect(last().initialPage).toBe(doc.pages.length);
  });

  it('a page that is gone or not drawn opens where the person left off, else as a plain read; never an error', () => {
    const doc = drawn((d) => (d.pages[1].render = emptyRender()));
    for (const id of ['gone', doc.pages[1].id]) {
      renderTab(doc, { readerRequest: from(id) });
      expect(screen.getByTestId('immersive')).toBeInTheDocument();
      expect(last().initialPage).toBeUndefined();
      cleanup();
    }
    writePosition(doc.id, { key: doc.pages[2].id, at: SAMPLE_NOW - 1000 });
    renderTab(doc, { readerRequest: from(doc.pages[1].id) });
    expect(last().initialPage).toBe(doc.pages[2].n);
  });

  it('a reader already open turns to the page (a fresh instance: it reads its opening page once)', () => {
    const doc = drawn();
    const tab = (request: ReaderRequest) => (
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={makeStudio(doc, { readerRequest: request })} doc={doc} />
      </FormFactorProvider>
    );
    const { rerender } = render(tab(from(doc.pages[0].id)));
    const first = screen.getByTestId('immersive').getAttribute('data-instance');
    rerender(tab(from(doc.pages[2].id, 2)));
    expect(screen.getByTestId('immersive').getAttribute('data-instance')).not.toBe(first);
    expect(last().initialPage).toBe(doc.pages[2].n);
  });

  it('without a page nothing changes: a plain read, Read to me and the premiere open as they did', () => {
    const doc = drawn();
    const requests: ReaderRequest[] = [{ seq: 1, immersive: true, guided: false }, { seq: 1, immersive: true, guided: false, readAloud: true }, premiere()];
    for (const readerRequest of requests) {
      renderTab(doc, { readerRequest });
      expect('initialPage' in last()).toBe(false);
      expect(last().readAloudOnOpen).toBe(!!readerRequest.readAloud);
      expect(last().intro).toBe(!!readerRequest.premiere);
      cleanup();
    }
  });
});
