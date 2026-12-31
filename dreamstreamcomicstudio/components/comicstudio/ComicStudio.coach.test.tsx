// The first-comic coach in the studio shell (fn-coach, docs/features/first-comic-coach.md): while the board has the screen
// to itself a first comic gets one line (under the stage strip from 768 px; right under the header on a phone's board):
// the tip that is due with Got it, else the sentence with Skip. With the chat on screen it says nothing, so the board
// starts right under the strip. The tips about balloons and about one panel go to the page editor (a full-screen dialog
// over all of this) through its context, never to the row. Using Read or Share settles its tip, on screen or not. Nobody
// else sees any of it.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

// The board stands in for the page editor's hint slot: it shows the coach's editor tip as the editor does.
vi.mock('./board/BoardPane', async () => {
  const { useEditorCoachTip } = await import('./guide/editorTip');
  const BoardPane = () => {
    const tip = useEditorCoachTip();
    return (
      <div data-testid="board">
        {tip ? (
          <button type="button" data-testid="editor-tip" onClick={tip.dismiss}>
            {tip.text}
          </button>
        ) : (
          'Board'
        )}
      </div>
    );
  };
  return { BoardPane };
});
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));

import { DEFAULT_CAPS } from '../../shared/comic/capabilities';
import { ComicStudioShell } from './ComicStudio';
import { makeFakeStudio, type FakeStudio } from './conversation/testing/fixtures';
import { openShareSheet } from './share/openShare';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';
import { loadComicVoicePrefs, setComicCoachPrefs } from '../../services/comicVoicePrefs';
import { QA_NOW, makeQaDoc } from './testing/qaFixtures';
import type { ComicDoc } from '../../shared/comic/doc';

const WIDE = formFactorFor({ w: 1280, h: 800 });
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });

const shell = (ff: FormFactor, over: Partial<FakeStudio> = {}, firstComic = true) => (
  <FormFactorProvider value={ff}>
    <ComicStudioShell studio={makeFakeStudio({ caps: { ...DEFAULT_CAPS, ...(firstComic ? { firstComic: true as const } : {}) }, ...over })} onBack={vi.fn()} />
  </FormFactorProvider>
);
const mountAt = (ff: FormFactor, over: Partial<FakeStudio> = {}, firstComic = true) => render(shell(ff, over, firstComic));

const coachLine = () => screen.queryByRole('region', { name: 'First-comic coach' });
const strip = () => screen.getByRole('navigation', { name: 'Comic stages' });
const boardAlone = () => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panes' })).getByRole('radio', { name: 'Board only' }));
const studioNav = () => screen.getByRole('navigation', { name: 'Studio views' });
const seen = () => loadComicVoicePrefs(null).coach?.seen;

/** A one-page comic, drawn and lettered, cover and all, with nothing waiting: ready to read and publish. */
const drawnBook = (): ComicDoc => {
  const base = makeQaDoc('lake-1p');
  const rest = <R extends { status: string }>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'none' } : r);
  return {
    ...base,
    gate: null,
    workPlan: undefined,
    pages: base.pages.map((p) => ({ ...p, render: rest(p.render) })),
    cover: { ...base.cover, render: { status: 'ready', history: [], asset: { path: 'u/p/cover.webp', source: 'generated', at: QA_NOW } } },
    conversation: [{ id: 'cc_u', role: 'user', text: 'Make it rain.', at: QA_NOW }]
  };
};

beforeEach(() => {
  resetBackStack();
  window.localStorage.clear();
});

