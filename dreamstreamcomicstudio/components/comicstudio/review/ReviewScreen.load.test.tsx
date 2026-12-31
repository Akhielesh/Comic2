// "Fix panel N" in the whole review when the Panel sheet's code cannot load (offline, or a release that replaced its
// file): the review says so under the note and stays, and with it whatever opened it (the chat's review card draws the
// review inside itself, so an error here would take the card along).
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StudioController } from '../types';
import { reviewSceneDoc } from '../../../qa/app/scenes/review';
import { ReviewScreen } from './ReviewScreen';
import { DEMO_NOTES, listOfNotes } from './reviewDemo';
import { REVIEW_FAILED } from './reviewModel';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-load' } }) }));
vi.mock('../layout/direct/DirectPanel', () => {
  throw new Error('the file could not be loaded');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('the review stays, and says under the note that the fixes did not open', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const doc = reviewSceneDoc();
  const studio = { doc, caps: {}, urlFor: () => undefined } as unknown as StudioController;
  const note = { ...DEMO_NOTES[0], panelFix: { pageId: 'pg_2', panelId: 'pn_3', panel: 3 } };
  render(<ReviewScreen studio={studio} doc={doc} list={listOfNotes([note])} onClose={() => undefined} />);
  const button = screen.getByRole('button', { name: 'Fix panel 3' });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByTestId('note-panel-fixes')).toHaveTextContent(REVIEW_FAILED));
  expect(screen.getByRole('dialog', { name: 'Review my comic' })).toBeInTheDocument();
  expect(button).toHaveFocus();
});
