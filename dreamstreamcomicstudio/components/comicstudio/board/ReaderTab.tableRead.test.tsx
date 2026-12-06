// Table read (fn-readaloud): the owner's Read view offers "Table read" only when this device has a voice for the
// edition. It opens the book reading aloud with "Flag this line"; the flags wait under the reader ("1 line flagged")
// until the owner puts them in the message box for the Director (never sent by itself) or clears them.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ReaderTab } from './ReaderTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { COMPOSE_EVENT, type ComposeRequest } from '../conversation/composerBus';
import { resetSpeechForTests, unlockSpeech } from '../../../services/speech';
import { teluguEdition } from '../export/__fixtures__/books';
import { pageImageCache } from '../immersive/pageImageCache';

type Utterance = { text: string; volume?: number; onend?: () => void };
const spoken: Utterance[] = [];
let voices: unknown[] = [];
const synth = {
  getVoices: () => voices,
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  voices = [{ name: 'Ava', lang: 'en-US', localService: true, default: true }];
  spoken.length = 0;
  resetSpeechForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

const renderTab = (doc = makeSampleDoc()) =>
  render(
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={makeStudio(doc)} doc={doc} />
    </FormFactorProvider>
  );

describe('ReaderTab: Table read', () => {
  it('is not offered without a voice for the edition', () => {
    voices = [{ name: 'Cloud', lang: 'en-US', localService: false }];
    renderTab();
    expect(screen.queryByRole('button', { name: 'Table read' })).toBeNull();
  });

  it('reads the book aloud with "Flag this line"; the flags wait under the reader and go to the message box', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    const reader = screen.getByTestId('immersive-reader');
    // Straight into the book (no cover intro), reading aloud: the tap unlocked speech, then the first line.
    expect(within(reader).getByTestId('narration-bar')).toHaveAttribute('data-status', 'playing');
    expect(spoken.filter((u) => u.text.trim()).map((u) => u.text)).toEqual(['Old Delhi. Before the heat.']);
    fireEvent.click(within(reader).getByTestId('narration-flag'));
    expect(within(reader).getByTestId('narration-flag')).toHaveAttribute('aria-pressed', 'true');
    // The strip under the reader counts it (and survives a reload: kept on this device).
    expect(screen.getByTestId('table-read-flags')).toHaveTextContent('1 line flagged in your Table read');
    expect(window.localStorage.getItem(`comicstudio.tableRead.v1.${makeSampleDoc().id}`)).toContain('pg_1_l1');

    const composed: ComposeRequest[] = [];
    const listen = (e: Event) => composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, listen);
    fireEvent.click(within(screen.getByTestId('table-read-flags')).getByRole('button', { name: 'Send to the Director' }));
    window.removeEventListener(COMPOSE_EVENT, listen);
    expect(composed).toHaveLength(1);
    expect(composed[0].focus).toBe(true);
    expect(composed[0].text).toContain('- Page 1, panel 1, caption: “Old Delhi. Before the heat.”');
    // Put in the message box, not sent: the owner sends it.
    expect(screen.queryByTestId('table-read-flags')).toBeNull();
  });

  it('a long sitting goes 20 lines at a time: Send puts the first 20 in the message box, the rest stay flagged', () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].panels[0].lines.push(...['x1', 'x2', 'x3'].map((id) => ({ id, kind: 'caption' as const, text: `More ${id}` })));
    });
    const ids = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines.map((l) => ({ lineId: l.id, pageId: p.id, at: 1 })))).slice(0, 21);
    expect(ids).toHaveLength(21);
    window.localStorage.setItem(`comicstudio.tableRead.v1.${doc.id}`, JSON.stringify(ids));
    renderTab(doc);
    expect(screen.getByTestId('table-read-flags')).toHaveTextContent('21 lines flagged in your Table read');
    const composed: ComposeRequest[] = [];
    const listen = (e: Event) => composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, listen);
    fireEvent.click(within(screen.getByTestId('table-read-flags')).getByRole('button', { name: 'Send to the Director' }));
    expect(composed[0].text.split('\n')).toHaveLength(21);
    expect(screen.getByTestId('table-read-flags')).toHaveTextContent('1 line flagged in your Table read');
    fireEvent.click(within(screen.getByTestId('table-read-flags')).getByRole('button', { name: 'Send to the Director' }));
    window.removeEventListener(COMPOSE_EVENT, listen);
    expect(composed).toHaveLength(2);
    expect(composed[1].text.split('\n')).toHaveLength(2);
    expect(screen.queryByTestId('table-read-flags')).toBeNull();
  });

  it('a Table read of a translated edition quotes the words the owner heard, and names the edition', () => {
    voices = [{ name: 'Ava', lang: 'en-US', localService: true, default: true }, { name: 'Lucía', lang: 'es-ES', localService: true }];
    const doc = makeSampleDoc((d) => {
      d.i18n = {
        editions: { es: { lang: 'es', lines: { pg_1_l1: { text: 'Delhi antigua. Antes del calor.', status: 'reviewed', sourceHash: 'h', at: 0 } }, balloons: {}, register: 'everyday' } },
        glossary: []
      };
    });
    renderTab(doc);
    // A draft edition (the studio offers those too).
    fireEvent.click(screen.getByRole('radio', { name: /^Español/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    expect(spoken.filter((u) => u.text.trim()).map((u) => u.text)).toEqual(['Delhi antigua. Antes del calor.']);
    fireEvent.click(screen.getByTestId('narration-flag'));
    const composed: ComposeRequest[] = [];
    const listen = (e: Event) => composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, listen);
    fireEvent.click(within(screen.getByTestId('table-read-flags')).getByRole('button', { name: 'Send to the Director' }));
    window.removeEventListener(COMPOSE_EVENT, listen);
    expect(composed[0].text).toContain('in the Spanish edition');
    expect(composed[0].text).toContain('- Page 1, panel 1, caption: “Delhi antigua. Antes del calor.”');
  });

  it('Clear drops the flags; the plain full-screen reader has no flag', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    fireEvent.click(screen.getByTestId('narration-flag'));
    fireEvent.click(within(screen.getByTestId('table-read-flags')).getByRole('button', { name: 'Clear' }));
    expect(screen.queryByTestId('table-read-flags')).toBeNull();
    fireEvent.click(screen.getByTestId('narration-stop'));
  });

  it('"Read full screen" opens the reader without Table read', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Read full screen' }));
    expect(screen.getByTestId('immersive-reader')).toBeInTheDocument();
    expect(screen.queryByTestId('narration-bar')).toBeNull();
    fireEvent.click(screen.getByTestId('reader-hud-read-to-me'));
    expect(screen.getByTestId('narration-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('narration-flag')).toBeNull();
  });
});

