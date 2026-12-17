// The Table read sheet (TR-1, owner decision 23): the cast and the cost, and nothing made until Approve. A governed
// person never sees $; Approve sends the price it showed.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { NO_KEY_GOVERNED, NO_KEY_OWN, tableReadStatus } from '../../../shared/comic/tableRead';
import type { StudioController } from '../types';
import { TABLE_READ_COPY, TableReadSheet } from './TableReadSheet';
import { clipLookup, redoQuote, tableReadView } from './tableReadModel';

afterEach(cleanup);

const doc = (): ComicDoc => {
  const d = createEmptyDoc('tr-sheet', 'Pond Days');
  d.cast = [{ id: 'ch_mira', name: 'Mira', tier: 'lead', look: { summary: 'A little girl duckling' }, refs: [], sheet: emptyRender() }];
  d.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: '',
      panels: [{ id: 'pn_1', n: 1, size: 'medium', shot: 'medium', action: '', castIds: [], lines: [{ id: 'l1', kind: 'speech', speakerId: 'ch_mira', text: 'Wait for me!' }] }],
      render: emptyRender(),
      balloons: []
    } as unknown as Page
  ];
  d.planStatus = 'approved';
  return d;
};

type Outcome = { ok: boolean; gated: boolean; aborted?: boolean; retryable?: boolean; error?: string; refused?: boolean; lost?: boolean };
const studioWith = (governed: boolean, opts: { outcome?: Outcome; caps?: Record<string, unknown> } = {}) => {
  const act = vi.fn(async (_action: unknown) => ({ aborted: false, retryable: false, ...(opts.outcome ?? { ok: true, gated: false }) }));
  const caps = { ...DEFAULT_CAPS, tableRead: true, tableReadKey: true, byok: !governed, ...(governed ? { usage: { governed: true, pctPerStandardPage: 2 } } : {}), ...opts.caps };
  return { studio: { act, caps, byok: !governed, urlFor: () => undefined } as unknown as StudioController, act };
};

describe('TableReadSheet', () => {
  it('offers the cast with words for each voice, the length and the cost; Approve sends the price shown', () => {
    const { studio, act } = studioWith(false);
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('offer');
    expect(screen.getByTestId('table-read-cast').textContent).toMatch(/Narrator — warm, calm/);
    expect(screen.getByTestId('table-read-cast').textContent).toMatch(/Mira — /);
    expect(screen.getByTestId('table-read-summary').textContent).toMatch(/2 lines · under a minute · 2 voices/);
    expect(act).not.toHaveBeenCalled();
    const approve = screen.getByRole('button', { name: /Approve/ });
    expect(approve.textContent).toMatch(/\$/);
    fireEvent.click(approve);
    const quoted = tableReadView(doc(), 'en', { byok: true }).usd;
    expect(act).toHaveBeenCalledWith({ type: 'table_read', lang: 'en', quotedUsd: quoted });
  });

  it('a governed person sees a share of their usage, never $', () => {
    const { studio } = studioWith(true);
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    const text = screen.getByTestId('table-read-sheet').textContent ?? '';
    expect(text).not.toMatch(/\$|cents?/);
  });

  it('picking another voice is free and goes to the server as a voice pick', () => {
    const { studio, act } = studioWith(false);
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    const select = screen.getByTestId('table-read-voice-ch_mira') as HTMLSelectElement;
    const other = Array.from(select.options).find((o) => o.value !== select.value)!.value;
    fireEvent.change(select, { target: { value: other } });
    expect(act).toHaveBeenCalledWith({ type: 'table_read_voice', id: 'ch_mira', voice: other });
  });

  it('a recording under way shows its count and Stop; a recorded one offers Listen', () => {
    const d = doc();
    d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 3, done: 1, failed: 0, leaseUntil: Date.now() + 60_000 } } } };
    const { studio } = studioWith(false);
    const { rerender } = render(<TableReadSheet studio={studio} doc={d} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.getByTestId('table-read-recording').textContent).toMatch(/1 of 3 lines/);
    const s = tableReadStatus(doc());
    const done = doc();
    done.tableRead = { cast: {}, editions: { en: { clips: Object.fromEntries(s.script.map((l) => [l.key, { hash: s.hashes[l.key], path: `u/u/p/tr-sheet/audio/${l.key}.wav`, ms: 900, at: 1 }])) } } };
    const listen = vi.fn();
    rerender(<TableReadSheet studio={studio} doc={done} lang="en" open onClose={() => undefined} onListen={listen} />);
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('ready');
    fireEvent.click(screen.getByRole('button', { name: /Listen/ }));
    expect(listen).toHaveBeenCalled();
  });
});

