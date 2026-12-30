// The board moves by itself at two moments only, a plan being written and pages being drawn, and never takes a page away
// from somebody using it: words being typed on any page are still there when work lands somewhere else. Any other change
// keeps the page the person is on and puts a dot on the tab that changed, until they open it.
// The real hook and the real board, with synthetic work arriving on a fake stream.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StreamRequest, StudioEvent } from '../../shared/comic/events';
import type { DocOp } from '../../shared/comic/ops';
import { makeSampleDoc } from './conversation/testing/fixtures';

const api = vi.hoisted(() => ({ loadStudioProject: vi.fn(), streamStudio: vi.fn(), signStudioUrls: vi.fn(), cancelStudio: vi.fn() }));
vi.mock('./studioApi', async (original) => ({ ...(await original<typeof import('./studioApi')>()), ...api }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-follow' } }) }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));

import { BoardPane } from './board/BoardPane';
import { closeSubject, openSubject } from './board/openSubject';
import { followTab } from './studioReducer';
import type { StudioController, StudioTab } from './types';
import { useStudio } from './useStudio';

const T = 1_000_000;
const LATER = 21_000;
let now = T;
let sent: StreamRequest[] = [];
let emitTo: ((e: StudioEvent) => void) | null = null;
let studio: StudioController;
let rev = 5;

beforeEach(() => {
  now = T;
  rev = 5;
  sent = [];
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  api.loadStudioProject.mockResolvedValue({ doc: makeSampleDoc(), urls: {} });
  api.signStudioUrls.mockResolvedValue({});
  api.streamStudio.mockImplementation((_id: string, req: StreamRequest, onEvent: (e: StudioEvent) => void) => {
    sent.push(req);
    if (!JSON.stringify(req).includes('"patch"')) emitTo = onEvent;
    return new Promise<void>(() => undefined);
  });
});
afterEach(() => {
  cleanup();
  closeSubject();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const Host: React.FC = () => {
  studio = useStudio('proj_1');
  return (
    <>
      <div data-composer="wide">
        <textarea aria-label="Message the Director" />
      </div>
      {studio.doc && <BoardPane studio={studio} />}
    </>
  );
};
/** The board on `tab`, chosen long enough ago for the studio to follow its work again. */
const openOn = async (tab: StudioTab) => {
  render(<Host />);
  await waitFor(() => expect(studio.doc).not.toBeNull());
  act(() => studio.setTab(tab));
  act(() => void studio.act({ type: 'render_sheets' }));
  now += LATER;
};
/** The tabs with a dot. */
const changed = (): StudioTab[] => [...(studio.changedTabs ?? [])];
const work = (...ops: DocOp[]) => act(() => emitTo!({ type: 'ops', rev: (rev += 1), origin: 'director', ops } as StudioEvent));

const COVER_DRAWS: DocOp = { op: 'render', target: { kind: 'cover' }, patch: { status: 'queued' } };
const PAGE_DRAWS: DocOp = { op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'queued' } };
const SHEET_DRAWS: DocOp = { op: 'render', target: { kind: 'sheet', id: 'c_arjun' }, patch: { status: 'queued' } };

describe('the Cover page', () => {
  const changes: [string, DocOp[]][] = [
    ['the cover being drawn', [COVER_DRAWS]],
    ['the Director giving it new words', [{ op: 'cover', patch: { title: 'New name' } }]],
    ['an earlier version put back', [{ op: 'render_use', target: { kind: 'cover' }, path: 'u/x/p/cover-1.webp', at: T }]],
    ['the comic renamed', [{ op: 'cover', patch: { title: 'New name' } }, { op: 'brief', patch: { title: 'New name' } }]],
    ['a run that draws the pages with it', [COVER_DRAWS, PAGE_DRAWS]]
  ];
  it.each(changes)('%s leaves the person on it', async (_name, ops) => {
    await openOn('cover');
    work(...ops);
    expect(studio.tab).toBe('cover');
  });

  it('gets a dot when the cover changes elsewhere, except on Pages, which shows the cover too', async () => {
    await openOn('cast');
    work(COVER_DRAWS);
    expect(studio.tab).toBe('cast');
    expect(changed()).toEqual(['cover']);
    act(() => studio.setTab('pages'));
    expect(changed()).toEqual([]);
    now += LATER;
    work({ op: 'cover', patch: { tagline: 'One night only' } });
    expect(studio.tab).toBe('pages');
    expect(changed()).toEqual([]);
    // Seen on Pages, so it is not new on the way out either.
    act(() => studio.setTab('story'));
    expect(changed()).toEqual([]);
  });

  it('a batch that draws the pages and the cover is followed to Pages, where both are', () => {
    expect(followTab([PAGE_DRAWS, COVER_DRAWS], 'story')).toBe('pages');
    expect(followTab([COVER_DRAWS], 'story')).toBeNull();
    expect(followTab([COVER_DRAWS], 'pages')).toBeNull();
    // Work on the pages alone still leads there, from the Cover page too.
    expect(followTab([PAGE_DRAWS], 'cover')).toBe('pages');
  });
});

describe('what brings the board', () => {
  const drawn = { path: 'u/x/p/page-2.webp', source: 'generated' as const, at: T };
  it.each<[string, DocOp]>([
    ['a page waiting for its turn', PAGE_DRAWS],
    ['a page on its way', { op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'rendering' } }],
    ['a page with its new picture', { op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'ready', asset: drawn } }]
  ])('%s: to Pages', async (_name, op) => {
    await openOn('story');
    work(op);
    expect(studio.tab).toBe('pages');
    expect(changed()).toEqual([]);
  });

  it('a plan being written: to Pages from its first moment, and the plan that lands', async () => {
    await openOn('story');
    act(() => emitTo!({ type: 'plan_progress', id: 'pp_1', phase: 'outline', total: 3, done: 0 } as StudioEvent));
    expect(studio.tab).toBe('pages');
    expect(followTab([{ op: 'pages', pages: [] }], 'story')).toBe('pages');
  });

  it.each<[string, DocOp[], StudioTab[]]>([
    ['a person of the story and their drawing', [{ op: 'character', id: 'c_arjun', patch: { role: 'The driver' } }, SHEET_DRAWS], ['cast']],
    ['a new look', [{ op: 'style', patch: { name: 'Soft ink' } }], ['style']],
    ['looks being drawn to compare', [{ op: 'style_option', id: 'so_9', patch: { name: 'Dry brush' } }], ['style']],
    ['a line on a page put right', [{ op: 'page', id: 'pg_2', patch: { summary: 'The gate opens' } }], ['pages']],
    ['a page whose drawing did not work', [{ op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'failed' } }], ['pages']],
    ['an earlier picture of a page put back', [{ op: 'render_use', target: { kind: 'page', id: 'pg_2' }, path: 'u/x/p/page-2.webp', at: T }], ['pages']],
    ['one answer that changed two things', [{ op: 'character', id: 'c_arjun', patch: { role: 'The driver' } }, { op: 'style', patch: { name: 'Soft ink' } }], ['cast', 'style']],
    ['a message, a price, a setting', [{ op: 'settings', patch: {} }], []]
  ])('%s: the page stays, and the tab that changed gets the dot', async (_name, ops, tabs) => {
    await openOn('story');
    work(...ops);
    expect(studio.tab).toBe('story');
    expect(changed()).toEqual(tabs);
  });

  it('the dot is on the tab itself, read out with its name, and gone once it was open', async () => {
    await openOn('story');
    expect(document.querySelector('[data-tab-changed]')).toBeNull();
    work(SHEET_DRAWS);
    const cast = screen.getByRole('tab', { name: /^Cast.*, changed$/ });
    expect(cast.querySelector('[data-tab-changed]')).not.toBeNull();
    expect(document.querySelectorAll('[data-tab-changed]')).toHaveLength(1);
    fireEvent.click(cast);
    expect(studio.tab).toBe('cast');
    expect(document.querySelector('[data-tab-changed]')).toBeNull();
    // What lands while it is open is seen; only something newer than that brings the dot back.
    work({ op: 'character', id: 'c_arjun', patch: { role: 'The driver' } });
    act(() => studio.setTab('story'));
    expect(changed()).toEqual([]);
    work({ op: 'character', id: 'c_arjun', patch: { role: 'The pilot' } });
    expect(changed()).toEqual(['cast']);
  });

  it('two changes arriving together are both pointed out', async () => {
    await openOn('story');
    act(() => {
      emitTo!({ type: 'ops', rev: (rev += 1), origin: 'director', ops: [SHEET_DRAWS] } as StudioEvent);
      emitTo!({ type: 'ops', rev: (rev += 1), origin: 'director', ops: [{ op: 'style', patch: { name: 'Soft ink' } }] } as StudioEvent);
    });
    expect(changed().sort()).toEqual(['cast', 'style']);
  });

  it('the person’s own edit coming back is not news', async () => {
    await openOn('story');
    act(() => emitTo!({ type: 'ops', rev: (rev += 1), origin: 'user', ops: [{ op: 'character', id: 'c_arjun', patch: { role: 'The driver' } }] } as StudioEvent));
    expect(studio.tab).toBe('story');
    expect(changed()).toEqual([]);
  });

  it('pages drawn while the person is busy elsewhere wait as a dot', async () => {
    await openOn('story');
    act(() => studio.setTab('cast'));
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('cast');
    expect(changed()).toEqual(['pages']);
  });

  it('nobody is taken out of Read', async () => {
    await openOn('read');
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('read');
    expect(changed()).toEqual(['pages']);
  });
});