describe('the first-comic coach in the studio', () => {
  it('with the board alone, sits under the stage strip with one sentence and Skip; Skip turns it off for the account', () => {
    setComicCoachPrefs(null, { seen: ['first_read', 'first_publish'] });
    mountAt(WIDE);
    boardAlone();
    const line = coachLine();
    expect(line).not.toBeNull();
    expect(strip().compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line!.querySelector('[data-coach-sentence]')?.textContent?.length).toBeGreaterThan(10);
    const skip = within(line!).getByRole('button', { name: 'Skip the first-comic coach' });
    skip.focus();
    fireEvent.click(skip);
    expect(coachLine()).toBeNull();
    expect(loadComicVoicePrefs(null).coach).toEqual({ seen: ['first_read', 'first_publish'], off: true });
    // Skip went with the row: focus carries on from the studio's work, never the top of the page.
    expect(document.activeElement).toBe(document.getElementById('studio-main'));
  });

  it('with the chat beside the board, or alone, says nothing: the board starts right under the strip', () => {
    mountAt(WIDE, { doc: drawnBook() });
    const nothing = () => {
      expect(coachLine()).toBeNull();
      expect(document.querySelector('[data-coach-tip]')).toBeNull();
      // Nothing stands between the strip and the work.
      expect(strip().nextElementSibling).toBe(document.getElementById('studio-main'));
    };
    nothing();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panes' })).getByRole('radio', { name: 'Chat only' }));
    nothing();
    boardAlone();
    expect(coachLine()).not.toBeNull();
  });

  it('one line at a time on the board alone: the Read tip, then Share, then the sentence with Skip', () => {
    for (const ff of [WIDE, PHONE]) {
      window.localStorage.clear();
      setComicCoachPrefs(null, undefined);
      const view = mountAt(ff, { doc: drawnBook(), tab: 'pages' });
      if (ff === WIDE) boardAlone();
      else fireEvent.click(within(studioNav()).getByRole('button', { name: /^Board/ }));
      const buttons = () => within(coachLine()!).getAllByRole('button').map((b) => b.textContent);
      for (const id of ['first_read', 'first_publish']) {
        expect(coachLine()!.querySelector('[data-coach-tip]')).toHaveAttribute('data-coach-tip', id);
        expect(coachLine()!.querySelector('[data-coach-sentence]')).toBeNull();
        expect(buttons()).toEqual(['Got it']);
        fireEvent.click(within(coachLine()!).getByRole('button', { name: 'Got it' }));
      }
      expect(coachLine()!.querySelector('[data-coach-tip]')).toBeNull();
      expect(coachLine()).toHaveTextContent('Read it through, then share it when you’re ready.');
      expect(buttons()).toEqual(['Skip']);
      expect(seen()).toEqual(['first_read', 'first_publish']);
      // Never a card over the work.
      expect(document.querySelectorAll('[data-coach-line]')).toHaveLength(1);
      view.unmount();
    }
  });

  it('while the pages are changed, says nothing beside the strip’s own step', () => {
    const doc = drawnBook();
    mountAt(WIDE, { doc: { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'stale' as const } })) } });
    boardAlone();
    expect(strip()).toHaveTextContent('Pages changed');
    expect(coachLine()).toBeNull();
  });

  it('sends the balloon and panel tips to the page editor, over the chat too, and Got it marks each seen', () => {
    const doc = drawnBook();
    const page = doc.pages[0]!;
    expect(page.balloons?.length).toBeGreaterThan(0);
    mountAt(WIDE, { doc, focusedPageId: page.id, tab: 'pages' });
    expect(screen.getByTestId('editor-tip')).toHaveTextContent('Tap a balloon to change its words, or drag it to move it.');
    // Never in the row under the editor, nor said from there.
    boardAlone();
    expect(coachLine()!.querySelector('[data-coach-tip]')).toBeNull();
    expect(coachLine()!.querySelector('[aria-live="polite"]')?.textContent).toBe('');
    fireEvent.click(screen.getByTestId('editor-tip'));
    expect(seen()).toEqual(['first_balloon']);
    expect(screen.getByTestId('editor-tip')).toHaveTextContent('Fixing a panel draws only that panel again, not the page.');
    fireEvent.click(screen.getByTestId('editor-tip'));
    expect(seen()).toEqual(['first_page', 'first_balloon']);
    expect(screen.queryByTestId('editor-tip')).toBeNull();
  });

  it('shows nothing twice to someone who dismissed every tip before the tip about a panel moved', () => {
    const doc = drawnBook();
    setComicCoachPrefs(null, { seen: ['first_page', 'first_balloon', 'first_read', 'first_publish'] });
    const view = mountAt(WIDE, { doc, focusedPageId: doc.pages[0]!.id, tab: 'pages' });
    expect(screen.queryByTestId('editor-tip')).toBeNull();
    view.unmount();
    mountAt(WIDE, { doc, tab: 'pages' });
    boardAlone();
    expect(coachLine()!.querySelector('[data-coach-tip]')).toBeNull();
    expect(coachLine()!.querySelector('[data-coach-sentence]')).not.toBeNull();
  });

  it('reading the comic settles the Read tip, though the chat kept it off screen; an undrawn comic’s Read tab does not', () => {
    const undrawn = mountAt(WIDE, { doc: makeQaDoc('empty'), tab: 'read' });
    expect(seen()).toBeUndefined();
    undrawn.unmount();
    const tab = mountAt(WIDE, { doc: drawnBook(), tab: 'read' });
    expect(coachLine()).toBeNull();
    expect(seen()).toEqual(['first_read']);
    tab.unmount();
    window.localStorage.clear();
    setComicCoachPrefs(null, undefined);
    mountAt(PHONE, { doc: drawnBook(), tab: 'pages' });
    expect(seen()).toBeUndefined();
    fireEvent.click(within(studioNav()).getByRole('button', { name: /^Read/ }));
    expect(seen()).toEqual(['first_read']);
  });

  it('using Share settles the Share tip, from its button or from anything that opens it, though the chat kept it off screen', () => {
    const view = mountAt(WIDE, { doc: drawnBook(), tab: 'pages' });
    expect(coachLine()).toBeNull();
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Share/ }));
    expect(seen()).toEqual(['first_publish']);
    view.unmount();
    window.localStorage.clear();
    setComicCoachPrefs(null, undefined);
    mountAt(WIDE, { doc: drawnBook(), tab: 'pages' });
    act(() => openShareSheet());
    expect(seen()).toEqual(['first_publish']);
  });

  it('says nothing beside a phone’s chat, and sits right under the header with the board (the strip lives in the board there)', () => {
    mountAt(PHONE);
    expect(coachLine()).toBeNull();
    fireEvent.click(within(studioNav()).getByRole('button', { name: /^Board/ }));
    const line = coachLine();
    expect(line).not.toBeNull();
    const header = document.querySelector('header[data-header]')!;
    expect(header.compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Comic stages' })).toBeNull();
  });

  it('never shows for someone who has made comics before, and remembers nothing about them', () => {
    mountAt(WIDE, { doc: drawnBook(), tab: 'read' }, false);
    boardAlone();
    expect(coachLine()).toBeNull();
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^Share/ }));
    expect(loadComicVoicePrefs(null).coach).toBeUndefined();
  });
});