describe('ReaderTab: Read to me on an edition this device cannot voice', () => {
  const withTelugu = () =>
    makeSampleDoc((d) => {
      d.i18n = { editions: { te: teluguEdition() }, glossary: [] };
    });
  const tab = (studio: ReturnType<typeof makeStudio>, doc: ReturnType<typeof makeSampleDoc>) => (
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={studio} doc={doc} />
    </FormFactorProvider>
  );
  const pickTelugu = () => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Reading language' })).getByRole('radio', { name: /తెలుగు/ }));

  it('opens the book in its own language and reads it aloud, as the chip promised', () => {
    // English voices only: the done chip checked the comic's own language (English) and offered Read to me.
    const doc = withTelugu();
    const studio = makeStudio(doc);
    const { rerender } = render(tab(studio, doc));
    pickTelugu();
    expect(within(screen.getByRole('radiogroup', { name: 'Reading language' })).getByRole('radio', { name: /తెలుగు/ })).toHaveAttribute('aria-checked', 'true');
    // The chip's tap (useStudio's open_reader readAloud) unlocks speech, then asks the Read tab.
    unlockSpeech();
    rerender(tab({ ...studio, readerRequest: { seq: 1, immersive: true, guided: false, readAloud: true } }, doc));
    const reader = screen.getByTestId('immersive-reader');
    expect(within(reader).getByTestId('narration-bar')).toHaveAttribute('data-status', 'playing');
    expect(spoken.filter((u) => u.text.trim()).map((u) => u.text)).toEqual(['Old Delhi. Before the heat.']);
  });

  it('an edition the device can voice stays the one read aloud', () => {
    voices = [
      { name: 'Ava', lang: 'en-US', localService: true, default: true },
      { name: 'Geeta', lang: 'te-IN', localService: true }
    ];
    const doc = withTelugu();
    const studio = makeStudio(doc);
    const { rerender } = render(tab(studio, doc));
    pickTelugu();
    unlockSpeech();
    rerender(tab({ ...studio, readerRequest: { seq: 2, immersive: true, guided: false, readAloud: true } }, doc));
    const reader = screen.getByTestId('immersive-reader');
    expect(within(reader).getByTestId('narration-bar')).toHaveAttribute('data-status', 'playing');
    const said = spoken.filter((u) => u.text.trim()).map((u) => u.text);
    expect(said).toHaveLength(1);
    expect(said[0]).not.toBe('Old Delhi. Before the heat.');
  });
});