describe('words being typed', () => {
  const fields: [StudioTab, string][] = [
    ['story', 'Logline'],
    ['cast', 'Role'],
    ['style', 'How it is drawn'],
    ['cover', 'Tagline']
  ];
  it.each(fields)('on %s: work landing elsewhere waits, and leaving the field saves them', async (tab, label) => {
    await openOn(tab);
    if (tab === 'cast') act(() => openSubject({ kind: 'character', id: 'c_arjun' }));
    const field = (await screen.findAllByLabelText(label))[0] as HTMLInputElement;
    act(() => field.focus());
    fireEvent.input(field, { target: { value: 'Half a thought' } });
    now += LATER * 3;
    work(PAGE_DRAWS);
    expect(studio.tab).toBe(tab);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Half a thought');
    act(() => field.blur());
    await waitFor(() => expect(JSON.stringify(sent)).toContain('Half a thought'));
    // Between one field and the next nothing moves either; once they are done, the studio follows its work again.
    work(PAGE_DRAWS);
    expect(studio.tab).toBe(tab);
    now += LATER;
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('pages');
  });

  it('a note that was not added yet keeps its page, even with the cursor somewhere else', async () => {
    await openOn('story');
    const note = screen.getByLabelText('Add a note') as HTMLInputElement;
    act(() => note.focus());
    fireEvent.input(note, { target: { value: 'No gore' } });
    act(() => note.blur());
    now += LATER;
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('story');
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    now += LATER;
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('pages');
  });

  it('a plan starting waits too', async () => {
    await openOn('story');
    const field = screen.getByLabelText('Logline');
    act(() => field.focus());
    act(() => emitTo!({ type: 'plan_progress', id: 'pp_1', phase: 'outline', total: 3, done: 0 } as StudioEvent));
    expect(studio.tab).toBe('story');
  });

  it('typing to the Director never holds the board back', async () => {
    await openOn('story');
    const box = screen.getByLabelText('Message the Director');
    act(() => box.focus());
    fireEvent.input(box, { target: { value: 'Draw Arjun next' } });
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('pages');
  });
});

describe('a sheet open over the board', () => {
  const sheet = (inner = '') => {
    const el = document.createElement('div');
    el.setAttribute('role', 'dialog');
    el.innerHTML = inner;
    document.body.appendChild(el);
    return el;
  };
  it('stays open: the page under it does not change until it closes', async () => {
    await openOn('style');
    const el = sheet();
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('style');
    el.remove();
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('pages');
  });
  it('the sheet for asking the Director does not hold it: the answer shows behind it', async () => {
    await openOn('style');
    const el = sheet('<div data-composer="sheet"></div>');
    work(PAGE_DRAWS);
    expect(studio.tab).toBe('pages');
    el.remove();
  });
});
