// The owner's reader in the iPhone app (bridge v2 `reader.open`): with a v2 app that offers it, Read full screen and the
// cast Table read's Listen open the app's reader and the web opens none; when the app cannot, the web reader opens as
// today; a v1 app and a browser open the web reader in the tap. Read to me stays the web's. A fake `dsBridge` port.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { tableReadStatus } from '../../../shared/comic/tableRead';
import { resetAppBridgeForTests, startAppBridge } from '../../../services/appBridge';
import { resetSpeechForTests } from '../../../services/speech';
import type { ReaderRequest } from '../types';
import { ReaderTab } from './ReaderTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { pageImageCache } from '../immersive/pageImageCache';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
const COMIC = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const CAST_CAPS: StudioCaps = { ...DEFAULT_CAPS, tableRead: true, tableReadKey: true };

const app = (version: number, actions: string[], answer = 'success') => {
  const sent: Message[] = [];
  (window as unknown as { webkit?: unknown }).webkit = {
    messageHandlers: {
      dsBridge: {
        postMessage: (m: Message) => {
          sent.push(m);
          const extra = m.type === 'bridge.hello' ? { version, actions } : m.type === 'app.context' ? { surface: 'studio', buyOnWeb: false } : {};
          return Promise.resolve({ v: 1, id: m.id, status: m.type === 'reader.open' ? answer : 'success', ...extra });
        }
      }
    }
  };
  return { of: (type: string) => sent.filter((m) => m.type === type) };
};

/** The sample book with every page drawn and, for the cast, every line of its script recorded. */
const book = (recorded = false): ComicDoc => {
  const doc = makeSampleDoc((d) => {
    d.id = COMIC;
    for (const p of d.pages) p.render = { status: 'ready', history: [], asset: { path: `u/proj/pages/p${p.n}.png`, source: 'generated', at: SAMPLE_NOW, w: 800, h: 1200 } };
  });
  if (recorded) {
    const status = tableReadStatus(doc);
    doc.tableRead = {
      cast: {},
      editions: { en: { clips: Object.fromEntries(status.script.map((l) => [l.key, { hash: status.hashes[l.key], path: `u/u1/p/${doc.id}/audio/${l.key}.wav`, ms: 900, at: 1 }])) } }
    };
  }
  return doc;
};
const renderTab = (doc: ComicDoc, caps: StudioCaps = DEFAULT_CAPS, readerRequest?: ReaderRequest) =>
  render(
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={makeStudio(doc, { caps, ...(readerRequest ? { readerRequest } : {}) })} doc={doc} />
    </FormFactorProvider>
  );
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'Ava', lang: 'en-US', localService: true, default: true }],
    speak: vi.fn(),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('Audio', class {
    src = '';
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
  });
  resetSpeechForTests();
  resetAppBridgeForTests();
  window.history.replaceState(null, '', '/?view=studio&id=' + COMIC);
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

describe('ReaderTab: the owner’s reader in the iPhone app', () => {
  it('a v2 app that offers reader.open: Read full screen opens the app’s reader for this comic and edition, never the web’s', async () => {
    const { of } = app(2, ['app.context', 'reader.open']);
    await startAppBridge();
    renderTab(book());
    fireEvent.click(screen.getAllByRole('button', { name: 'Read full screen' })[0]);
    await flush();
    expect(of('reader.open')).toEqual([expect.objectContaining({ comicId: COMIC, mode: 'read', lang: 'en' })]);
    expect(of('reader.open')[0]).not.toHaveProperty('page');
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
  });

  it('the app could not (unavailable): the web reader opens, and the next tap goes straight to it', async () => {
    const { of } = app(2, ['app.context', 'reader.open'], 'unavailable');
    await startAppBridge();
    renderTab(book());
    fireEvent.click(screen.getAllByRole('button', { name: 'Read full screen' })[0]);
    expect(await screen.findByTestId('immersive-reader')).toBeInTheDocument();
    expect(of('reader.open')).toHaveLength(1);
  });

  it('a v1 app and a browser: the web reader opens in the tap, nothing is sent', async () => {
    const { of } = app(1, ['app.context', 'reader.open']);
    await startAppBridge();
    renderTab(book());
    fireEvent.click(screen.getAllByRole('button', { name: 'Read full screen' })[0]);
    expect(screen.getByTestId('immersive-reader')).toBeInTheDocument();
    expect(of('reader.open')).toHaveLength(0);
  });

  it('"Read from here" opens the app’s reader at that page; a page that is gone names none, so the app opens where it left off', async () => {
    const { of } = app(2, ['app.context', 'reader.open']);
    await startAppBridge();
    const doc = book();
    renderTab(doc, DEFAULT_CAPS, { seq: 1, immersive: true, guided: false, pageId: doc.pages[1].id }).unmount();
    await flush();
    renderTab(doc, DEFAULT_CAPS, { seq: 1, immersive: true, guided: false, pageId: 'gone' });
    await flush();
    expect(of('reader.open')).toEqual([expect.objectContaining({ comicId: COMIC, mode: 'read', page: doc.pages[1].n }), expect.objectContaining({ comicId: COMIC, mode: 'read' })]);
    expect(of('reader.open')[1]).not.toHaveProperty('page');
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
  });

  it('the app could not open at that page: the web reader does, at the same page', async () => {
    app(2, ['app.context', 'reader.open'], 'unavailable');
    await startAppBridge();
    const doc = book();
    renderTab(doc, DEFAULT_CAPS, { seq: 1, immersive: true, guided: false, pageId: doc.pages[1].id });
    expect(await screen.findByTestId('immersive-reader')).toBeInTheDocument();
    expect(screen.getAllByAltText(new RegExp(`Page ${doc.pages[1].n}\\b`)).length).toBeGreaterThan(0);
  });

  it('in a browser, a page that is not drawn opens the book without a word about it', () => {
    const doc = book();
    doc.pages[1].render = { status: 'none', history: [] };
    renderTab(doc, DEFAULT_CAPS, { seq: 1, immersive: true, guided: false, pageId: doc.pages[1].id });
    expect(screen.getByTestId('immersive-reader')).toBeInTheDocument();
    expect(screen.queryByText(/drawn yet/i)).toBeNull();
  });

  it('the cast Table read’s Listen on a drawn, recorded book plays in the app’s reader (mode tableRead)', async () => {
    const { of } = app(2, ['app.context', 'reader.open']);
    await startAppBridge();
    renderTab(book(true), CAST_CAPS);
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    fireEvent.click(screen.getByRole('button', { name: /Listen/ }));
    await flush();
    expect(of('reader.open')).toEqual([expect.objectContaining({ comicId: COMIC, mode: 'tableRead', lang: 'en' })]);
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
  });

  it('the device’s Table read (the cast switched off) stays the web’s reading aloud', async () => {
    const { of } = app(2, ['app.context', 'reader.open']);
    await startAppBridge();
    renderTab(book());
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    expect(screen.getByTestId('immersive-reader')).toBeInTheDocument();
    expect(of('reader.open')).toHaveLength(0);
  });
});
