// The `live-turn` QA scene: one <main>, the real studio over a scripted server. With "Live agent off" (no caps, the way
// back) the page is the turn-survives-leaving scene as before. As "A creator" (a creator who is not an admin, on
// production's live-agent stages since ag-queue) the box stays open while the Director works, a note waits in Up next,
// and its "Add to this" hands it to the running turn: one turn, never a Stop, and the reply reads the note.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import scene from './live-turn';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=live-turn${search}`);

beforeEach(() => at(''));
afterEach(() => cleanup());

const record = () => window.__qaLiveTurn!.record();

describe('live-turn scene', () => {
  it('is one <main>, still until a press, with the live agent off by default', async () => {
    const { container } = render(<scene.Scene />);
    expect(scene.id).toBe('live-turn');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Send the sample message' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Live agent off' })).toBeChecked();
    // Off: nothing can wait while the Director works, so the page offers no note.
    expect(screen.queryByRole('button', { name: 'Add a note while it works' })).toBeNull();
    expect(screen.queryByRole('region', { name: /Up next/ })).toBeNull();
    expect(record()).toEqual({ turns: 0, steered: [], stops: 0 });
  });

  it('as a creator: the note waits in Up next while the Director works, and Add to this hands it to the turn', async () => {
    at('&who=member');
    render(<scene.Scene />);
    expect(screen.getByRole('radio', { name: 'A creator' })).toBeChecked();
    const send = await screen.findByRole('button', { name: 'Send the sample message' });
    await waitFor(() => expect(screen.getByRole('textbox')).toBeEnabled());
    fireEvent.click(send);
    const note = screen.getByRole('button', { name: 'Add a note while it works' });
    // The note button waits for the Director's step to be under way.
    await waitFor(() => expect(note).toBeEnabled(), { timeout: 4000 });
    // The box never locks while the Director works.
    expect(screen.getByRole('textbox')).toBeEnabled();
    fireEvent.click(note);
    const upNext = await screen.findByRole('region', { name: 'Up next, 1 note' });
    expect(within(upNext).getByText('Make it night instead.')).toBeTruthy();
    fireEvent.click(within(upNext).getByRole('button', { name: 'Add to this' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: /Up next/ })).toBeNull());
    expect(record().steered).toEqual(['Make it night instead.']);

    fireEvent.click(screen.getByRole('button', { name: 'Let the Director finish' }));
    await waitFor(() => expect(screen.getByText(/I read your note while I worked/)).toBeTruthy(), { timeout: 6000 });
    // One turn, never a Stop: the note joined the step that was running.
    expect(record()).toEqual({ turns: 1, steered: ['Make it night instead.'], stops: 0 });
  }, 20_000);

  it('?step=added plays to the note added to the running turn (a creator)', async () => {
    at('&step=added');
    render(<scene.Scene />);
    expect(screen.getByRole('radio', { name: 'A creator' })).toBeChecked();
    await waitFor(() => expect(record().steered).toEqual(['Make it night instead.']), { timeout: 6000 });
    expect(record()).toMatchObject({ turns: 1, stops: 0 });
    expect(screen.queryByRole('region', { name: /Up next/ })).toBeNull();
  }, 20_000);

  it('switching who is signed in starts a fresh page', async () => {
    render(<scene.Scene />);
    await screen.findByRole('button', { name: 'Send the sample message' });
    fireEvent.click(screen.getByRole('radio', { name: 'A creator' }));
    expect(await screen.findByRole('button', { name: 'Add a note while it works' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send the sample message' })).toBeEnabled();
    expect(record()).toEqual({ turns: 0, steered: [], stops: 0 });
  });
});
