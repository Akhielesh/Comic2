// The ⋯ menu's "How I talk" group in the studio header (docs/features/simple-creation.md § Choosing a voice): Talk
// simpler, More detail and Automatic as one group of menuitemradio rows, on a phone and on a desktop. Each sets this
// comic's own choice with a free settings patch that is not an undo step. Nothing while COMIC_SIMPLE is off.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../shared/comic/capabilities';
import type { ComicStudioController } from './useStudio';

vi.mock('./board/BoardPane', () => ({ BoardPane: ({ studio }: { studio: ComicStudioController }) => <div data-testid="board">Board · {studio.tab}</div> }));

import { ComicStudioShell } from './ComicStudio';
import { historySetup } from './history/history.testkit';
import { resetBackStack } from './mobile/backStack';
import { resetUsageStatus, showDollarPrices } from './conversation/testing/fixtures';

const SIMPLE_ON: StudioCaps = { ...DEFAULT_CAPS, simple: true };

const mount = (width: number, caps: StudioCaps, voice?: 'simple' | 'detailed') => {
  const m = historySetup({ width, height: width < 600 ? 800 : 900, caps, coarse: width < 600 });
  if (voice && m.studio.doc) m.studio.doc = { ...m.studio.doc, settings: { ...m.studio.doc.settings, voice } };
  render(m.wrap(<ComicStudioShell studio={m.studio as unknown as ComicStudioController} onBack={vi.fn()} />));
  return m;
};

const openMenu = () => {
  const header = document.querySelector('header[data-header]') as HTMLElement;
  fireEvent.click(within(header).getByRole('button', { name: 'More' }));
  return screen.getByRole('menu', { name: 'More' });
};

beforeEach(() => {
  window.localStorage.clear();
  resetBackStack();
  showDollarPrices();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  resetBackStack();
});

describe('the ⋯ menu: How I talk', () => {
  it.each([390, 1280])('at %i px: one group of three menuitemradio rows, Automatic checked until the comic chooses', (width) => {
    mount(width, SIMPLE_ON);
    const group = within(openMenu()).getByRole('group', { name: 'How I talk' });
    const rows = within(group).getAllByRole('menuitemradio');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringMatching(/^Talk simpler/), expect.stringMatching(/^More detail/), expect.stringMatching(/^Automatic/)]);
    expect(rows.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  });

  it('Talk simpler sets the comic’s choice with a free patch that is not an undo step', () => {
    const m = mount(390, SIMPLE_ON);
    fireEvent.click(within(openMenu()).getByRole('menuitemradio', { name: /Talk simpler/ }));
    expect(m.studio.patch).toHaveBeenCalledWith([{ op: 'settings', patch: { voice: 'simple' } }], { undo: false });
    expect(screen.queryByRole('menu', { name: 'More' })).toBeNull();
  });

  it('a comic set to More detail shows it checked; Automatic clears the choice', () => {
    const m = mount(1280, SIMPLE_ON, 'detailed');
    const menu = openMenu();
    expect(within(menu).getByRole('menuitemradio', { name: /More detail/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Automatic/ }));
    expect(m.studio.patch).toHaveBeenCalledWith([{ op: 'settings', patch: { voice: null } }], { undo: false });
  });

  it('kill switch off: no group, the menu as before', () => {
    mount(390, { ...DEFAULT_CAPS, simple: false });
    const menu = openMenu();
    expect(within(menu).queryByRole('group', { name: 'How I talk' })).toBeNull();
    expect(within(menu).queryAllByRole('menuitemradio')).toHaveLength(0);
  });
});