describe('TableReadSheet: what a tap comes back with', () => {
  it('a refusal (not enough credit, no voice key) shows in one line on the sheet', async () => {
    const { studio } = studioWith(true, { outcome: { ok: false, gated: false, refused: true, error: 'Not enough of your usage is left for this step.' } });
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    expect(await screen.findByTestId('table-read-problem')).toHaveTextContent('Not enough of your usage is left for this step.');
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('offer');
  });

  it('a spend that waits for an approval in the chat says so on the sheet', async () => {
    const { studio } = studioWith(false, { outcome: { ok: true, gated: true } });
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    expect(await screen.findByTestId('table-read-problem')).toHaveTextContent(TABLE_READ_COPY.gated);
  });

  it('a dropped connection is no problem: no line on the sheet, recording or not (the doc shows what became of it)', async () => {
    const lost = 'The connection dropped before the studio answered, so this may have gone through. Your comic will show it in a moment.';
    const { studio } = studioWith(false, { outcome: { ok: false, gated: false, aborted: false, retryable: true, lost: true, error: lost } });
    const { rerender } = render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: /Approve/ })).not.toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByTestId('table-read-problem')).toBeNull();
    // The catch-up shows the run on the server: the count, and still no problem line.
    const d = doc();
    d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 2, done: 1, failed: 0, leaseUntil: Date.now() + 60_000 } } } };
    rerender(<TableReadSheet studio={studio} doc={d} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.getByTestId('table-read-recording').textContent).toMatch(/1 of 2 lines/);
    expect(screen.queryByTestId('table-read-problem')).toBeNull();
    // Stop whose answer the connection lost: no problem either, and Stop can be tapped again.
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await vi.waitFor(() => expect(screen.queryByText(TABLE_READ_COPY.stopping)).toBeNull());
    expect(screen.queryByTestId('table-read-problem')).toBeNull();
  });

  it('a reason belongs to the state it was said in: the sheet moving on lets it go', async () => {
    const { studio } = studioWith(false, { outcome: { ok: true, gated: true } });
    const { rerender } = render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    expect(await screen.findByTestId('table-read-problem')).toHaveTextContent(TABLE_READ_COPY.gated);
    // Approved in the chat: it records now, and "waits for your approval" no longer stands.
    const d = doc();
    d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 2, done: 0, failed: 0, leaseUntil: Date.now() + 60_000 } } } };
    rerender(<TableReadSheet studio={studio} doc={d} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.queryByTestId('table-read-problem')).toBeNull();
  });

  it('closed, the sheet works out nothing and shows nothing; open, it shows the offer', () => {
    const { studio } = studioWith(false);
    const { rerender } = render(<TableReadSheet studio={studio} doc={doc()} lang="en" open={false} onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.queryByTestId('table-read-sheet')).toBeNull();
    rerender(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('offer');
  });

  it('quotes with the voice model the server records with, so the quote binds', () => {
    const model = 'gemini-unknown-tts';
    const { studio, act } = studioWith(false, { caps: { tableReadModel: model } });
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    const atModel = tableReadView(doc(), 'en', { byok: true, model }).usd;
    expect(atModel).toBeGreaterThan(tableReadView(doc(), 'en', { byok: true }).usd);
    expect(act).toHaveBeenCalledWith({ type: 'table_read', lang: 'en', quotedUsd: atModel });
  });

  it('Stop stops only the recording (never the session-wide cancel)', async () => {
    const d = doc();
    d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 3, done: 1, failed: 0, leaseUntil: Date.now() + 60_000 } } } };
    const { studio, act } = studioWith(false);
    render(<TableReadSheet studio={studio} doc={d} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(act).toHaveBeenCalledWith({ type: 'table_read_stop' });
    expect(act).not.toHaveBeenCalledWith({ type: 'cancel' });
    expect(await screen.findByText(TABLE_READ_COPY.stopping)).toBeInTheDocument();
  });
});

