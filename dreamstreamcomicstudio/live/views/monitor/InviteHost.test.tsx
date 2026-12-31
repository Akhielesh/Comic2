// The Invite sheet is fetched when it is first opened, outside the shell's screens: when it can't be, the rest of the app
// (a call, a camera that is running) stays, and a toast says what happened.
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./InviteSheet', () => ({ InviteSheet: () => { throw new Error('Failed to fetch dynamically imported module'); } }));

import { openInvite } from '../../monitor/invite';
import { InviteHost } from './InviteHost';

afterEach(() => vi.restoreAllMocks());

describe('InviteHost', () => {
  it('a sheet that can’t open says so, gives focus back, and leaves the page standing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const push = vi.fn();
    render(<><button>Invite</button><p>Camera is on</p><InviteHost push={push} /></>);
    screen.getByRole('button', { name: 'Invite' }).focus();
    act(() => openInvite('n1'));
    await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toBe('Invite didn’t open. Check your connection, then reload the page.');
    expect(screen.getByText('Camera is on')).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Invite' })).toHaveFocus());
  });
});
