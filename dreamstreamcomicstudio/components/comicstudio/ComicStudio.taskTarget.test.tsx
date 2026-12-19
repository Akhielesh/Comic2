// A list's next step arriving in the studio (SH-B): My comics asks the studio to open at a place (a board tab, the
// conversation, or the Share sheet) and the shell does exactly that when the comic loads. It never starts a step: the
// fake studio's act and send are never called.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { ComicStudioController } from './useStudio';
import { makeFakeStudio, resetUsageStatus, showDollarPrices } from './conversation/testing/fixtures';
import { createEmptyDoc } from '../../shared/comic/doc';

vi.mock('../../contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../contexts/AuthContext')>()),
  useAuth: () => ({ user: { id: 'author-1' } })
}));
vi.mock('./board/BoardPane', () => ({
  BoardPane: ({ studio }: { studio: ComicStudioController }) => <div data-testid="board">Board · {studio.tab}</div>
}));
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));
// The real studio (useStudio) for the opening-from-AI-activity cases: its load answered here.
const api = vi.hoisted(() => ({ loadStudioProject: vi.fn(), streamStudio: vi.fn(), signStudioUrls: vi.fn(), cancelStudio: vi.fn() }));
vi.mock('./studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('./studioApi')>()), ...api }));
// The Book bench itself (its own tests cover it): here only whether the header's slot opened it.
vi.mock('./handmade/HandmadeBench', () => ({
  HandmadeBench: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Your handmade book" /> : null)
}));

import { ComicStudio, ComicStudioShell } from './ComicStudio';
import { makeSampleDoc } from './conversation/testing/fixtures';
import { synthBook } from '../../shared/comic/handmade/__fixtures__/synthBook';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import { requestTaskTarget } from './home/workspaceTaskTarget';
import { PREMIERE_SINCE } from '../../shared/comic/finish';
import type { ComicDoc } from '../../shared/comic/doc';

const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });

const mount = (studio: ReturnType<typeof makeFakeStudio>) =>
  render(
    <FormFactorProvider value={PHONE}>
      <ComicStudioShell studio={studio} onBack={vi.fn()} />
    </FormFactorProvider>
  );
const pane = (id: 'chat' | 'board') => document.querySelector(`[data-pane="${id}"]`) as HTMLElement;

beforeEach(() => {
  window.localStorage.clear();
  resetBackStack();
  showDollarPrices();
});
afterEach(() => resetUsageStatus());

