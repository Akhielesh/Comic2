// The cast Table read in the Read tab (TR-1, owner decision 23): the entry opens its sheet; Listen plays the cast's
// recording of the whole script (the plan reader while a planned page is still to draw); plain "Read the plan" stays the
// device's reading with no flags; "Do these lines again" works on the edition on screen and keeps the flags when it is
// refused; with no voice key the sheet offers only the free reading; young and simple creators read plain words.
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { tableReadStatus } from '../../../shared/comic/tableRead';
import { ReaderTab } from './ReaderTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { resetSpeechForTests } from '../../../services/speech';
import { pageImageCache } from '../immersive/pageImageCache';
import { TABLE_READ_COPY } from '../tableRead/TableReadSheet';

type Utterance = { text: string; onend?: () => void };
const spoken: Utterance[] = [];
type FakeAudio = { src: string; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> };
const audios: FakeAudio[] = [];

// The plan reader loads on its own (React.lazy): load it once up front so each test waits only for its render.
beforeAll(async () => {
  await import('../confidence/StoryboardReader');
}, 30_000);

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
    speak: vi.fn((u: Utterance) => spoken.push(u)),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('Audio', class {
    src = '';
    playbackRate = 1;
    volume = 1;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
    constructor() {
      audios.push(this as unknown as FakeAudio);
    }
  });
  spoken.length = 0;
  audios.length = 0;
  resetSpeechForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

const CAST_CAPS: StudioCaps = { ...DEFAULT_CAPS, tableRead: true, tableReadKey: true };

/** The sample book (page 1 and 5 drawn, the rest only planned) with every line of its script recorded by the cast. */
const recordedDoc = (mutate?: (d: ComicDoc) => void): ComicDoc => {
  const doc = makeSampleDoc(mutate);
  const status = tableReadStatus(doc);
  doc.tableRead = {
    cast: {},
    editions: { en: { clips: Object.fromEntries(status.script.map((l) => [l.key, { hash: status.hashes[l.key], path: `u/u1/p/${doc.id}/audio/${l.key}.wav`, ms: 900, at: 1 }])) } }
  };
  return doc;
};

const renderTab = (doc: ComicDoc, overrides: Parameters<typeof makeStudio>[1] = {}) => {
  const studio = makeStudio(doc, { caps: CAST_CAPS, ...overrides });
  render(
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={studio} doc={doc} />
    </FormFactorProvider>
  );
  return studio;
};
const note = () => screen.queryByTestId('reader-hud-note')?.textContent ?? '';
const flagStrip = () => screen.getByTestId('table-read-flags');

