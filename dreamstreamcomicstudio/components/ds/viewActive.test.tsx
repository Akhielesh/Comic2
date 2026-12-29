// @vitest-environment jsdom
// A screen kept in memory while another one is shown (App keeps Images behind Settings): out of the page and of the
// accessibility tree, its overlays closed, and Back (nav.state, the iPhone app's swipe) about the screen shown only.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from './Dialog';
import { resetDismissablesForTests } from './dismissStack';
import { openOverlayLayers } from './overlayLayer';
import { KeptView, useViewActive } from './viewActive';
import { resetBackStack } from '../comicstudio/mobile/backStack';
import { provideStudioHost, resetStudioBackForTests, studioNavState } from '../../services/studioBack';

beforeEach(() => {
  resetBackStack();
  resetDismissablesForTests();
  resetStudioBackForTests();
  provideStudioHost({ canGoBack: () => false, busy: () => false });
});
afterEach(() => {
  cleanup();
  provideStudioHost(null);
  vi.restoreAllMocks();
});

const Page = ({ active, onOpenChange }: { active: boolean; onOpenChange?: (open: boolean) => void }) => (
  <>
    <KeptView active={active}>
      <button type="button">Make a picture</button>
      <Dialog defaultOpen onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined}><DialogTitle>Full size</DialogTitle></DialogContent>
      </Dialog>
    </KeptView>
    {!active && <h1>Settings</h1>}
  </>
);

it('is out of the page and of reach while another screen is shown', () => {
  const view = render(<KeptView active><button type="button">Make a picture</button></KeptView>);
  expect(screen.getByRole('button', { name: 'Make a picture' })).toBeVisible();
  view.rerender(<KeptView active={false}><button type="button">Make a picture</button></KeptView>);
  expect(screen.queryByRole('button', { name: 'Make a picture' })).toBeNull();
  const kept = view.container.querySelector('[data-kept-view]')!;
  expect(kept).toHaveAttribute('hidden');
  expect(kept).toHaveAttribute('inert');
});

it('closes the dialog left open in it, so Back is about the screen shown and nothing covers it', async () => {
  const onOpenChange = vi.fn();
  const view = render(<Page active onOpenChange={onOpenChange} />);
  expect(screen.getByRole('dialog', { name: 'Full size' })).toBeInTheDocument();
  expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });

  await act(async () => view.rerender(<Page active={false} onOpenChange={onOpenChange} />));
  expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
  // The dialog's own history step is taken back first; until then the answer is "not yet" (null).
  await waitFor(() => expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false }));
  expect(openOverlayLayers()).toBe(0);
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  // Settings can be reached again: the dialog's scroll lock and its hiding of the rest of the page are gone.
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
  expect(document.body.style.pointerEvents).not.toBe('none');

  await act(async () => view.rerender(<Page active onOpenChange={onOpenChange} />));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('leaves nothing behind after thirty switches', async () => {
  const view = render(<Page active />);
  const nodes = () => document.body.querySelectorAll('*').length;
  await act(async () => view.rerender(<Page active={false} />));
  const away = nodes();
  for (let i = 0; i < 30; i += 1) {
    await act(async () => view.rerender(<Page active />));
    await act(async () => view.rerender(<Page active={false} />));
  }
  expect(nodes()).toBe(away);
  expect(openOverlayLayers()).toBe(0);
});

it('reads as active outside a kept screen', () => {
  const Said = () => <p>{useViewActive() ? 'active' : 'away'}</p>;
  render(<Said />);
  expect(screen.getByText('active')).toBeInTheDocument();
});
