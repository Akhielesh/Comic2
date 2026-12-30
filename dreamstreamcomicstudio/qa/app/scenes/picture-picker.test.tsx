// The `picture-picker` QA scene (KID-4): one <main>; the young creator's Book card with one of its four free pickers
// already open, as the phone's bottom sheet or the popover beside its tile. A pick is a recorded free patch; nothing
// reaches the network and nothing shows dollars.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetUsageStatus } from '../../../components/comicstudio/conversation/testing/fixtures';
import scene, { PICKER_PRESENTATIONS, PICTURE_PICKERS } from './picture-picker';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=picture-picker${search}`);
const ops = () => (window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? [];
const TITLES = { look: 'Pick a look', length: 'How long', characters: 'Characters', parts: 'In your book' } as const;
const TRIGGERS = { look: /^Look: /, length: /^Length: /, characters: /^Characters: /, parts: 'Change what is in your book' } as const;

afterEach(() => {
  cleanup();
  clearQaOps();
  resetUsageStatus();
  at('');
});

describe('picture-picker QA scene', () => {
  it('opens on the Look picker by default: one <main>, the looks as picture tiles, never dollars', async () => {
    at('&as=popover');
    render(<scene.Scene />);
    expect(scene.id).toBe('picture-picker');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const picker = await screen.findByRole('dialog', { name: 'Pick a look' });
    expect(picker).toHaveAttribute('data-picture-picker', 'popover');
    expect(within(picker).getByRole('radiogroup', { name: 'Looks' })).toBeInTheDocument();
    expect(within(picker).getByRole('button', { name: 'Different ones' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
  });

  for (const picker of PICTURE_PICKERS) {
    for (const as of PICKER_PRESENTATIONS) {
      it(`&picker=${picker}&as=${as}: that picker is open, ${as === 'sheet' ? 'as the bottom sheet' : 'beside its tile'}`, async () => {
        at(`&picker=${picker}&as=${as}`);
        render(<scene.Scene />);
        await screen.findByRole('dialog', { name: TITLES[picker] });
        expect(document.querySelector(`[data-picture-picker="${as}"]`)).not.toBeNull();
        expect(screen.getByRole('button', { name: TRIGGERS[picker] })).toHaveAttribute('aria-expanded', 'true');
      });
    }
  }

  it('a Length pick is a free recorded patch', async () => {
    at('&picker=length&as=popover');
    render(<scene.Scene />);
    const picker = await screen.findByRole('dialog', { name: 'How long' });
    const lengths = within(picker).getByRole('radiogroup', { name: 'Lengths' });
    const other = within(lengths).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') !== 'true')!;
    fireEvent.click(other);
    await waitFor(() => expect(ops().length).toBeGreaterThan(0));
    expect(JSON.stringify(ops())).toContain('pageCount');
  });
});
