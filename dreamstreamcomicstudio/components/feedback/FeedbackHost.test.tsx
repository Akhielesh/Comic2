// @vitest-environment jsdom
// The feedback panel comes after the page. What is pressed before it is here, or while it cannot come, is not lost.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFeedbackReport } from '../../services/openFeedbackReport';

const net = vi.hoisted(() => ({ fails: false, gate: Promise.resolve() as Promise<void> }));
const toasts = vi.hoisted(() => vi.fn());
vi.mock('../ds/Toast', () => ({ toast: toasts }));
vi.mock('../../services/lazyImportWithRetry', () => ({
  lazyImportWithRetry: (importer: () => Promise<{ default: React.ComponentType }>) =>
    React.lazy(async () => {
      await net.gate;
      if (net.fails) throw new TypeError('Failed to fetch dynamically imported module');
      return importer();
    })
}));

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  net.fails = false;
  net.gate = Promise.resolve();
  toasts.mockReset();
  vi.restoreAllMocks();
});
const host = async () => (await import('./FeedbackHost')).FeedbackHost;

describe('FeedbackHost', () => {
  it('opens the report somebody asked for before the panel was here, once', async () => {
    let open = () => {};
    net.gate = new Promise((r) => (open = r));
    const FeedbackHost = await host();
    render(<FeedbackHost showLauncher />);
    act(() => openFeedbackReport('bug'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => open());
    expect(await screen.findByRole('dialog', {}, { timeout: 20_000 })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Report a bug' })).toBeChecked();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('a panel that cannot come leaves the page alone, and the next press asks again', async () => {
    net.fails = true;
    const FeedbackHost = await host();
    render(
      <>
        <p>The page</p>
        <FeedbackHost showLauncher />
      </>
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(screen.getByText('The page')).toBeInTheDocument();
    expect(toasts).not.toHaveBeenCalled();
    act(() => openFeedbackReport());
    await waitFor(() => expect(toasts).toHaveBeenCalledWith(expect.objectContaining({ title: 'The feedback form did not load' })));
    net.fails = false;
    act(() => openFeedbackReport());
    expect(await screen.findByRole('dialog', {}, { timeout: 20_000 })).toBeInTheDocument();
  });
});