describe('TableReadSheet: nothing can record for this person', () => {
  it('says why in one line, offers nothing paid, and keeps the free reading on this device', () => {
    const { studio, act } = studioWith(true, { caps: { tableReadKey: false } });
    const listen = vi.fn();
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={listen} deviceVoice />);
    expect(screen.getByTestId('table-read-sheet').getAttribute('data-state')).toBe('no_key');
    expect(screen.getByTestId('table-read-no-key')).toHaveTextContent(NO_KEY_GOVERNED);
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.getByTestId('table-read-sheet').textContent).not.toMatch(/\$|cents?/);
    fireEvent.click(screen.getByRole('button', { name: TABLE_READ_COPY.readHere }));
    expect(listen).toHaveBeenCalled();
    expect(act).not.toHaveBeenCalled();
  });

  it('an own-key person is told to add a Gemini key; a device with no voice offers no reading button', () => {
    const { studio } = studioWith(false, { caps: { tableReadKey: false } });
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} />);
    expect(screen.getByTestId('table-read-no-key')).toHaveTextContent(NO_KEY_OWN);
    expect(screen.queryByRole('button', { name: TABLE_READ_COPY.readHere })).toBeNull();
  });

  it('young and simple creators read plain words', () => {
    const { studio } = studioWith(true);
    render(<TableReadSheet studio={studio} doc={doc()} lang="en" open onClose={() => undefined} onListen={() => undefined} simple />);
    expect(screen.getAllByText(TABLE_READ_COPY.titleSimple).length).toBeGreaterThan(0);
    expect(screen.getByText(TABLE_READ_COPY.introSimple)).toBeInTheDocument();
  });
});

describe('tableReadModel', () => {
  it('finds recordings without signing, asks for one line’s link at a time (pending until it comes), and redoes only recorded lines', () => {
    const d = doc();
    const s = tableReadStatus(d);
    d.tableRead = { cast: {}, editions: { en: { clips: { l1: { hash: s.hashes.l1, path: 'u/u/p/tr-sheet/audio/l1.wav', ms: 900, at: 1 }, title: { hash: 'deadbeef', path: 'u/u/p/tr-sheet/audio/t.wav', ms: 900, at: 1 } } } } };
    const status = tableReadStatus(d);
    const line = { id: '1:l1', itemIndex: 1, lineId: 'l1', kind: 'speech' as const, text: 'Wait for me!' };
    const title = { id: '0:title', itemIndex: 0, kind: 'title' as const, text: 'Pond Days' };
    // Finding the recordings asks for no link; only the line about to play asks for its own.
    const asked: string[] = [];
    const none = clipLookup(d, status, (p) => (asked.push(String(p)), undefined));
    expect(none.has(line)).toBe(true);
    expect(none.has(title)).toBe(false);
    expect(asked).toEqual([]);
    // Not signed yet (or its link ran out): pending, never "no recording" (the narrator waits for it).
    expect(none.clipFor(line)).toEqual({ key: 'u/u/p/tr-sheet/audio/l1.wav', pending: true });
    expect(asked).toEqual(['u/u/p/tr-sheet/audio/l1.wav']);
    const signed = clipLookup(d, status, (p) => `https://signed/${String(p)}`);
    expect(signed.clipFor(line)?.url).toBe('https://signed/u/u/p/tr-sheet/audio/l1.wav');
    // The title's recording is out of date: the device reads it.
    expect(signed.clipFor(title)).toBeUndefined();
    // A recording the signer gave up on is no recording: the device reads that line.
    expect(clipLookup(d, status, () => undefined, () => true).clipFor(line)).toBeUndefined();
    expect(redoQuote(d, status, ['l1', 'nope', 'tagline'], false).keys).toEqual(['l1']);
  });
});
