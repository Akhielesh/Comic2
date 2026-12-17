// QA scene `redraw-tray` (VIS-2): each state renders the tray over the browser-safe controller (synthetic comic only).

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { resetUsageStatus } from '../../../components/comicstudio/conversation/testing/fixtures';
import scene from './redraw-tray';

const at = (query: string) => window.history.replaceState(null, '', `/?surface=app&scene=redraw-tray${query}`);

afterEach(() => {
  cleanup();
  resetUsageStatus();
  at('');
});

describe('QA scene redraw-tray', () => {
  it('is the redraw-tray scene', () => {
    expect(scene.id).toBe('redraw-tray');
  });

  it('one change waiting, with its light filter', () => {
    at('');
    render(<scene.Scene />);
    expect(screen.getByTestId('tray-line').textContent).toBe('2 changes waiting · page 1');
    expect(screen.getByTestId('tray-redraw').textContent).toMatch(/^Redraw in this light for real/);
  });

  it('two changes: Redraw all', () => {
    at('&state=many');
    render(<scene.Scene />);
    expect(screen.getAllByTestId('tray-item')).toHaveLength(2);
    expect(screen.getByTestId('tray-redraw-all')).toBeTruthy();
  });

  it('a landed take shows the Change card; a drawing page waits', () => {
    at('&state=take');
    render(<scene.Scene />);
    expect(screen.getByTestId('change-card')).toBeTruthy();
    cleanup();
    at('&state=drawing');
    render(<scene.Scene />);
    expect(screen.getByTestId('tray-line').textContent).toContain('is being drawn');
  });

  it('on the allowance: no dollars', () => {
    at('&who=allowance&state=many');
    render(<scene.Scene />);
    expect(screen.getByTestId('redraw-tray').textContent).not.toContain('$');
  });
});
