import React, { Suspense } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ reload: vi.fn(), capture: vi.fn() }));
vi.mock('../../services/newVersion', () => ({ loadPageAgain: h.reload }));
vi.mock('../../services/telemetry', () => ({ captureEvent: h.capture }));

const { ViewBoundary } = await import('./ViewBoundary');
const { lazyImportWithRetry } = await import('../../services/lazyImportWithRetry');
const { StudioErrorBoundary } = await import('../studio/kit/ErrorBoundary');

const Broken = (): React.ReactElement => {
  throw new Error('boom');
};
const page = (view: string, body: React.ReactNode, back = vi.fn()) => (
  <>
    <header>Menu</header>
    <Suspense fallback={<p>Loading</p>}>
      <ViewBoundary resetKeys={[view]} workIsSaved back={{ label: 'Back to My comics', onClick: back }}>{body}</ViewBoundary>
    </Suspense>
  </>
);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  h.reload.mockClear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a view that stops working', () => {
  it('leaves the rest of the page, is reported, and Back or another view recovers', () => {
    const back = vi.fn();
    const { rerender } = render(page('images', <Broken />, back));
    expect(screen.getByText('Menu')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('This part stopped working');
    expect(screen.getByText('Your saved work is safe.')).toBeVisible();
    expect(h.capture).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'app_crash', message: 'boom' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    expect(back).toHaveBeenCalled();
    rerender(page('dashboard', <p>My comics</p>, back));
    expect(screen.getByText('My comics')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('code that cannot be fetched', () => {
  const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'));

  it('while the page opens: one reload brings the current version', async () => {
    vi.resetModules();
    const fresh = await import('../../services/lazyImportWithRetry');
    const View = fresh.lazyImportWithRetry(gone);
    render(<Suspense fallback={<p>Loading</p>}><View /></Suspense>);
    await vi.waitFor(() => expect(h.reload).toHaveBeenCalledTimes(1));
  });

  it('inside the studio too: the same words and Refresh, never the crash panel whose Try again cannot work', async () => {
    const View = lazyImportWithRetry(gone);
    const back = vi.fn();
    vi.useFakeTimers();
    const { rerender } = render(page('dashboard', <p>My comics</p>, back));
    rerender(page('comicstudio', <StudioErrorBoundary onBack={back}><View /></StudioErrorBoundary>, back));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(screen.getByRole('alert')).toHaveTextContent('This page did not load');
    expect(screen.queryByText('Something went wrong')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(h.reload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    expect(back).toHaveBeenCalledTimes(1);
    rerender(page('dashboard', <p>My comics</p>, back));
    expect(screen.getByText('My comics')).toBeVisible();
    // A real crash in the studio is still the studio's own to say.
    rerender(page('comicstudio', <StudioErrorBoundary onBack={back}><Broken /></StudioErrorBoundary>, back));
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('once a view is on screen: asked for again, then said in words with a Refresh, never a reload on its own', async () => {
    const importer = vi.fn(gone);
    const View = lazyImportWithRetry(importer);
    const { rerender } = render(page('dashboard', <p>My comics</p>));
    vi.useFakeTimers();
    rerender(page('images', <View />));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(importer).toHaveBeenCalledTimes(2);
    expect(h.reload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('This page did not load');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(h.reload).toHaveBeenCalledTimes(1);
  });
});
