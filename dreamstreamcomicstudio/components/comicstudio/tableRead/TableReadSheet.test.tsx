// The Table read sheet (TR-1, owner decision 23): the cast and the cost, and nothing made until Approve. A governed
// person never sees $; Approve sends the price it showed.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { tableReadStatus } from '../../../shared/comic/tableRead';
import type { StudioController } from '../types';
import { TableReadSheet } from './TableReadSheet';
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

const studioWith = (governed: boolean) => {
  const act = vi.fn(async () => ({ ok: true, gated: false }));
  const caps = { ...DEFAULT_CAPS, tableRead: true, byok: !governed, ...(governed ? { usage: { governed: true, pctPerStandardPage: 2 } } : {}) };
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

describe('tableReadModel', () => {
  it('plays only current recordings, waits while none is signed, and redoes only recorded lines', () => {
    const d = doc();
    const s = tableReadStatus(d);
    d.tableRead = { cast: {}, editions: { en: { clips: { l1: { hash: s.hashes.l1, path: 'u/u/p/tr-sheet/audio/l1.wav', ms: 900, at: 1 }, title: { hash: 'deadbeef', path: 'u/u/p/tr-sheet/audio/t.wav', ms: 900, at: 1 } } } } };
    const status = tableReadStatus(d);
    const none = clipLookup(d, status, () => undefined);
    expect(none.pending).toBe(true);
    const signed = clipLookup(d, status, (p) => `https://signed/${String(p)}`);
    expect(signed.pending).toBe(false);
    expect(signed.clipFor({ id: '1:l1', itemIndex: 1, lineId: 'l1', kind: 'speech', text: 'Wait for me!' })?.url).toBe('https://signed/u/u/p/tr-sheet/audio/l1.wav');
    // The title's recording is out of date: the device reads it.
    expect(signed.clipFor({ id: '0:title', itemIndex: 0, kind: 'title', text: 'Pond Days' })).toBeUndefined();
    expect(redoQuote(d, 'en', ['l1', 'nope', 'tagline'], false).keys).toEqual(['l1']);
  });
});
