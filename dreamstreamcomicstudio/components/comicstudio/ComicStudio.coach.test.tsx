// The first-comic coach in the studio shell (fn-coach, docs/features/first-comic-coach.md): a first comic gets the trail
// line under the header (under the stage strip from 768 px, right under the header on a phone), Skip turns it off for the
// account, and nobody else sees it. The Studio guide opens inside the comic.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('./board/BoardPane', () => ({ BoardPane: () => <div data-testid="board">Board</div> }));
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));

import { DEFAULT_CAPS } from '../../shared/comic/capabilities';
import { ComicStudioShell } from './ComicStudio';
import { makeFakeStudio } from './conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';
import { loadComicVoicePrefs } from '../../services/comicVoicePrefs';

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
    fireEvent.click(within(line!).getByRole('button', { name: 'Skip the first-comic coach' }));
    expect(coachLine()).toBeNull();
    expect(loadComicVoicePrefs(null).coach).toEqual({ off: true });
  });

  it('sits right under the header on a phone (the strip lives in the board there)', () => {
    mountAt(PHONE, true);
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
