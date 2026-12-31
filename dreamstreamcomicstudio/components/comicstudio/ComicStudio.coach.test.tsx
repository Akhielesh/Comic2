// The first-comic coach in the studio shell (fn-coach, docs/features/first-comic-coach.md): a first comic gets the trail
// line under the header (under the stage strip from 768 px; right under the header on a phone's board), Skip turns it off for the
// account (focus goes on to the studio's work), and nobody else sees it. The balloon tip, whose moment is inside the page
// editor (a full-screen dialog over this row), goes to the editor through its context, never to the row. The Studio
// guide opens inside the comic.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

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
import { makeFakeStudio } from './conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';
import { loadComicVoicePrefs, setComicCoachPrefs } from '../../services/comicVoicePrefs';
import { QA_NOW, makeQaDoc } from './testing/qaFixtures';
import type { ComicDoc } from '../../shared/comic/doc';

const WIDE = formFactorFor({ w: 1280, h: 800 });
const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });

const mountAt = (ff: FormFactor, firstComic: boolean) =>
  render(
    <FormFactorProvider value={ff}>
      <ComicStudioShell studio={makeFakeStudio({ caps: { ...DEFAULT_CAPS, ...(firstComic ? { firstComic: true as const } : {}) } })} onBack={vi.fn()} />
    </FormFactorProvider>
  );

const coachLine = () => screen.queryByRole('region', { name: 'First-comic coach' });

beforeEach(() => {
  resetBackStack();
  window.localStorage.clear();
});

describe('the first-comic coach in the studio', () => {
  it('sits under the stage strip from 768 px with one sentence and Skip; Skip turns it off for the account', () => {
    mountAt(WIDE, true);
    const line = coachLine();
    expect(line).not.toBeNull();
    const strip = screen.getByRole('navigation', { name: 'Comic stages' });
    expect(strip.compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line!.querySelector('[data-coach-sentence]')?.textContent?.length).toBeGreaterThan(10);
    const skip = within(line!).getByRole('button', { name: 'Skip the first-comic coach' });
    skip.focus();
    fireEvent.click(skip);
    expect(coachLine()).toBeNull();
    expect(loadComicVoicePrefs(null).coach).toEqual({ off: true });
    // Skip went with the row: focus carries on from the studio's work, never the top of the page.
    expect(document.activeElement).toBe(document.getElementById('studio-main'));
  });

  it('sends the balloon tip to the page editor (it covers this row), and its Got it marks it seen', () => {
    // A drawn, lettered page open in the editor, its first-page tip already seen.
    const base = makeQaDoc('lake-1p');
    const rest = <R extends { status: string }>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'none' } : r);
    const doc: ComicDoc = { ...base, gate: null, workPlan: undefined, pages: base.pages.map((p) => ({ ...p, render: rest(p.render) })), conversation: [{ id: 'cc_u', role: 'user', text: 'Make it rain.', at: QA_NOW }] };
    const page = doc.pages[0]!;
    expect(page.balloons?.length).toBeGreaterThan(0);
    setComicCoachPrefs(null, { seen: ['first_page'] });
    render(
      <FormFactorProvider value={WIDE}>
        <ComicStudioShell studio={makeFakeStudio({ doc, caps: { ...DEFAULT_CAPS, firstComic: true }, focusedPageId: page.id, tab: 'pages' })} onBack={vi.fn()} />
      </FormFactorProvider>
    );
    const tip = screen.getByTestId('editor-tip');
    expect(tip).toHaveTextContent('Tap a balloon to change its words, or drag it to move it.');
    // Never in the row under the editor, nor said from there.
    const line = coachLine()!;
    expect(line.querySelector('[data-coach-tip]')).toBeNull();
    expect(line.querySelector('[aria-live="polite"]')?.textContent).toBe('');
    fireEvent.click(tip);
    expect(loadComicVoicePrefs(null).coach?.seen).toEqual(['first_page', 'first_balloon']);
    expect(screen.queryByTestId('editor-tip')).toBeNull();
  });

  it('says nothing beside a phone’s chat, and sits right under the header with the board (the strip lives in the board there)', () => {
    mountAt(PHONE, true);
    expect(coachLine()).toBeNull();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
    const line = coachLine();
    expect(line).not.toBeNull();
    const header = document.querySelector('header[data-header]')!;
    expect(header.compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Comic stages' })).toBeNull();
  });

  it('never shows for someone who has made comics before', () => {
    mountAt(WIDE, false);
    expect(coachLine()).toBeNull();
  });
});
