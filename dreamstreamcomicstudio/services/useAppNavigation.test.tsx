import React, { Suspense, lazy } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppNavigation, type AppNavigation } from './useAppNavigation';
import { PROGRESS_AFTER_MS, TopProgress } from '../components/app/PendingView';

let arrive: () => void;
let nav: AppNavigation<string>;
const mounts = vi.fn();
let Slow: React.ComponentType;

const Home = () => {
  React.useEffect(() => mounts(), []);
  return <p>My comics</p>;
};
const Shell = () => {
  nav = useAppNavigation<string>('home');
  return (
    <>
      <output>{nav.pendingView ?? 'here'}</output>
      <TopProgress active={nav.pendingView !== null} />
      <Suspense fallback={<p>Loading</p>}>{nav.view === 'home' ? <Home /> : nav.view === 'slow' ? <Slow /> : <p>Settings</p>}</Suspense>
    </>
  );
};

beforeEach(() => {
  vi.useFakeTimers();
  mounts.mockClear();
  const code = new Promise<{ default: React.ComponentType }>((resolve) => {
    arrive = () => resolve({ default: () => <p>The studio</p> });
  });
  Slow = lazy(() => code);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('going from one view to another', () => {
  it('keeps the old screen until the new one is ready, with a line at the top only when it takes a moment', async () => {
    render(<Shell />);
    act(() => nav.navigate('slow'));
    expect(screen.getByText('My comics')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('slow');
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(async () => void vi.advanceTimersByTime(PROGRESS_AFTER_MS));
    expect(screen.getByRole('progressbar', { name: 'Opening' })).toBeInTheDocument();
    expect(screen.queryByText('Loading')).toBeNull();
    await act(async () => arrive());
    expect(await vi.waitFor(() => screen.getByText('The studio'))).toBeVisible();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('here');
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('a second choice made while the first is on its way wins', async () => {
    render(<Shell />);
    act(() => nav.navigate('slow'));
    await act(async () => nav.navigate('settings'));
    expect(screen.getByText('Settings')).toBeVisible();
    await act(async () => arrive());
    expect(screen.queryByText('The studio')).toBeNull();
  });

  it('sign-out shows its view at once, and is not counted as a move', () => {
    render(<Shell />);
    act(() => nav.setViewNow('settings'));
    expect(screen.getByText('Settings')).toBeVisible();
    expect(nav.moves.current).toBe(0);
  });
});
