import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetAppStatus, appStatus } from '../../services/appStatus';
import { AppStatusBar } from './AppStatusBar';

beforeEach(() => __resetAppStatus());
afterEach(cleanup);

describe('AppStatusBar', () => {
  it('shows nobody a failed picture or a script error, except the people who run the app', () => {
    const { rerender } = render(<AppStatusBar />);
    act(() => {
      appStatus.report('warn', 'Failed to load img', { source: 'resource' });
      appStatus.report('error', 'x is not a function', { source: 'window' });
    });
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<AppStatusBar technical />);
    expect(screen.getByRole('button', { name: 'App status, 2 new' })).toBeTruthy();
  });

  it('still shows everyone the work they started and a problem they can act on', () => {
    render(<AppStatusBar />);
    let id = 0;
    act(() => {
      id = appStatus.begin('Connecting Drive…');
    });
    expect(screen.getByText('Connecting Drive…')).toBeTruthy();
    act(() => {
      appStatus.end(id);
      appStatus.report('error', "Couldn't connect Drive", { source: 'connectors' });
    });
    expect(screen.getByText("Couldn't connect Drive")).toBeTruthy();
  });
});