describe('ReaderTab: the cast Table read', () => {
  it('Listen on a partly drawn book plays the whole recorded script in the plan reader, with Flag this line', async () => {
    renderTab(recordedDoc());
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('ready');
    fireEvent.click(screen.getByRole('button', { name: /Listen/ }));
    const reader = await screen.findByTestId('immersive-reader', {}, { timeout: 8000 });
    // The plan reader (every planned page, drawn or not), not the normal reader that holds only the drawn pages.
    expect(note()).toMatch(/^Storyboard/);
    expect(within(reader).getByTestId('narration-flag')).toBeInTheDocument();
    // The cast's recording plays (never the device's voice for a recorded line).
    await vi.waitFor(() => expect(audios.some((a) => /\/audio\/.+\.wav$/.test(a.src))).toBe(true));
    expect(spoken.filter((u) => u.text.trim())).toHaveLength(0);
  });

  it('plain "Read the plan" stays the device’s reading: no Flag this line, no recording', async () => {
    renderTab(recordedDoc());
    fireEvent.click(screen.getByRole('button', { name: 'Read the plan' }));
    const reader = await screen.findByTestId('immersive-reader', {}, { timeout: 8000 });
    expect(note()).toMatch(/^Storyboard/);
    fireEvent.click(within(reader).getByTestId('reader-hud-read-to-me'));
    expect(within(reader).getByTestId('narration-bar')).toBeInTheDocument();
    expect(within(reader).queryByTestId('narration-flag')).toBeNull();
    expect(audios.filter((a) => /\/audio\/.+\.wav$/.test(a.src))).toHaveLength(0);
  });

  it('"Do this line again" refused (no credit left): the flag stays, with the reason on the strip', async () => {
    window.localStorage.setItem('comicstudio.tableRead.v1.' + makeSampleDoc().id, JSON.stringify([{ lineId: 'pg_1_l1', pageId: 'pg_1', at: 1 }]));
    const act = vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: false, refused: true, error: 'Not enough of your usage is left to record that line again.' }));
    renderTab(recordedDoc(), { act });
    fireEvent.click(within(flagStrip()).getByRole('button', { name: /Do this line again/ }));
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'table_read_redo', keys: ['pg_1_l1'] }));
    expect(await screen.findByTestId('table-read-redo-problem')).toHaveTextContent('Not enough of your usage is left to record that line again.');
    expect(flagStrip()).toHaveTextContent('1 line flagged in your Table read');
    expect(window.localStorage.getItem('comicstudio.tableRead.v1.' + makeSampleDoc().id)).toContain('pg_1_l1');
  });

  /** The same book once the cast recorded `key` again (a new take: a later `at`). */
  const retaken = (key: string) => {
    const doc = recordedDoc();
    const clips = doc.tableRead!.editions.en.clips;
    clips[key] = { ...clips[key], path: `u/u1/p/${doc.id}/audio/${key}-2.wav`, at: 2 };
    return doc;
  };
  const tab = (doc: ComicDoc, studio: ReturnType<typeof makeStudio>) => (
    <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
      <ReaderTab studio={studio} doc={doc} />
    </FormFactorProvider>
  );

  it('"Do this line again" that ran lets its flag go once the comic shows the new take; it asks with the take it replaces', async () => {
    window.localStorage.setItem('comicstudio.tableRead.v1.' + makeSampleDoc().id, JSON.stringify([{ lineId: 'pg_1_l1', pageId: 'pg_1', at: 1 }]));
    const act = vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false }));
    const studio = makeStudio(recordedDoc(), { caps: CAST_CAPS, act });
    const { rerender } = render(tab(recordedDoc(), studio));
    fireEvent.click(within(flagStrip()).getByRole('button', { name: /Do this line again/ }));
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'table_read_redo', keys: ['pg_1_l1'], takes: { pg_1_l1: 1 } }));
    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    rerender(tab(retaken('pg_1_l1'), studio));
    await vi.waitFor(() => expect(screen.queryByTestId('table-read-flags')).toBeNull());
    expect(window.localStorage.getItem('comicstudio.tableRead.v1.' + makeSampleDoc().id)).toBeNull();
  });

  it('a dropped connection during "Do this line again" is no problem: no line on the strip, and once the catch-up shows the new take the flag leaves, so it is never offered (or paid for) twice', async () => {
    window.localStorage.setItem('comicstudio.tableRead.v1.' + makeSampleDoc().id, JSON.stringify([{ lineId: 'pg_1_l1', pageId: 'pg_1', at: 1 }]));
    const lostCopy = 'The connection dropped before the studio answered, so this may have gone through. Your comic will show it in a moment.';
    const act = vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: true, lost: true, error: lostCopy }));
    const studio = makeStudio(recordedDoc(), { caps: CAST_CAPS, act });
    const { rerender } = render(tab(recordedDoc(), studio));
    fireEvent.click(within(flagStrip()).getByRole('button', { name: /Do this line again/ }));
    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(within(flagStrip()).getByRole('button', { name: /Do this line again/ })).not.toBeDisabled());
    expect(screen.queryByTestId('table-read-redo-problem')).toBeNull();
    // The flag remembers the take its redo replaces.
    expect(JSON.parse(window.localStorage.getItem('comicstudio.tableRead.v1.' + makeSampleDoc().id) ?? '[]')).toEqual([expect.objectContaining({ lineId: 'pg_1_l1', take: 1 })]);
    rerender(tab(retaken('pg_1_l1'), studio));
    await vi.waitFor(() => expect(screen.queryByTestId('table-read-flags')).toBeNull());
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('a redo that ran but could not record a line keeps that flag (offered again)', async () => {
    window.localStorage.setItem('comicstudio.tableRead.v1.' + makeSampleDoc().id, JSON.stringify([{ lineId: 'pg_1_l1', pageId: 'pg_1', at: 1 }]));
    const act = vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false }));
    renderTab(recordedDoc(), { act });
    fireEvent.click(within(flagStrip()).getByRole('button', { name: /Do this line again/ }));
    await vi.waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    // The comic shows no new take for it: the flag and its offer stay.
    expect(flagStrip()).toHaveTextContent('1 line flagged in your Table read');
    expect(within(flagStrip()).getByRole('button', { name: /Do this line again/ })).toBeInTheDocument();
  });

  it('only the lines flagged in the edition on screen are offered again', () => {
    // Flagged while reading the Spanish edition; the English edition is on screen.
    window.localStorage.setItem('comicstudio.tableRead.v1.' + makeSampleDoc().id, JSON.stringify([{ lineId: 'pg_1_l1', pageId: 'pg_1', at: 1, lang: 'es' }]));
    const act = vi.fn();
    renderTab(
      recordedDoc((d) => {
        d.i18n = { editions: { es: { lang: 'es', lines: { pg_1_l1: { text: 'Delhi antigua. Antes del calor.', status: 'reviewed', sourceHash: 'h', at: 0 } }, balloons: {}, register: 'everyday' } }, glossary: [] };
      }),
      { act }
    );
    expect(flagStrip()).toHaveTextContent('1 line flagged in your Table read');
    expect(within(flagStrip()).queryByRole('button', { name: /again/ })).toBeNull();
    expect(act).not.toHaveBeenCalled();
  });

  it('with no voice key, the sheet offers nothing paid and the free reading on this device, with Flag this line', async () => {
    const act = vi.fn();
    renderTab(makeSampleDoc(), { act, caps: { ...CAST_CAPS, tableReadKey: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Table read' }));
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('no_key');
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: TABLE_READ_COPY.readHere }));
    const reader = await screen.findByTestId('immersive-reader', {}, { timeout: 8000 });
    expect(within(reader).getByTestId('narration-flag')).toBeInTheDocument();
    await vi.waitFor(() => expect(spoken.filter((u) => u.text.trim()).length).toBeGreaterThan(0));
    expect(act).not.toHaveBeenCalled();
  });

  it('Reader look: "Readers hear the cast" is the owner’s switch, off by default; turning it on stores it (only with the cast Table read on)', () => {
    const patch = vi.fn(async () => undefined);
    renderTab(recordedDoc(), { patch });
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    const sw = screen.getByRole('switch', { name: /Readers hear the cast/ });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(patch).toHaveBeenCalledWith([{ op: 'reader', patch: { castAudio: true } }], expect.objectContaining({ label: 'Let readers hear the cast' }));
  });

  it('Reader look: with the cast Table read switched off, there is no "Readers hear the cast"', () => {
    renderTab(recordedDoc(), { caps: { ...CAST_CAPS, tableRead: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
    expect(screen.queryByRole('switch', { name: /Readers hear the cast/ })).toBeNull();
  });

  it('young and simple creators see the entry in plain words', () => {
    renderTab(makeSampleDoc(), { caps: { ...CAST_CAPS, simple: true, youngCreator: true } });
    const entry = screen.getByRole('button', { name: 'Hear your story' });
    expect(entry).toHaveAttribute('title', 'Hear your story read by a cast of voices');
    expect(screen.queryByRole('button', { name: 'Table read' })).toBeNull();
  });
});
