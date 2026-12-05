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
import { resetSpeechForTests } from '../../../services/speech';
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