describe('a next step from My comics, arriving in the studio', () => {
  it('the Story tab: the board opens on it', () => {
    const studio = makeFakeStudio({ doc: createEmptyDoc('c1', 'Night ferry', 1) });
    requestTaskTarget('author-1', 'c1', 'story');
    mount(studio);
    expect(studio.setTab).toHaveBeenCalledWith('story');
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('the Share sheet ("Publish your changes", "See why it is paused"): asked for, with the board shown on a phone', () => {
    const studio = makeFakeStudio({ doc: createEmptyDoc('c1', 'Night ferry', 1) });
    requestTaskTarget('author-1', 'c1', 'share');
    mount(studio);
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_share' });
    expect(studio.setTab).not.toHaveBeenCalledWith('share');
    // A phone opens on the conversation: the sheet opens over the board, so the board comes forward, not the chat.
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(pane('chat')).toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('the conversation (an approval, the Director’s draft, a question): the chat shows, nothing is approved or sent', () => {
    const studio = makeFakeStudio({ doc: createEmptyDoc('c1', 'Night ferry', 1) });
    requestTaskTarget('author-1', 'c1', 'conversation');
    mount(studio);
    expect(pane('chat')).not.toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('a handmade book’s step (the Book bench): the bench opens on arrival, and nothing starts', async () => {
    // Synthetic pages, read and waiting on the family's check of the words (not an empty book, which opens by itself).
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.handmade = synthBook({ docId: 'c1', pages: [['Once there was a kite.'], ['The end.']] });
    const studio = makeFakeStudio({ doc });
    requestTaskTarget('author-1', 'c1', 'bench');
    mount(studio);
    expect(await screen.findByRole('dialog', { name: 'Your handmade book' })).toBeInTheDocument();
    expect(studio.setTab).not.toHaveBeenCalledWith('bench');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('a target for another comic, or another account, is left alone', () => {
    const studio = makeFakeStudio({ doc: createEmptyDoc('c1', 'Night ferry', 1) });
    requestTaskTarget('someone-else', 'c1', 'story');
    mount(studio);
    expect(studio.setTab).not.toHaveBeenCalledWith('story');
  });
});

describe('opening a comic from AI activity lands on the task’s tab (the real studio, not a fake)', () => {
  beforeEach(() => {
    api.loadStudioProject.mockReset().mockImplementation(async () => ({ doc: makeSampleDoc(), urls: {} }));
    api.signStudioUrls.mockReset().mockResolvedValue({});
    window.history.replaceState({}, '', '/');
  });
  afterEach(() => window.history.replaceState({}, '', '/'));

  const board = async () => {
    await waitFor(() => expect(screen.getByTestId('board').textContent).toMatch(/Board · /));
    await new Promise((r) => setTimeout(r, 30)); // the load's effects have all run
    return screen.getByTestId('board').textContent;
  };

  it('"Reference art ready" from My comics opens on Cast, not the default Pages (the sweep saw Pages)', async () => {
    requestTaskTarget('author-1', 'proj_1', 'cast');
    render(<ComicStudio projectId="proj_1" onBack={vi.fn()} />);
    expect(await board()).toBe('Board · cast');
  });

  it('the cold link (?view=studio&id=…&task=languages, a new tab) opens on Languages', async () => {
    window.history.replaceState({}, '', '/?view=studio&id=proj_1&task=languages');
    render(<ComicStudio projectId="proj_1" onBack={vi.fn()} />);
    expect(await board()).toBe('Board · languages');
    expect(window.location.search).not.toContain('task=');
  });

  it('with no task, a comic with pages still opens on Pages', async () => {
    render(<ComicStudio projectId="proj_1" onBack={vi.fn()} />);
    expect(await board()).toBe('Board · pages');
  });
});

// ios2-media: a Studio path's premiere (`task=premiere`) lands on the right step of the comic, and never writes or spends.
describe('the premiere, from a Studio path', () => {
  const drawnAfterCutoff = (premieredAt?: number): ComicDoc => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'ready', history: [], asset: { path: `u/x/p/${p.id}.webp`, source: 'generated', at: PREMIERE_SINCE + 1000 }, updatedAt: PREMIERE_SINCE + 1000 } }));
    if (premieredAt !== undefined) doc.book = { ...doc.book, premieredAt };
    return doc;
  };

  it('a finished comic that never premiered opens on the Read tab (its premiere host plays it)', () => {
    const studio = makeFakeStudio({ doc: drawnAfterCutoff() });
    requestTaskTarget('author-1', 'proj_1', 'premiere');
    mount(studio);
    expect(studio.setTab).toHaveBeenCalledWith('read');
    expect(studio.runClientAction).not.toHaveBeenCalled();
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('one that premiered before shows “Your comic is ready” again (the Read tab’s replay, nothing written)', () => {
    const studio = makeFakeStudio({ doc: drawnAfterCutoff(PREMIERE_SINCE + 5000) });
    requestTaskTarget('author-1', 'proj_1', 'premiere');
    mount(studio);
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', premiereAgain: true });
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('an unfinished comic opens the plain studio', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc() });
    requestTaskTarget('author-1', 'proj_1', 'premiere');
    mount(studio);
    expect(studio.setTab).not.toHaveBeenCalledWith('read');
    expect(studio.runClientAction).not.toHaveBeenCalled();
    expect(studio.act).not.toHaveBeenCalled();
  });
});

