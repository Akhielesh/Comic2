// The studio follows its own work from page to page, and never takes a page away from somebody using it: a change to the
// cover leaves nobody's Cover page, and words being typed on any page are still there when work lands somewhere else.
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

  it('is where a change to the cover is followed to, except from Pages, which shows the cover too', async () => {
    await openOn('cast');
    work(COVER_DRAWS);
    expect(studio.tab).toBe('cover');
    act(() => studio.setTab('pages'));
    now += LATER;
    work({ op: 'cover', patch: { tagline: 'One night only' } });
    expect(studio.tab).toBe('pages');
  });

  it('a batch that changed the pages and the cover is followed to Pages, where both are', () => {
    expect(followTab([PAGE_DRAWS, COVER_DRAWS], 'story')).toBe('pages');
    expect(followTab([COVER_DRAWS], 'story')).toBe('cover');
    expect(followTab([COVER_DRAWS], 'pages')).toBeNull();
    // Work on the pages alone still leads there, from the Cover page too.
    expect(followTab([PAGE_DRAWS], 'cover')).toBe('pages');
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
    work(tab === 'cast' ? PAGE_DRAWS : SHEET_DRAWS);
    expect(studio.tab).toBe(tab);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Half a thought');
    act(() => field.blur());
    await waitFor(() => expect(JSON.stringify(sent)).toContain('Half a thought'));
    // Between one field and the next nothing moves either; once they are done, the studio follows its work again.
    work(tab === 'cast' ? PAGE_DRAWS : SHEET_DRAWS);
    expect(studio.tab).toBe(tab);
    now += LATER;
    work(tab === 'cast' ? PAGE_DRAWS : SHEET_DRAWS);
    expect(studio.tab).toBe(tab === 'cast' ? 'pages' : 'cast');
  });

  it('a note that was not added yet keeps its page, even with the cursor somewhere else', async () => {
    await openOn('story');
    const note = screen.getByLabelText('Add a note') as HTMLInputElement;
    act(() => note.focus());
    fireEvent.input(note, { target: { value: 'No gore' } });
    act(() => note.blur());
    now += LATER;
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('story');
    fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
    now += LATER;
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('cast');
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
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('cast');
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
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('style');
    el.remove();
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('cast');
  });
  it('the sheet for asking the Director does not hold it: the answer shows behind it', async () => {
    await openOn('style');
    const el = sheet('<div data-composer="sheet"></div>');
    work(SHEET_DRAWS);
    expect(studio.tab).toBe('cast');
    el.remove();
  });
});
