// The `coming-back` QA scene (RES-1): one <main>, the real studio over a fake server. Put the phone down mid-reply, pick
// it up again: no read while away, one quiet catch-up (two 503s while the server wakes, then the comic), no error, the
// reply and the finished page in place, and one line that says what changed. tests/e2e/studio.return.spec.ts runs the
// same steps in a real browser on every device project.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import scene from './coming-back';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=coming-back${search}`);

beforeEach(() => at(''));
afterEach(() => {
  cleanup();
  // The scene's "phone" overrides the page's visibility on the document itself; never leave one behind.
  delete (document as unknown as Record<string, unknown>).visibilityState;
  delete (document as unknown as Record<string, unknown>).hidden;
});

describe('coming-back scene', () => {
  it('is one <main>, still until a press', async () => {
    const { container } = render(<scene.Scene />);
    expect(scene.id).toBe('coming-back');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    // The controls appear with the comic, already in their state (nothing turns on after the page loaded).
    expect(await screen.findByRole('button', { name: 'Put the phone down' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pick it up again' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send the sample message' })).toBeEnabled();
  });

  it('put down mid-reply, picked up: one quiet catch-up, no error, the reply and the page, one away line', async () => {
    render(<scene.Scene />);
    const send = await screen.findByRole('button', { name: 'Send the sample message' });
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(screen.getByText(/On it —/)).toBeTruthy(), { timeout: 3000 });

    fireEvent.click(screen.getByRole('button', { name: 'Put the phone down' }));
    expect(document.visibilityState).toBe('hidden');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pick it up again' }));
    expect(document.visibilityState).not.toBe('hidden');

    await waitFor(() => expect(window.__qaComingBack!.record().reply).toMatch(/heavier rain/), { timeout: 8000 });
    await waitFor(() => expect(window.__qaComingBack!.record().awayLine).toMatch(/^While you were away: page 1 finished/), { timeout: 3000 });
    const r = window.__qaComingBack!.record();
    const reads = r.entries.filter((e) => e.kind === 'read');
    expect(reads.filter((e) => e.hidden)).toEqual([]);
    expect(reads.slice(1).map((e) => e.answer)).toEqual(['503', '503', 'ok']);
    expect(r.entries.filter((e) => e.kind === 'attach')).toHaveLength(1);
    expect(r.entries.filter((e) => e.kind === 'message')).toHaveLength(1);
    expect(r.errorsSeen).toEqual([]);
    expect(r.page1).toBe('ready');
  }, 20_000);
});
