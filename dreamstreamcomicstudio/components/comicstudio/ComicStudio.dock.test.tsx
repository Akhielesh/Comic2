// The Director Dock in the studio shell (dr-dock): press, hold and let go opens the ask sheet with the sheet box's mic
// listening in that same gesture; a held approval opens the sheet on its card; the dock only shows on a phone's board.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mic = vi.hoisted(() => ({ start: vi.fn(() => true) }));
// The mic registers its control as the real one does (a layout effect), so a flushSync that mounts the sheet can start it.
vi.mock('../chat/DictationButton', async () => {
  const R = await import('react');
  return {
    DictationButton: (props: { controlRef?: { current: { start: () => boolean } | null } }) => {
      R.useLayoutEffect(() => {
        const ref = props.controlRef;
        if (!ref) return;
        ref.current = { start: () => mic.start() };
        return () => {
          ref.current = null;
        };
      }, [props.controlRef]);
      return <button type="button">mock-mic</button>;
    }
  };
});
vi.mock('../../hooks/useDictation', () => ({
  voiceInputSupported: () => true,
  webSpeechSupported: () => false,
  loadDictationSettings: () => ({ engine: 'whisper', model: 'base' })
}));
vi.mock('./board/BoardPane', () => ({ BoardPane: () => <div data-testid="board">Board</div> }));
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));

import type { Gate } from '../../shared/comic/doc';
import { ComicStudioShell } from './ComicStudio';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showUsagePrices, type FakeStudio } from './conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const SE = formFactorFor({ w: 375, h: 667, coarse: true });

const openGate = (): Gate => ({
  id: 'gate_1',
  action: { type: 'render_pages', pageIds: ['pg_2'] },
  title: 'Draw 1 page?',
  summary: '1 page on Nano Banana 2.1 (2K) · ≈ $0.21.',
  estimateUsd: 0.21,
  imageCount: 1,
  model: 'Nano Banana 2.1',
  createdAt: 1,
  status: 'open',
  reason: 'first_render'
});

const mountAt = (ff: FormFactor, studio: FakeStudio) =>
  render(
    <FormFactorProvider value={ff}>
      <ComicStudioShell studio={studio} onBack={vi.fn()} />
    </FormFactorProvider>
  );
const toBoard = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
const dockButton = () => within(document.querySelector('[data-director-dock]') as HTMLElement).getByRole('button');

beforeEach(() => {
  mic.start.mockClear();
  resetBackStack();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  resetUsageStatus();
});

describe('the Director Dock in the studio', () => {
  it('press, hold and let go: the sheet opens at half with its mic listening, started inside the release', () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    toBoard();
    vi.useFakeTimers();
    const button = dockButton();
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 760, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(460);
    });
    expect(mic.start).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 100, clientY: 760, pointerType: 'touch' });
    expect(mic.start).toHaveBeenCalledTimes(1);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    expect(sheet).toHaveAttribute('data-detent', 'half');
    // Nothing went out by itself: the take's words land in the box.
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('a held approval: the dock says "Waiting for your OK" and the sheet opens on the approval card, its price there once; closing it hands focus back to the dock', async () => {
    showUsagePrices(1);
    const doc = makeSampleDoc({
      gate: openGate(),
      conversation: [{ id: 'm1', role: 'assistant', text: 'Here is what I would draw.', at: 1, cards: [{ type: 'gate', id: 'c_gate', gateId: 'gate_1' }] }]
    });
    mountAt(SE, makeFakeStudio({ doc }));
    toBoard();
    const dock = document.querySelector('[data-director-dock]') as HTMLElement;
    expect(dock).toHaveTextContent('Waiting for your OK');
    expect(dock.textContent).not.toMatch(/[$€£]\s?\d|%|Approve/);
    // Reached from the keyboard: the dock has focus when it opens the sheet.
    const opener = dockButton();
    opener.focus();
    fireEvent.click(opener);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    // At full, so the card, its price and its Approve have the room (a phone's half is mostly the box).
    expect(sheet).toHaveAttribute('data-detent', 'full');
    const card = sheet.querySelector('[data-approval-open]') as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(card));
    // Governed: the card speaks in usage, never dollars.
    expect(card.textContent).not.toMatch(/\$\s?\d/);
    expect(within(card).getByRole('button', { name: /^Approve/ })).toHaveAttribute('id', 'sheet-gate-approve-c_gate');
    // The chat pane stays mounted behind the sheet with the same card: the two never share a DOM id.
    const approveIds = Array.from(document.querySelectorAll('[id*="gate-approve-"]'), (el) => el.id);
    expect(approveIds).toHaveLength(2);
    expect(new Set(approveIds).size).toBe(approveIds.length);
    // Escape closes the sheet, and focus goes back to the dock that opened it (never lost to the page).
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Ask the Director' })).toBeNull();
    expect(document.activeElement).toBe(dockButton());
  });

  it('the dock shows only on a phone’s board with the reader closed, and goes when the board does', () => {
    mountAt(PHONE, makeFakeStudio());
    expect(document.querySelector('[data-director-dock]')).toBeNull();
    toBoard();
    expect(document.querySelector('[data-director-dock="bar"]')).not.toBeNull();
    fireEvent.click(dockButton());
    expect(screen.getByRole('dialog', { name: 'Ask the Director' })).toBeInTheDocument();
    // Something in the sheet that opens the chat (the view changes under it): the sheet goes with the dock.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Chat/ }));
    expect(document.querySelector('[data-director-dock]')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Ask the Director' })).toBeNull();
  });
});
